/**
 * ContentEntryService — the single write path for ContentEntry.
 *
 * Before this module the create / update / delete / status-transition logic for a
 * content entry (schema + dynamic validation, auto-slug, sync hooks, versioning,
 * translation flow, shared-field sync, webhooks, cache invalidation) was
 * reimplemented in five places with drift — most visibly three different
 * `documentId` generators. Every surface now goes through here:
 *
 *   - src/actions/content.ts          (CMS dashboard, staff actor)
 *   - src/actions/admin-content.ts    (super-admin global content, system actor) [pending]
 *   - api/tenant/[tenant]/content     (tenant REST) [pending]
 *   - api/public/[tenant]/content     (headless REST, member/public/token actor)
 *   - api/mcp/[[...transport]]        (MCP tools, system actor) [pending]
 *
 * A caller resolves auth + the tenant Prisma client, then hands the service a
 * `ContentActor` and an input object. The service returns a discriminated result
 * (`{ ok: true, entry }` | `{ ok: false, code, message, details? }`) — it never
 * throws for expected failures and never talks to `NextResponse` / `revalidatePath`.
 */

import { randomUUID } from "crypto"
import type { PrismaClient, ContentEntry } from "@/lib/database"
import { db } from "@/lib/database"
import { validateContentEntry } from "@/lib/content-validations"
import { isStudioFieldEnabled } from "@/lib/field-visibility"
import { validateDynamicContent } from "@/lib/validations/dynamic-validator"
import { processAutoSlugs } from "@/lib/slug"
import { parseSchemaFieldOptions, validateScheduledPublicationDate } from "@/actions/content-pipeline"
import { canUserTransition } from "@/lib/content-workflow"
import { isWorkflowStatus, type WorkflowStatus } from "@/lib/content-workflow-rules"
import { executeSyncHooks, triggerWebhooks, WebhookEvents } from "@/lib/webhooks"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { invalidatePattern } from "@/lib/cache"
import { hashPasswordFieldsRecursive, loadTenantComponentFieldMap, redactPasswordFields } from "@/lib/content/password-redaction"
import { normalizeWorldLocale } from "@/lib/world-locales"

// ── Actor ────────────────────────────────────────────────────────────────

/**
 * Who is performing the write. Drives ownership checks, workflow-transition
 * permission, plan enforcement, and the `createdBy` / `updatedBy` stamp.
 *
 *  - `staff`  — a CMS operator (TenantMember). `role` gates workflow transitions
 *               and ownership; `userId` is stamped and audited.
 *  - `member` — a headless end-user. Treated as lowest-privilege: may only ever
 *               create/update as DRAFT, and (when `ownershipRequired`) only touch
 *               their own entries. `memberId` is stamped.
 *  - `public` — an anonymous headless caller. DRAFT only, never an owner.
 *  - `system` — a trusted server context (super-admin global content, MCP, cron).
 *               Bypasses workflow-permission and plan checks.
 */
export type ContentActor =
  | { kind: "staff"; userId: string; role: string; customPermissions?: string[] | null }
  | { kind: "member"; memberId: string; ownershipRequired?: boolean }
  | { kind: "public" }
  | { kind: "system"; userId?: string }

function actorUserId(actor: ContentActor): string | null {
  if (actor.kind === "staff") return actor.userId
  if (actor.kind === "member") return actor.memberId
  if (actor.kind === "system") return actor.userId ?? null
  return null
}

/** Headless actors (member/public) can only ever write DRAFT content. */
function actorMayOnlyDraft(actor: ContentActor): boolean {
  return actor.kind === "member" || actor.kind === "public"
}

// ── Result ───────────────────────────────────────────────────────────────

export type ServiceError =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "validation"
  | "conflict"
  | "rejected_by_hook"
  | "invalid_status"
  | "plan_limit"

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ServiceError; message: string; details?: Record<string, string> }

const fail = (code: ServiceError, message: string, details?: Record<string, string>): ServiceResult<never> => ({
  ok: false,
  code,
  message,
  details,
})
const done = <T>(data: T): ServiceResult<T> => ({ ok: true, data })

// ── Shared primitives ────────────────────────────────────────────────────

/** The one canonical document id. Was 3 different generators across the codebase. */
export function generateDocumentId(): string {
  return randomUUID()
}

/** Normalise a scheduledAt that may arrive as a Date, an ISO string, or nullish. */
export function normalizeScheduledAt(value: Date | string | null | undefined): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === "string" && value.trim()) {
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? null : d
  }
  return null
}

interface ContentTypeContext {
  /** Resolved tenant id, or `null` for super-admin global content. */
  tenantId: string | null
  /** True for the platform's global workspace (may read/write tenantId:null types). */
  isGlobal?: boolean
}

type ResolvedContentType = Awaited<ReturnType<typeof loadContentType>>

async function loadContentType(client: PrismaClient, slug: string, ctx: ContentTypeContext) {
  if (ctx.tenantId === null) {
    return client.contentType.findFirst({
      where: { slug, tenantId: null, draftTemplateId: null },
      include: { schemaFields: { orderBy: { order: "asc" } }, tenants: true },
    })
  }
  return client.contentType.findFirst({
    where: {
      slug,
      draftTemplateId: null,
      OR: [
        { tenantId: ctx.tenantId },
        { tenantId: null, tenants: { some: { tenantId: ctx.tenantId, enabled: true } } },
        ...(ctx.isGlobal ? [{ tenantId: null }] : []),
      ],
    },
    include: { schemaFields: { orderBy: { order: "asc" } }, tenants: true },
  })
}

/**
 * Resolve the content type a write targets, honouring tenant assignment.
 * Returns the row plus its parsed field definitions.
 */
export async function resolveWritableContentType(
  client: PrismaClient,
  slug: string,
  ctx: ContentTypeContext,
): Promise<ServiceResult<{ contentType: NonNullable<ResolvedContentType>; fields: any[] }>> {
  const contentType = await loadContentType(client, slug, ctx)
  if (!contentType) return fail("not_found", "Content type not found")

  if (ctx.tenantId !== null) {
    const isGlobalType = contentType.tenants.length === 0
    const isAssigned = contentType.tenants.some((t) => t.tenantId === ctx.tenantId && t.enabled)
    if (!isGlobalType && !isAssigned) {
      return fail("forbidden", "Content type is not available for this workspace")
    }
  }

  return done({ contentType, fields: parseSchemaFieldOptions(contentType.schemaFields) })
}

/** publishedAt / scheduledAt / archivedAt for a target status given a previous one. */
function timestampsFor(status: WorkflowStatus, prevStatus: WorkflowStatus | null, scheduledAt: Date | null) {
  const out: { publishedAt?: Date | null; scheduledAt?: Date | null; archivedAt?: Date | null } = {}
  if (status === "PUBLISHED") {
    if (prevStatus !== "PUBLISHED") out.publishedAt = new Date()
    out.scheduledAt = null
  } else if (status === "SCHEDULED") {
    out.scheduledAt = scheduledAt
  } else {
    // DRAFT / IN_REVIEW / APPROVED / REJECTED / ARCHIVED
    if (prevStatus === "PUBLISHED") out.publishedAt = null
    out.scheduledAt = null
  }
  if (status === "ARCHIVED") out.archivedAt = new Date()
  else if (prevStatus === "ARCHIVED") out.archivedAt = null
  return out
}

function filterDeclaredStudioData(
  incoming: Record<string, unknown>,
  fields: any[],
  existingData?: Record<string, unknown>,
): Record<string, unknown> {
  const allowed = new Set<string>()
  const hidden = new Set<string>()
  for (const field of fields) {
    if (isStudioFieldEnabled(field)) allowed.add(field.slug)
    else hidden.add(field.slug)
  }
  const out: Record<string, unknown> = {}
  if (existingData) {
    for (const key of Object.keys(existingData)) {
      if (hidden.has(key) || allowed.has(key)) out[key] = existingData[key]
    }
  }
  for (const [key, value] of Object.entries(incoming)) {
    if (allowed.has(key)) out[key] = value
  }
  return out
}

function buildChangeSummary(
  changeType: "created" | "updated",
  fields: Array<{ slug: string; name?: string }>,
  prevData: Record<string, unknown> | null,
  nextData: Record<string, unknown> | null,
  statusChange?: { from: string; to: string },
): string {
  if (changeType === "created") return "Entri dibuat"
  const changedLabels: string[] = []
  if (prevData && nextData) {
    const labelBySlug = new Map(fields.map((f) => [f.slug, f.name || f.slug]))
    const keys = new Set([...Object.keys(prevData), ...Object.keys(nextData)])
    for (const key of keys) {
      if (JSON.stringify(prevData[key]) !== JSON.stringify(nextData[key])) {
        changedLabels.push(labelBySlug.get(key) || key)
      }
    }
  }
  const parts: string[] = []
  if (changedLabels.length > 0) {
    const preview = changedLabels.slice(0, 3).join(", ")
    const extra = changedLabels.length > 3 ? ` (+${changedLabels.length - 3} lainnya)` : ""
    parts.push(`Memperbarui ${preview}${extra}`)
  }
  if (statusChange && statusChange.from !== statusChange.to) {
    parts.push(`Status: ${statusChange.from} → ${statusChange.to}`)
  }
  return parts.length > 0 ? parts.join(" • ") : "Pembaruan konten"
}

export async function snapshotVersion(
  tx: PrismaClient,
  contentEntryId: string,
  data: unknown,
  changeType: "created" | "updated",
  changedBy: string | null,
  publishedAt: Date | null = null,
  changeSummary?: string,
) {
  const last = await tx.contentVersion.findFirst({
    where: { contentEntryId },
    orderBy: { version: "desc" },
    select: { version: true },
  })
  await tx.contentVersion.create({
    data: {
      contentEntryId,
      version: (last?.version ?? 0) + 1,
      data: data as any,
      changeType,
      changedBy,
      publishedAt,
      ...(changeSummary ? { changeSummary } : {}),
    },
  })
}

/** Refresh cached REST content and GraphQL queries after a write. */
export async function invalidateContentCaches(tenantSlug: string, contentTypeSlug: string, tenantId: string | null): Promise<void> {
  const invalidations = [invalidatePattern(`public_api*:${tenantSlug}:${contentTypeSlug}:*`)]
  if (tenantId) invalidations.push(invalidatePattern(`graphql:${tenantId}:*`))
  await Promise.allSettled(invalidations)
}

/** Dashboard paths a mutation should revalidate. Callers pass these to `revalidatePath`. */
export function contentRevalidatePaths(tenantSlug: string, contentTypeSlug: string): string[] {
  return [
    `/dashboard/${tenantSlug}/cms/content/${contentTypeSlug}`,
    `/dashboard/${tenantSlug}/cms/single-types/${contentTypeSlug}`,
    `/dashboard/${tenantSlug}/cms`,
  ]
}

// ── Common context for a service call ────────────────────────────────────

export interface EntryWriteContext {
  /** Tenant Prisma client (shared pool or dedicated). For global content pass `db`. */
  client: PrismaClient
  /** Resolved tenant id, or `null` for super-admin global content. */
  tenantId: string | null
  /** Tenant slug — used for cache keys and revalidation. `"admin"` for global. */
  tenantSlug: string
  isGlobal?: boolean
  /** When true, enforce the workspace plan's content-entry limit on create. */
  enforcePlan?: boolean
  /** Studio cannot supply fields hidden from its forms. */
  studio?: boolean
}

function assertActorStatusAllowed(actor: ContentActor, status: string): ServiceResult<WorkflowStatus> {
  if (!isWorkflowStatus(status)) return fail("invalid_status", "Invalid content status")
  if (actorMayOnlyDraft(actor) && status !== "DRAFT") {
    return fail("forbidden", "This account may only create or edit draft content")
  }
  return done(status)
}

function assertWorkflowTransition(
  actor: ContentActor,
  from: WorkflowStatus,
  to: WorkflowStatus,
): ServiceResult<true> {
  if (from === to) return done(true)
  if (actor.kind === "system") return done(true)
  if (actor.kind === "staff") {
    if (!canUserTransition(from, to, actor.role, actor.customPermissions)) {
      return fail("forbidden", `You do not have permission to change status from ${from} to ${to}`)
    }
    return done(true)
  }
  // member / public already constrained to DRAFT by assertActorStatusAllowed
  return done(true)
}

// ── CREATE ───────────────────────────────────────────────────────────────

export interface CreateEntryInput {
  contentTypeSlug: string
  data: Record<string, unknown>
  status?: string
  locale?: string
  scheduledAt?: Date | string | null
  /** Existing destination document from the same import, never a source ID. */
  importDocumentId?: string
}

export async function createContentEntry(
  ctx: EntryWriteContext,
  actor: ContentActor,
  input: CreateEntryInput,
): Promise<ServiceResult<ContentEntry>> {
  const { client, tenantId, tenantSlug } = ctx

  if (!input.data || typeof input.data !== "object" || Array.isArray(input.data)) {
    return fail("validation", "Content data must be an object")
  }

  const status = input.status ?? "DRAFT"
  const statusCheck = assertActorStatusAllowed(actor, status)
  if (!statusCheck.ok) return statusCheck
  const targetStatus = statusCheck.data

  const ctResult = await resolveWritableContentType(client, input.contentTypeSlug, { tenantId, isGlobal: ctx.isGlobal })
  if (!ctResult.ok) return ctResult
  const { contentType, fields } = ctResult.data

  const scheduledAt = normalizeScheduledAt(input.scheduledAt)
  const scheduleError = validateScheduledPublicationDate(targetStatus, scheduledAt)
  if (scheduleError) return fail("validation", scheduleError)

  const transition = assertWorkflowTransition(actor, "DRAFT", targetStatus)
  if (!transition.ok) return transition

  if (ctx.enforcePlan && tenantId) {
    const { enforcePlanLimit } = await import("@/lib/plan-enforcement")
    const enforcement = await enforcePlanLimit(
      tenantId,
      "content_entries",
      actor.kind === "staff" || actor.kind === "system" ? actorUserId(actor) ?? undefined : undefined,
    )
    if (!enforcement.allowed) return fail("plan_limit", enforcement.message ?? "Plan limit reached")
  }

  const enforceRequired = targetStatus !== "DRAFT"

  const sanitizedInputData = ctx.studio ? filterDeclaredStudioData(input.data, fields) : input.data
  const validationFields = ctx.studio ? fields.map((field) => ({ ...field, required: field.required && isStudioFieldEnabled(field) })) : fields
  const schemaValidation = await validateContentEntry(validationFields as any, sanitizedInputData, { enforceRequired })
  if (!schemaValidation.success) {
    return fail("validation", "Validation failed", schemaValidation.errors ?? undefined)
  }
  const validatedData: Record<string, unknown> = { ...sanitizedInputData, ...(schemaValidation.data ?? {}) }

  if (tenantId) {
    const dynamic = await validateDynamicContent(contentType.id, tenantId, validatedData, undefined, {
      enforceRequired,
      client,
      studio: ctx.studio,
    })
    if (!dynamic.success) return fail("validation", "Validation failed", dynamic.errors ?? undefined)
  }

  const dataWithSlugs = await processAutoSlugs(
    tenantId,
    contentType.id,
    fields,
    validatedData as Record<string, any>,
    undefined,
    "content",
    client,
  )

  const componentMap = await loadTenantComponentFieldMap(client, tenantId, fields)
  let finalData: Record<string, unknown> = await hashPasswordFieldsRecursive(
    { ...dataWithSlugs },
    null,
    fields,
    componentMap,
  )
  if (tenantId) {
    const safeBeforeCreate = redactPasswordFields(finalData, fields, componentMap)
    const beforeCreate = await executeSyncHooks(tenantId, WebhookEvents.BEFORE_CREATE, safeBeforeCreate)
    if (!beforeCreate.allowed) return fail("rejected_by_hook", beforeCreate.rejectMessage || "Rejected by hook")
    if (beforeCreate.modifiedData) {
      const hookCandidate = ctx.studio
        ? filterDeclaredStudioData(beforeCreate.modifiedData as Record<string, unknown>, fields, finalData)
        : (beforeCreate.modifiedData as Record<string, unknown>)
      const hookCheck = await validateContentEntry(validationFields as any, hookCandidate, { enforceRequired })
      if (!hookCheck.success) {
        return fail("validation", "Hook modified data failed schema validation", hookCheck.errors ?? undefined)
      }
      finalData = await hashPasswordFieldsRecursive(
        { ...hookCandidate, ...(hookCheck.data ?? {}) },
        finalData,
        fields,
        componentMap,
      )
    }

    if (targetStatus === "PUBLISHED") {
      const safeBeforePublish = redactPasswordFields(finalData, fields, componentMap)
      const beforePublish = await executeSyncHooks(tenantId, WebhookEvents.BEFORE_PUBLISH, safeBeforePublish)
      if (!beforePublish.allowed) return fail("rejected_by_hook", beforePublish.rejectMessage || "Rejected by publish hook")
      if (beforePublish.modifiedData) {
        const hookCandidate = ctx.studio
          ? filterDeclaredStudioData(beforePublish.modifiedData as Record<string, unknown>, fields, finalData)
          : (beforePublish.modifiedData as Record<string, unknown>)
        const hookCheck = await validateContentEntry(validationFields as any, hookCandidate, { enforceRequired })
        if (!hookCheck.success) {
          return fail("validation", "Publish hook modified data failed schema validation", hookCheck.errors ?? undefined)
        }
        finalData = await hashPasswordFieldsRecursive(
          { ...hookCandidate, ...(hookCheck.data ?? {}) },
          finalData,
          fields,
          componentMap,
        )
      }
    }
  }

  const uid = actorUserId(actor)
  const ts = timestampsFor(targetStatus, null, scheduledAt)

  const entryLocale = normalizeWorldLocale(input.locale, "id")

  const entry = await client.$transaction(async (tx) => {
    const created = await tx.contentEntry.create({
      data: {
        contentTypeId: contentType.id,
        tenantId,
        documentId: input.importDocumentId,
        locale: entryLocale,
        data: finalData as any,
        status: targetStatus as any,
        publishedAt: ts.publishedAt ?? null,
        scheduledAt: ts.scheduledAt ?? null,
        createdBy: uid,
        updatedBy: uid,
      },
    })
    // documentId defaults to the row's own id when no import supplied one.
    const withDoc = input.importDocumentId ? created : await tx.contentEntry.update({
      where: { id: created.id },
      data: { documentId: created.id },
    })
    await snapshotVersion(
      tx as PrismaClient,
      created.id,
      finalData,
      "created",
      uid,
      ts.publishedAt ?? null,
      buildChangeSummary("created", fields, null, finalData),
    )
    return withDoc
  })

  if (tenantId) {
    triggerWebhooks(tenantId, WebhookEvents.CONTENT_CREATED, {
      entry: { id: entry.id, contentType: input.contentTypeSlug, status: entry.status },
    }).catch(() => {})
    if (entry.status === "PUBLISHED") {
      triggerWebhooks(tenantId, WebhookEvents.CONTENT_PUBLISHED, {
        entry: { id: entry.id, contentType: input.contentTypeSlug, status: entry.status },
      }).catch(() => {})
    }
  }

  await invalidateContentCaches(tenantSlug, input.contentTypeSlug, tenantId)
  logAudit({
    tenantId: tenantId ?? undefined,
    userId: uid ?? undefined,
    action: AuditAction.CONTENT_CREATED,
    entity: "content_entry",
    entityId: entry.id,
    data: { contentType: input.contentTypeSlug, status: entry.status },
  })

  return done(entry)
}

// ── UPDATE ───────────────────────────────────────────────────────────────

export interface UpdateEntryInput {
  contentTypeSlug: string
  entryId: string
  /** Omit to change only the status. */
  data?: Record<string, unknown>
  status?: string
  locale?: string
  scheduledAt?: Date | string | null
  /**
   * The `updatedAt` the caller's editor last loaded for this entry.
   * When supplied, the write is rejected with a "conflict" if someone else
   * saved in between — otherwise two concurrent editors silently last-write-
   * wins over each other with no signal. Omit to skip the check (e.g. bulk
   * field updates that intentionally don't carry a stale client snapshot).
   */
  expectedUpdatedAt?: Date | string | null
}

export async function updateContentEntry(
  ctx: EntryWriteContext,
  actor: ContentActor,
  input: UpdateEntryInput,
): Promise<ServiceResult<ContentEntry>> {
  const { client, tenantId, tenantSlug } = ctx

  if (input.data !== undefined && (!input.data || typeof input.data !== "object" || Array.isArray(input.data))) {
    return fail("validation", "Content data must be an object")
  }

  const ctResult = await resolveWritableContentType(client, input.contentTypeSlug, { tenantId, isGlobal: ctx.isGlobal })
  if (!ctResult.ok) return ctResult
  const { contentType, fields } = ctResult.data

  const baseEntry = await client.contentEntry.findFirst({
    where: {
      id: input.entryId,
      contentTypeId: contentType.id,
      deletedAt: null,
      OR: tenantId === null ? [{ tenantId: null }] : [{ tenantId }, { tenantId: null }],
    },
  })
  if (!baseEntry) return fail("not_found", "Entry not found")

  // A tenantId:null entry is globally-shared across every tenant assigned to
  // this content type (same convention as ContentType itself — see
  // updateContentTypeAction's isGlobal/!access.isGlobal check). Only the
  // platform's own Global workspace may write to it; an ordinary tenant can
  // still read it (the OR above), but reaching it here via a known id must
  // not let that tenant mutate data every other assigned tenant also relies on.
  if (baseEntry.tenantId === null && tenantId !== null && !ctx.isGlobal) {
    return fail("forbidden", "This entry is globally shared and cannot be modified by tenant admins")
  }

  const existingEntry: ContentEntry = baseEntry
  const prevStatus = existingEntry.status as WorkflowStatus
  const targetStatusRaw = input.status ?? existingEntry?.status ?? "DRAFT"
  const statusCheck = assertActorStatusAllowed(actor, targetStatusRaw)
  if (!statusCheck.ok) return statusCheck
  const targetStatus = statusCheck.data

  // Ownership — staff "author"/"contributor" and members with ownershipRequired
  // may only touch entries they created.
  const ownerId = existingEntry?.createdBy ?? baseEntry.createdBy
  if (actor.kind === "staff" && (actor.role === "author" || actor.role === "contributor")) {
    if (ownerId !== actor.userId) return fail("forbidden", "You do not have permission to edit content you do not own")
  }
  if (actor.kind === "member" && actor.ownershipRequired && ownerId !== actor.memberId) {
    return fail("forbidden", "You can only modify entries you created")
  }

  // Optimistic lock — reject if someone else saved this entry since
  // the caller's editor last loaded it, instead of silently overwriting
  // their changes (see UpdateEntryInput.expectedUpdatedAt).
  const conflictMessage = "This entry was changed by someone else since you opened it. Reload it to see the latest version before saving."
  const expectedUpdatedAt = normalizeScheduledAt(input.expectedUpdatedAt)
  if (
    (expectedUpdatedAt && expectedUpdatedAt.getTime() !== existingEntry?.updatedAt.getTime())
  ) {
    return fail("conflict", conflictMessage)
  }

  const transition = existingEntry
    ? assertWorkflowTransition(actor, prevStatus, targetStatus)
    : assertWorkflowTransition(actor, "DRAFT", targetStatus)
  if (!transition.ok) return transition

  const scheduledAt = normalizeScheduledAt(input.scheduledAt)
  const effectiveScheduledAt = scheduledAt || existingEntry?.scheduledAt || null
  const scheduleError = validateScheduledPublicationDate(targetStatus, effectiveScheduledAt)
  if (scheduleError) return fail("validation", scheduleError)

  const enforceRequired = targetStatus !== "DRAFT"

  // Validate whenever data actually changes OR the target status demands
  // it — a real, confirmed bug without the `enforceRequired` half of this:
  // a status-only transition ("Omit [data] to change only the status")
  // never ran this block at all, so a DRAFT missing a required field, or
  // carrying a `select` value outside its own declared choices, could be
  // pushed straight to PUBLISHED just by touching status with no `data`.
  // Publishing must re-check the FULL effective data (existing + whatever
  // this call touches), not only what this particular call happens to
  // send.
  let mergedData: Record<string, unknown> | undefined
  const existingData =
    existingEntry?.data && typeof existingEntry.data === "object"
      ? (existingEntry.data as Record<string, unknown>)
      : {}
  if (input.data || enforceRequired) {
    const candidate = input.data
      ? (ctx.studio ? filterDeclaredStudioData(input.data, fields, existingData) : { ...existingData, ...input.data })
      : { ...existingData }
    const withSlugs = await processAutoSlugs(
      tenantId,
      contentType.id,
      fields,
      candidate as Record<string, any>,
      existingEntry?.id,
      "content",
      client,
    )

    const validationFields = ctx.studio ? fields.map((field) => ({ ...field, required: field.required && isStudioFieldEnabled(field) })) : fields
    const schemaValidation = await validateContentEntry(validationFields as any, withSlugs, { enforceRequired })
    if (!schemaValidation.success) {
      return fail("validation", "Validation failed", schemaValidation.errors ?? undefined)
    }

    if (tenantId) {
      const dynamic = await validateDynamicContent(contentType.id, tenantId, withSlugs, existingEntry?.id, {
        enforceRequired,
        client,
        studio: ctx.studio,
      })
      if (!dynamic.success) return fail("validation", "Validation failed", dynamic.errors ?? undefined)
    }

    // Only actually persist a (possibly auto-slugged/coerced) data
    // rewrite when the caller intended to change data — a pure status
    // transition must not silently rewrite `data` just because
    // validation needed to run against it.
    const componentMapForUpdate = await loadTenantComponentFieldMap(client, tenantId, fields)
    if (input.data) {
      mergedData = await hashPasswordFieldsRecursive(
        { ...withSlugs, ...(schemaValidation.data ?? {}) },
        existingData,
        fields,
        componentMapForUpdate,
      )
    }
  }

  const validationFieldsForHooks = ctx.studio
    ? fields.map((field) => ({ ...field, required: field.required && isStudioFieldEnabled(field) }))
    : fields
  const componentMapForHooks = await loadTenantComponentFieldMap(client, tenantId, fields)
  let hookFinalData = mergedData
  if (existingEntry && tenantId) {
    if (hookFinalData) {
      const safeBeforeUpdate = redactPasswordFields(hookFinalData, fields, componentMapForHooks)
      const beforeUpdate = await executeSyncHooks(tenantId, WebhookEvents.BEFORE_UPDATE, safeBeforeUpdate)
      if (!beforeUpdate.allowed) {
        return fail("rejected_by_hook", beforeUpdate.rejectMessage || "Rejected by hook")
      }
      if (beforeUpdate.modifiedData) {
        const hookCandidate = ctx.studio
          ? filterDeclaredStudioData(beforeUpdate.modifiedData as Record<string, unknown>, fields, hookFinalData)
          : (beforeUpdate.modifiedData as Record<string, unknown>)
        const hookCheck = await validateContentEntry(validationFieldsForHooks as any, hookCandidate, { enforceRequired })
        if (!hookCheck.success) {
          return fail("validation", "Hook modified data failed schema validation", hookCheck.errors ?? undefined)
        }
        hookFinalData = await hashPasswordFieldsRecursive(
          { ...hookCandidate, ...(hookCheck.data ?? {}) },
          hookFinalData,
          fields,
          componentMapForHooks,
        )
      }
    }
    if (targetStatus === "PUBLISHED" && prevStatus !== "PUBLISHED") {
      const currentEntryData = (hookFinalData || existingData) as Record<string, unknown>
      const safePublishData = redactPasswordFields(currentEntryData, fields, componentMapForHooks)
      const beforePublish = await executeSyncHooks(tenantId, WebhookEvents.BEFORE_PUBLISH, {
        id: existingEntry.id,
        data: safePublishData,
        currentStatus: prevStatus,
      })
      if (!beforePublish.allowed) {
        return fail("rejected_by_hook", beforePublish.rejectMessage || "Rejected by publish hook")
      }
      // Only unwrap an explicit modified entry payload — never overwrite entry.data
      // with the outer { id, data, currentStatus } hook wrapper!
      if (beforePublish.modifiedData) {
        const mod = beforePublish.modifiedData as Record<string, unknown>
        const rawCandidate =
          mod.data && typeof mod.data === "object" && !Array.isArray(mod.data) && "id" in mod && "currentStatus" in mod
            ? (mod.data as Record<string, unknown>)
            : mod
        const hookCandidate = ctx.studio
          ? filterDeclaredStudioData(rawCandidate, fields, currentEntryData)
          : rawCandidate
        const hookCheck = await validateContentEntry(validationFieldsForHooks as any, hookCandidate, { enforceRequired })
        if (!hookCheck.success) {
          return fail("validation", "Publish hook modified data failed schema validation", hookCheck.errors ?? undefined)
        }
        hookFinalData = await hashPasswordFieldsRecursive(
          { ...hookCandidate, ...(hookCheck.data ?? {}) },
          currentEntryData,
          fields,
          componentMapForHooks,
        )
      }
    }
  }

  const uid = actorUserId(actor)

  const entry = await client.$transaction(async (tx) => {
    let targetEntryId: string = existingEntry.id

    if (existingEntry) {
      const finalData = hookFinalData

      const ts = timestampsFor(targetStatus, prevStatus, effectiveScheduledAt)
      const updateData: Record<string, unknown> = { updatedBy: uid }
      if (input.locale !== undefined) updateData.locale = normalizeWorldLocale(input.locale, existingEntry.locale || "id")
      if (finalData) updateData.data = finalData as any
      if (input.status || targetStatus !== prevStatus) {
        updateData.status = targetStatus
        if ("publishedAt" in ts) updateData.publishedAt = ts.publishedAt
        if ("scheduledAt" in ts) updateData.scheduledAt = ts.scheduledAt
        if ("archivedAt" in ts) updateData.archivedAt = ts.archivedAt
      }
      if (expectedUpdatedAt) {
        const result = await tx.contentEntry.updateMany({
          where: { id: existingEntry.id, updatedAt: expectedUpdatedAt, deletedAt: null },
          data: updateData,
        })
        if (result.count === 0) return null
      } else {
        await tx.contentEntry.update({ where: { id: existingEntry.id }, data: updateData })
      }
      targetEntryId = existingEntry.id
    }

    const updated = await tx.contentEntry.findUnique({ where: { id: targetEntryId } })
    const summary = buildChangeSummary(
      "updated",
      fields,
      existingData,
      (updated?.data && typeof updated.data === "object" ? (updated.data as Record<string, unknown>) : null),
      { from: prevStatus, to: targetStatus },
    )
    await snapshotVersion(
      tx as PrismaClient,
      targetEntryId,
      updated?.data,
      "updated",
      uid,
      targetStatus === "PUBLISHED" ? updated?.publishedAt ?? new Date() : null,
      summary,
    )
    return updated!
  })

  if (!entry) return fail("conflict", conflictMessage)

  if (tenantId) {
    triggerWebhooks(tenantId, WebhookEvents.CONTENT_UPDATED, {
      entry: { id: entry.id, contentType: input.contentTypeSlug, status: entry.status },
    }).catch(() => {})
    if (entry.status === "PUBLISHED" && prevStatus !== "PUBLISHED") {
      triggerWebhooks(tenantId, WebhookEvents.CONTENT_PUBLISHED, {
        entry: { id: entry.id, contentType: input.contentTypeSlug, status: entry.status },
      }).catch(() => {})
    } else if (prevStatus === "PUBLISHED" && entry.status === "DRAFT") {
      triggerWebhooks(tenantId, WebhookEvents.CONTENT_UNPUBLISHED, {
        entry: { id: entry.id, contentType: input.contentTypeSlug, status: entry.status },
      }).catch(() => {})
    }
  }

  await invalidateContentCaches(tenantSlug, input.contentTypeSlug, tenantId)

  // Distinguish publish/unpublish from a plain field edit — these used to
  // all collapse into CONTENT_UPDATED, so the audit log couldn't tell a
  // routine edit apart from a page going live or coming down, even though
  // AuditAction.CONTENT_PUBLISHED/CONTENT_UNPUBLISHED already exist for
  // exactly this (and the webhook events right above already make the
  // same distinction).
  let auditAction: string = AuditAction.CONTENT_UPDATED
  if (entry.status === "PUBLISHED" && prevStatus !== "PUBLISHED") auditAction = AuditAction.CONTENT_PUBLISHED
  else if (prevStatus === "PUBLISHED" && entry.status !== "PUBLISHED") auditAction = AuditAction.CONTENT_UNPUBLISHED

  logAudit({
    tenantId: tenantId ?? undefined,
    userId: uid ?? undefined,
    action: auditAction,
    entity: "content_entry",
    entityId: entry.id,
    data: { contentType: input.contentTypeSlug, status: entry.status },
  })

  return done(entry)
}

// ── STATUS TRANSITION (thin wrapper over update) ─────────────────────────

export async function transitionContentEntryStatus(
  ctx: EntryWriteContext,
  actor: ContentActor,
  input: { contentTypeSlug: string; entryId: string; status: string; scheduledAt?: Date | string | null },
): Promise<ServiceResult<ContentEntry>> {
  return updateContentEntry(ctx, actor, {
    contentTypeSlug: input.contentTypeSlug,
    entryId: input.entryId,
    status: input.status,
    ...(input.scheduledAt !== undefined ? { scheduledAt: input.scheduledAt } : {}),
  })
}

// ── DELETE (soft-delete into trash, with a restore window) ───────────────

// How long a soft-deleted entry stays recoverable before the trash-purge
// cron (api/cron/purge-trash) hard-deletes it for good.
export const TRASH_RESTORE_WINDOW_DAYS = 30

function checkDeletionAuthority(actor: ContentActor, entry: { createdBy: string | null }): ServiceResult<never> | null {
  if (actor.kind === "staff") {
    if (actor.role === "author" || actor.role === "contributor") {
      if (entry.createdBy !== actor.userId) {
        return fail("forbidden", "You do not have permission to delete content you do not own")
      }
    } else if (!["admin", "owner", "editor"].includes(actor.role)) {
      return fail("forbidden", "You do not have permission to delete entries")
    }
  } else if (actor.kind === "member") {
    if (actor.ownershipRequired && entry.createdBy !== actor.memberId) {
      return fail("forbidden", "You can only delete entries you created")
    }
  } else if (actor.kind === "public") {
    return fail("forbidden", "Authentication is required to delete content")
  }
  return null
}

export async function deleteContentEntry(
  ctx: EntryWriteContext,
  actor: ContentActor,
  input: { contentTypeSlug: string; entryId: string },
): Promise<ServiceResult<{ id: string }>> {
  const { client, tenantId, tenantSlug } = ctx

  const ctResult = await resolveWritableContentType(client, input.contentTypeSlug, { tenantId, isGlobal: ctx.isGlobal })
  if (!ctResult.ok) return ctResult
  const { contentType } = ctResult.data

  const entry = await client.contentEntry.findFirst({
    where: {
      id: input.entryId,
      contentTypeId: contentType.id,
      deletedAt: null,
      OR: tenantId === null ? [{ tenantId: null }] : [{ tenantId }, { tenantId: null }],
    },
  })
  if (!entry) return fail("not_found", "Entry not found")

  // See the matching check in updateContentEntry — a tenantId:null entry is
  // globally shared; only the platform's Global workspace may delete it.
  if (entry.tenantId === null && tenantId !== null && !ctx.isGlobal) {
    return fail("forbidden", "This entry is globally shared and cannot be deleted by tenant admins")
  }

  const authFailure = checkDeletionAuthority(actor, entry)
  if (authFailure) return authFailure

  if (tenantId) {
    const beforeDelete = await executeSyncHooks(tenantId, WebhookEvents.BEFORE_DELETE, {
      id: entry.id,
      contentType: input.contentTypeSlug,
    })
    if (!beforeDelete.allowed) return fail("rejected_by_hook", beforeDelete.rejectMessage || "Rejected by hook")
  }

  // Soft-delete: move into trash instead of removing the row. The entry
  // disappears from every normal read path (getEntriesAction, public API,
  // GraphQL, MCP query_content, relation pickers all filter deletedAt:
  // null) but stays recoverable via restoreContentEntry until the
  // trash-purge cron hard-deletes it after TRASH_RESTORE_WINDOW_DAYS.
  await client.contentEntry.update({ where: { id: entry.id }, data: { deletedAt: new Date() } })

  if (tenantId) {
    triggerWebhooks(tenantId, WebhookEvents.CONTENT_DELETED, {
      entry: { id: entry.id, contentType: input.contentTypeSlug },
    }).catch(() => {})
  }

  await invalidateContentCaches(tenantSlug, input.contentTypeSlug, tenantId)
  logAudit({
    tenantId: tenantId ?? undefined,
    userId: actorUserId(actor) ?? undefined,
    action: AuditAction.CONTENT_DELETED,
    entity: "content_entry",
    entityId: entry.id,
    data: { contentType: input.contentTypeSlug },
  })

  return done({ id: entry.id })
}

export async function restoreContentEntry(
  ctx: EntryWriteContext,
  actor: ContentActor,
  input: { contentTypeSlug: string; entryId: string },
): Promise<ServiceResult<{ id: string }>> {
  const { client, tenantId, tenantSlug } = ctx

  const ctResult = await resolveWritableContentType(client, input.contentTypeSlug, { tenantId, isGlobal: ctx.isGlobal })
  if (!ctResult.ok) return ctResult
  const { contentType } = ctResult.data

  const entry = await client.contentEntry.findFirst({
    where: {
      id: input.entryId,
      contentTypeId: contentType.id,
      deletedAt: { not: null },
      OR: tenantId === null || ctx.isGlobal ? [{ tenantId: null }, ...(tenantId ? [{ tenantId }] : [])] : [{ tenantId }],
    },
  })
  if (!entry) return fail("not_found", "Entry not found in trash")

  // Same authority as deleting it in the first place — if you couldn't
  // have deleted it, you can't bring it back either.
  const authFailure = checkDeletionAuthority(actor, entry)
  if (authFailure) return authFailure

  // Restore safely as DRAFT so an archived/trashed entry never silently
  // republishes live on the public API without an explicit review/publish step.
  await client.contentEntry.update({
    where: { id: entry.id },
    data: { deletedAt: null, status: "DRAFT", publishedAt: null, scheduledAt: null },
  })

  await invalidateContentCaches(tenantSlug, input.contentTypeSlug, tenantId)
  logAudit({
    tenantId: tenantId ?? undefined,
    userId: actorUserId(actor) ?? undefined,
    action: AuditAction.CONTENT_TRASH_RESTORED,
    entity: "content_entry",
    entityId: entry.id,
    data: { contentType: input.contentTypeSlug },
  })

  return done({ id: entry.id })
}

export async function permanentlyDeleteContentEntry(
  ctx: EntryWriteContext,
  actor: ContentActor,
  input: { contentTypeSlug: string; entryId: string },
): Promise<ServiceResult<{ id: string }>> {
  const { client, tenantId, tenantSlug } = ctx

  const ctResult = await resolveWritableContentType(client, input.contentTypeSlug, { tenantId, isGlobal: ctx.isGlobal })
  if (!ctResult.ok) return ctResult
  const { contentType } = ctResult.data

  // Only ever operates on something already in the trash — this is the
  // "empty trash" / "delete forever" action, not a shortcut around it.
  const entry = await client.contentEntry.findFirst({
    where: {
      id: input.entryId,
      contentTypeId: contentType.id,
      deletedAt: { not: null },
      OR: tenantId === null || ctx.isGlobal ? [{ tenantId: null }, ...(tenantId ? [{ tenantId }] : [])] : [{ tenantId }],
    },
  })
  if (!entry) return fail("not_found", "Entry not found in trash")

  const authFailure = checkDeletionAuthority(actor, entry)
  if (authFailure) return authFailure

  await client.contentEntry.delete({ where: { id: entry.id } })

  await invalidateContentCaches(tenantSlug, input.contentTypeSlug, tenantId)
  logAudit({
    tenantId: tenantId ?? undefined,
    userId: actorUserId(actor) ?? undefined,
    action: AuditAction.CONTENT_PERMANENTLY_DELETED,
    entity: "content_entry",
    entityId: entry.id,
    data: { contentType: input.contentTypeSlug },
  })

  return done({ id: entry.id })
}
