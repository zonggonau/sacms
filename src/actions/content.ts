"use server"

import { db, getTenantDb } from "@/lib/database"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { isPlatformStaff } from "@/lib/platform-roles"
import { z } from "zod/v4"

function isWorkspaceActive(
  access: { tenant?: { status?: string } },
  userRole?: string | null,
): boolean {
  const status = access.tenant?.status
  return !status || status === "active" || isPlatformStaff(userRole)
}
import { revalidatePath } from "next/cache"
import { checkPermission, hasPermission, PERMISSIONS } from "@/lib/rbac"
import { validateContentEntry } from "@/lib/content-validations"
import { processAutoSlugs } from "@/lib/slug"
import { triggerWebhooks, executeSyncHooks, WebhookEvents } from "@/lib/webhooks"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { canUserTransition, assignReviewers, submitReview } from "@/lib/content-workflow"
import { ContentStatus } from "@prisma/client"
import { isWorkflowStatus, type WorkflowStatus } from "@/lib/content-workflow-rules"
import { parseSchemaFieldOptions, validateScheduledPublicationDate } from "./content-pipeline"
import {
  createContentEntry,
  updateContentEntry,
  deleteContentEntry,
  restoreContentEntry,
  permanentlyDeleteContentEntry,
  transitionContentEntryStatus,
  contentRevalidatePaths,
  invalidateContentCaches,
  type ContentActor,
  type EntryWriteContext,
} from "@/lib/content/entry-service"
import { redactPasswordFields } from "@/lib/content/password-redaction"

/**
 * Build the service context + actor for a dashboard request.
 * `tenantSlug === "admin"` means super-admin global content (tenantId: null, `db`).
 */
async function resolveWriteContext(
  tenantSlug: string,
): Promise<
  | { ok: false; error: string }
  | { ok: true; ctx: EntryWriteContext; actor: ContentActor }
> {
  const session = await getServerSession(authOptions)
  if (!session?.user) return { ok: false, error: "Unauthorized" }

  if (tenantSlug === "admin") {
    if (session.user.role !== "super_admin") return { ok: false, error: "Forbidden: Not Super Admin" }
    return {
      ok: true,
      ctx: { client: db, tenantId: null, tenantSlug: "admin", isGlobal: true },
      actor: { kind: "system", userId: session.user.id },
    }
  }

  const access = await getTenantAccess(session, tenantSlug)
  if (!access) return { ok: false, error: "Forbidden" }
  if (!isWorkspaceActive(access, session.user.role)) {
    return { ok: false, error: "Workspace ini sedang ditangguhkan. Hubungi tim support atau selesaikan langganan terlebih dahulu." }
  }

  const member = await db.tenantMember.findUnique({
    where: { tenantId_userId: { tenantId: access.tenantId, userId: session.user.id } },
    select: { role: true, customPermissions: true },
  })

  const tenantDb = await getTenantDb(tenantSlug)
  return {
    ok: true,
    ctx: {
      client: tenantDb,
      tenantId: access.tenantId,
      tenantSlug,
      enforcePlan: true,
      studio: true,
    },
    actor: {
      kind: "staff",
      userId: session.user.id,
      role: member?.role ?? access.role,
      // Per-member workflow-transition overrides (workflow.* permission strings).
      customPermissions: Array.isArray(member?.customPermissions)
        ? (member.customPermissions as string[])
        : null,
    },
  }
}

const SERVICE_ERROR_LABEL: Record<string, string> = {
  not_found: "Content type or entry not found",
}

interface EntryActionResult {
  success?: boolean
  entry?: any
  error?: string
  details?: Record<string, string>
}

const actionError = (error: string, details?: Record<string, string>): EntryActionResult => ({ error, details })
const actionOk = (entry: any): EntryActionResult => ({ success: true, entry })

/**
 * Whether a staff caller holds at least one of the given permissions — used
 * at the action layer as a coarse "is this role capable of this kind of
 * write at all" gate. The real per-entry decision (can THIS actor touch
 * THIS entry) is made by entry-service.ts's ownership checks afterwards;
 * this just has to not reject "author"/"contributor" outright, since they
 * only ever hold the *_OWN variant of a permission, never the plain one.
 */
async function hasAnyPermission(tenantSlug: string, permissions: string[]): Promise<boolean> {
  for (const permission of permissions) {
    const rbac = await checkPermission(tenantSlug, permission)
    if (rbac.allowed) return true
  }
  return false
}

function serviceFailure(result: { code: string; message: string; details?: Record<string, string> }): EntryActionResult {
  return actionError(result.message || SERVICE_ERROR_LABEL[result.code] || "Request failed", result.details)
}

async function getWorkflowContext(
  tenantId: string,
  userId: string,
  fallbackRole: string
): Promise<{ role: string; customPermissions: string[] | null }> {
  const member = await db.tenantMember.findUnique({
    where: { tenantId_userId: { tenantId, userId } },
  })

  if (!member) {
    return { role: fallbackRole, customPermissions: null }
  }

  return { role: member.role, customPermissions: null }
}


/**
 * Get all entries for a content type with pagination and filtering
 */
// Whitelisted sortable columns only — these are real Prisma scalar columns,
// never a dynamic JSON field path, so there's no risk of sorting by
// unindexed/unbounded user-controlled data or (in the raw-SQL search
// branch below) interpolating an unsafe column identifier.
const SORTABLE_COLUMNS = new Set(["createdAt", "updatedAt", "status"])

// Same reasoning as SORTABLE_COLUMNS above — only ever interpolated into the
// raw-SQL branch after being checked against this whitelist.
const DATE_FILTER_COLUMNS = new Set(["createdAt", "publishedAt"])

export async function getEntriesAction(
  tenantSlug: string,
  contentTypeSlug: string,
  params: {
    page?: number
    pageSize?: number
    status?: string
    search?: string
    searchField?: string
    sortBy?: string
    sortOrder?: "asc" | "desc"
    authorId?: string
    dateField?: string
    dateFrom?: string
    dateTo?: string
    dateBefore?: string
    statuses?: WorkflowStatus[]
    trashed?: boolean
  }
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
    if (!rbac.allowed) return { error: "Forbidden: Missing content.read permission" }

    const tenantDb = await getTenantDb(tenantSlug)

    const contentTypeRecord = await tenantDb.contentType.findFirst({
      where: {
        slug: contentTypeSlug,
        draftTemplateId: null,
        OR: [
          { tenantId: access.tenantId },
          { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
        ]
      },
      include: { schemaFields: { orderBy: { order: 'asc' } } },
    })

    if (!contentTypeRecord) {
      console.log(`[getEntriesAction] Content type not found! tenantSlug: ${tenantSlug}, access.tenantId: ${access.tenantId}, contentTypeSlug: ${contentTypeSlug}`)
      return { error: "Content type not found" }
    }

    const contentType = {
      ...contentTypeRecord,
      fields: parseSchemaFieldOptions(contentTypeRecord.schemaFields),
    }

    const page = Math.max(1, params.page || 1)
    const pageSize = Math.min(100, Math.max(1, params.pageSize || 25))
    const { status, authorId } = params
    const search = typeof params.search === "string" ? params.search.trim().slice(0, 200) : ""
    const statuses = Array.isArray(params.statuses) ? params.statuses.filter(isWorkflowStatus) : undefined
    const sortBy = params.sortBy && SORTABLE_COLUMNS.has(params.sortBy) ? params.sortBy : "createdAt"
    const sortOrder: "asc" | "desc" = params.sortOrder === "asc" ? "asc" : "desc"
    const dateField = params.dateField && DATE_FILTER_COLUMNS.has(params.dateField) ? params.dateField : "createdAt"
    const dateFrom = params.dateFrom ? new Date(params.dateFrom) : null
    const dateTo = params.dateTo ? new Date(params.dateTo) : null
    const exclusiveEnd = params.dateBefore ? new Date(params.dateBefore) : null
    const dateBefore = exclusiveEnd && !Number.isNaN(exclusiveEnd.getTime()) ? exclusiveEnd : null
    if (!dateBefore && dateTo && /^\d{4}-\d{2}-\d{2}$/.test(params.dateTo ?? "") && !Number.isNaN(dateTo.getTime())) {
      dateTo.setUTCDate(dateTo.getUTCDate() + 1)
    }
    const hasCalendarEnd = !dateBefore && /^\d{4}-\d{2}-\d{2}$/.test(params.dateTo ?? "")

    // Trash is a separate view, never mixed into the normal list — default
    // (trashed: false/undefined) excludes soft-deleted rows; trashed: true
    // flips to showing ONLY them, reusing this same search/sort/pagination
    // machinery for the Trash tab instead of duplicating it.
    const trashed = Boolean(params.trashed)

    const where: Record<string, unknown> = {
      contentTypeId: contentType.id,
      tenantId: access.tenantId,
      deletedAt: trashed ? { not: null } : null,
    }
    if (status) where.status = status
    else if (statuses) where.status = { in: statuses }
    if (authorId) where.createdBy = authorId
    if (dateFrom || dateTo || dateBefore) {
      where[dateField] = {
        ...(dateFrom && !isNaN(dateFrom.getTime()) ? { gte: dateFrom } : {}),
        ...(dateBefore ? { lt: dateBefore } : dateTo && !isNaN(dateTo.getTime()) ? { [hasCalendarEnd ? "lt" : "lte"]: dateTo } : {}),
      }
    }

    let entries: any[]
    let total: number

    if (search) {
      const whereParts: string[] = [
        `entry."contentTypeId" = $1`,
        `entry."tenantId" = $2`,
        trashed ? `entry."deletedAt" IS NOT NULL` : `entry."deletedAt" IS NULL`,
      ]
      const queryParams: unknown[] = [contentType.id, access.tenantId]
      let paramIdx = 3

      if (status) {
        whereParts.push(`entry."status"::text = $${paramIdx}`)
        queryParams.push(status)
        paramIdx++
      } else if (statuses) {
        whereParts.push(statuses.length === 0 ? "false" : `entry."status"::text IN (${statuses.map((_, index) => `$${paramIdx + index}`).join(", ")})`)
        queryParams.push(...statuses)
        paramIdx += statuses.length
      }

      if (authorId) {
        whereParts.push(`entry."createdBy" = $${paramIdx}`)
        queryParams.push(authorId)
        paramIdx++
      }

      // Prisma stores DateTime columns as UTC timestamps without a time zone.
      // Match that type explicitly so PostgreSQL's session timezone cannot
      // shift the timestamp comparison.
      if (dateFrom && !isNaN(dateFrom.getTime())) {
        whereParts.push(`entry."${dateField}" >= ($${paramIdx}::timestamptz AT TIME ZONE 'UTC')`)
        queryParams.push(dateFrom)
        paramIdx++
      }

      if (dateBefore || (dateTo && !isNaN(dateTo.getTime()))) {
        whereParts.push(`entry."${dateField}" ${dateBefore || hasCalendarEnd ? "<" : "<="} ($${paramIdx}::timestamptz AT TIME ZONE 'UTC')`)
        queryParams.push(dateBefore ?? dateTo)
        paramIdx++
      }

      const [targetField, relationField] = (typeof params.searchField === "string" ? params.searchField : "all").split(".", 2)
      const matchAll = targetField === "all" && !relationField
      const field = matchAll ? undefined : contentType.fields.find((candidate) => candidate.slug === targetField)
      if (!matchAll && !field) return { error: "Invalid search field" }

      const pattern = `$${paramIdx++}`
      queryParams.push(`%${search.replace(/[\\%_]/g, "\\$&")}%`)
      const fieldParam = field && !relationField ? `$${paramIdx++}` : null
      if (fieldParam && field) queryParams.push(field.slug)
      const directMatch = matchAll
        ? `(entry."searchVector" @@ plainto_tsquery('english', $${paramIdx++}) OR entry."data"::text ILIKE ${pattern} OR entry."id" ILIKE ${pattern})`
        : `entry."data" ->> ${fieldParam}::text ILIKE ${pattern}`
      if (matchAll) queryParams.push(search)

      const relationSlugs = contentType.fields
        .filter((candidate) => candidate.type === "relation" && (matchAll || candidate.slug === targetField))
        .map((candidate) => candidate.slug)
      const matches = relationField ? [] : [directMatch]
      if (relationSlugs.length > 0) {
        const relationKeys = relationSlugs.map((slug) => {
          queryParams.push(slug)
          return `$${paramIdx++}`
        })
        const relatedFieldParam = relationField ? `$${paramIdx++}` : null
        if (relationField) queryParams.push(relationField)
        const entryData = relatedFieldParam ? `related."data" ->> ${relatedFieldParam}::text` : `related."data"::text`
        const singletonData = relatedFieldParam
          ? `assignment."data" ->> ${relatedFieldParam}::text`
          : `COALESCE(assignment."data"::text, '') || ' ' || singleton."name"`
        const memberData = relatedFieldParam
          ? `jsonb_build_object('name', member."name", 'email', member."email", 'role', member."role") ->> ${relatedFieldParam}::text`
          : `concat_ws(' ', member."name", member."email", member."role")`
        matches.push(`EXISTS (
          SELECT 1
          FROM jsonb_each(CASE WHEN jsonb_typeof(entry."data") = 'object' THEN entry."data" ELSE '{}'::jsonb END) AS field(key, value)
          CROSS JOIN LATERAL jsonb_array_elements_text(
            CASE jsonb_typeof(field.value)
              WHEN 'array' THEN field.value
              WHEN 'string' THEN jsonb_build_array(field.value)
              ELSE '[]'::jsonb
            END
          ) AS reference(id)
          WHERE field.key IN (${relationKeys.join(", ")}) AND (
            EXISTS (SELECT 1 FROM "content_entries" AS related
              WHERE related."id" = reference.id AND related."tenantId" = $2
                AND related."deletedAt" IS NULL AND (${entryData}) ILIKE ${pattern})
            OR EXISTS (SELECT 1 FROM "single_types" AS singleton
              LEFT JOIN "tenant_single_type_assignments" AS assignment
                ON assignment."singleTypeId" = singleton."id" AND assignment."tenantId" = $2 AND assignment."enabled"
              WHERE singleton."id" = reference.id AND singleton."draftTemplateId" IS NULL
                AND (singleton."tenantId" = $2 OR (singleton."tenantId" IS NULL AND assignment."id" IS NOT NULL))
                AND (${singletonData}) ILIKE ${pattern})
            OR EXISTS (SELECT 1 FROM "members" AS member
              WHERE member."id" = reference.id AND member."tenantId" = $2 AND (${memberData}) ILIKE ${pattern})
          )
        )`)
      }
      if (matches.length === 0) return { error: "Invalid relation search field" }
      whereParts.push(`(${matches.join(" OR ")})`)

      const whereClause = whereParts.join(" AND ")

      const countResult = await tenantDb.$queryRawUnsafe<[{ count: bigint }]>(
        `SELECT COUNT(*) as count FROM "content_entries" AS entry WHERE ${whereClause}`,
        ...queryParams
      )
      total = Number(countResult[0].count)

      // sortBy is whitelist-checked against SORTABLE_COLUMNS above and
      // sortOrder is hard-narrowed to the "asc"/"desc" literal union — never
      // raw user input — so interpolating them directly as an identifier/
      // direction here (Postgres can't bind those as query parameters) is
      // safe, unlike the values above which all go through $N placeholders.
      // Fetch IDs through the text search, then hydrate through Prisma. Raw
      // SELECT * would include searchVector, which Prisma can't deserialize.
      const matchesAtPage = await tenantDb.$queryRawUnsafe<{ id: string }[]>(
        `SELECT entry."id" FROM "content_entries" AS entry WHERE ${whereClause} ORDER BY entry."${sortBy}" ${sortOrder.toUpperCase()}, entry."id" DESC LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`,
        ...queryParams,
        pageSize,
        (page - 1) * pageSize
      )
      const matchedIds = matchesAtPage.map(({ id }) => id)
      const rows = matchedIds.length === 0 ? [] : await tenantDb.contentEntry.findMany({
        where: { id: { in: matchedIds }, tenantId: access.tenantId },
      })
      const rowsById = new Map(rows.map((row) => [row.id, row]))
      entries = matchedIds.flatMap((id) => rowsById.get(id) ?? [])
    } else {
      const [rawEntries, count] = await Promise.all([
        tenantDb.contentEntry.findMany({
          where,
          orderBy: [{ [sortBy]: sortOrder }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        tenantDb.contentEntry.count({ where }),
      ])
      entries = rawEntries
      total = count
    }

    // Batch fetch human-readable relation labels (pass master `db` as schema fallback for BYODB workspaces)
    const { batchFetchRelationLabels } = await import("@/lib/relation-labels")
    const relationLabels = await batchFetchRelationLabels(
      tenantDb,
      access.tenantId,
      entries,
      contentType.fields,
      { schemaDb: db },
    )

    const sanitizedEntries = entries.map((entry) => ({
      ...entry,
      data: redactPasswordFields(entry.data, contentType.fields),
    }))

    return { 
      entries: sanitizedEntries, 
      relationLabels,
      targetName: contentType.name,
      meta: { pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } } 
    }
  } catch (error) {
    console.error("Error fetching entries:", error)
    return { error: "Gagal memuat daftar entri konten." }
  }
}

/**
 * Hydrate specific selected relation IDs (even when outside the first 100 entries
 * or soft-deleted) and read Single Type / Member relation targets for any CMS reader.
 */
export async function resolveRelationEntriesAction(
  tenantSlug: string,
  targetSlug: string,
  ids: string[],
  targetModel?: string | null,
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
    if (!rbac.allowed) return { error: "Forbidden: Missing content.read permission" }

    const cleanIds = Array.from(
      new Set((ids || []).filter((id): id is string => typeof id === "string" && id.trim().length > 0).map((id) => id.trim())),
    ).slice(0, 100)

    const tenantDb = await getTenantDb(tenantSlug)

    if (targetModel === "member") {
      if (cleanIds.length === 0) return { entries: [], targetName: "Member" }
      const members = await tenantDb.member.findMany({
        where: { id: { in: cleanIds }, tenantId: access.tenantId },
        select: { id: true, name: true, email: true, role: true },
      })
      return {
        targetName: "Member",
        entries: members.map((m) => ({ id: m.id, data: m })),
      }
    }

    if (targetModel === "single-type") {
      const findSt = async (client: any) =>
        client.singleType.findFirst({
          where: {
            slug: targetSlug,
            draftTemplateId: null,
            OR: [
              { tenantId: access.tenantId },
              { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
            ],
          },
          include: {
            tenants: { where: { tenantId: access.tenantId } },
            schemaFields: { orderBy: { order: "asc" as const } },
          },
        })
      const st = (await findSt(tenantDb)) ?? (tenantDb !== db ? await findSt(db) : null)
      if (!st) return { error: "Halaman statis tidak ditemukan" }
      const fields = parseSchemaFieldOptions(st.schemaFields)
      const preferred =
        st.tenants?.find((t: any) => t.locale === "id" && (t.draftData || t.data)) ||
        st.tenants?.find((t: any) => t.draftData || t.data) ||
        st.tenants?.[0]
      let parsed = preferred?.draftData ?? preferred?.data ?? {}
      if (typeof parsed === "string") {
        try { parsed = JSON.parse(parsed) } catch { parsed = {} }
      }
      const safe = redactPasswordFields({ name: st.name, ...(parsed || {}) }, fields)
      return {
        targetName: st.name,
        entries: [{ id: st.id, slug: st.slug, data: safe }],
      }
    }

    const findCt = async (client: any) =>
      client.contentType.findFirst({
        where: {
          slug: targetSlug,
          draftTemplateId: null,
          OR: [
            { tenantId: access.tenantId },
            { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
          ],
        },
        include: { schemaFields: { orderBy: { order: "asc" as const } } },
      })
    const ct = (await findCt(tenantDb)) ?? (tenantDb !== db ? await findCt(db) : null)
    if (!ct) {
      // Fallback: targetSlug might be a Single Type when targetModel wasn't explicitly saved
      const fallback = await resolveRelationEntriesAction(tenantSlug, targetSlug, cleanIds, "single-type")
      return fallback
    }

    if (cleanIds.length === 0) {
      return { entries: [], targetName: ct.name }
    }

    const fields = parseSchemaFieldOptions(ct.schemaFields)
    const scopeWhere = ct.tenantId === null
      ? { OR: [{ tenantId: access.tenantId }, { tenantId: null }] }
      : { tenantId: access.tenantId }

    const rows = await tenantDb.contentEntry.findMany({
      where: {
        id: { in: cleanIds },
        contentTypeId: ct.id,
        ...scopeWhere,
      },
      select: { id: true, data: true, deletedAt: true },
    })

    const mapped = rows.map((row) => {
      let parsed = row.data
      if (typeof parsed === "string") {
        try { parsed = JSON.parse(parsed) } catch { parsed = {} }
      }
      return {
        id: row.id,
        data: redactPasswordFields(parsed, fields),
        ...(row.deletedAt ? { deleted: true } : {}),
      }
    })

    return { entries: mapped, targetName: ct.name }
  } catch (error) {
    console.error("Error resolving relation entries:", error)
    return { error: "Gagal memuat detail relasi." }
  }
}

/**
 * Get a specific entry
 */
export async function getEntryAction(tenantSlug: string, contentTypeSlug: string, entryId: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
    if (!rbac.allowed) return { error: "Forbidden: Missing content.read permission" }

    const tenantDb = await getTenantDb(tenantSlug)

    const contentTypeRecord = await tenantDb.contentType.findFirst({
      where: {
        slug: contentTypeSlug,
        draftTemplateId: null,
        OR: [
          { tenantId: access.tenantId },
          { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
        ]
      },
      include: { schemaFields: { orderBy: { order: 'asc' } } },
    })

    if (!contentTypeRecord) return { error: "Content type not found" }

    const contentType = {
      ...contentTypeRecord,
      fields: parseSchemaFieldOptions(contentTypeRecord.schemaFields),
    }

    const tenantScope = session.user.role === "super_admin"
      ? [{ tenantId: access.tenantId }, { tenantId: null }]
      : [{ tenantId: access.tenantId }]

    // If no entryId provided (like for single types where we might search by content type)
    if (!entryId) {
      const entry = await tenantDb.contentEntry.findFirst({
        where: {
          contentTypeId: contentType.id,
          deletedAt: null,
          OR: tenantScope,
        },
      })
      return {
        entry: entry ? { ...entry, data: redactPasswordFields(entry.data, contentType.fields) } : null,
        contentType,
      }
    }

    const baseEntry = await tenantDb.contentEntry.findFirst({
      where: {
        id: entryId,
        contentTypeId: contentType.id,
        deletedAt: null,
        OR: tenantScope,
      },
      include: { versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } } },
    })

    if (!baseEntry) return { error: "Entry not found" }

    return {
      entry: { ...baseEntry, data: redactPasswordFields(baseEntry.data, contentType.fields) },
      contentType,
    }
  } catch (error) {
    console.error("Error fetching entry:", error)
    return { error: "Gagal memuat detail entri konten." }
  }
}

/**
 * Create a new entry
 */
export async function createEntryAction(tenantSlug: string, contentTypeSlug: string, payload: { data: any; status: string; locale?: string; scheduledAt?: Date | null }) {
  try {
    const resolved = await resolveWriteContext(tenantSlug)
    if (!resolved.ok) return actionError(resolved.error)

    // Preserve the legacy content.* RBAC gate for staff callers.
    if (resolved.actor.kind === "staff") {
      const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_CREATE)
      if (!rbac.allowed) return actionError("Forbidden: Missing content.create permission")
    }

    const result = await createContentEntry(resolved.ctx, resolved.actor, {
      contentTypeSlug,
      data: payload.data,
      status: payload.status,
      locale: payload.locale,
      scheduledAt: payload.scheduledAt ?? null,
    })
    if (!result.ok) return serviceFailure(result)

    for (const path of contentRevalidatePaths(tenantSlug, contentTypeSlug)) revalidatePath(path)
    return actionOk(result.data)
  } catch (error) {
    console.error("Error creating entry:", error)
    return actionError("Gagal membuat entri konten.")
  }
}

/**
 * Duplicate an existing entry as a brand-new DRAFT with the same data.
 * Always lands as DRAFT regardless of the source's status — a clone of a
 * PUBLISHED/SCHEDULED entry should never silently go live on its own.
 */
export async function duplicateEntryAction(tenantSlug: string, contentTypeSlug: string, entryId: string) {
  try {
    const resolved = await resolveWriteContext(tenantSlug)
    if (!resolved.ok) return actionError(resolved.error)

    if (resolved.actor.kind === "staff") {
      const canCreate = await hasAnyPermission(tenantSlug, [PERMISSIONS.CONTENT_CREATE])
      if (!canCreate) return actionError("Forbidden: Missing content.create permission")
    }

    // Scope source strictly to this contentTypeSlug & non-deleted entries (prevents cross-collection IDOR)
    const contentType = await resolved.ctx.client.contentType.findFirst({
      where: {
        slug: contentTypeSlug,
        draftTemplateId: null,
        OR: resolved.ctx.tenantId === null
          ? [{ tenantId: null }]
          : [
              { tenantId: resolved.ctx.tenantId },
              { tenantId: null, tenants: { some: { tenantId: resolved.ctx.tenantId, enabled: true } } },
            ],
      },
      select: {
        id: true,
        schemaFields: {
          select: { slug: true, type: true, unique: true },
        },
      },
    })
    if (!contentType) return actionError("Koleksi konten tidak ditemukan")

    const source = await resolved.ctx.client.contentEntry.findFirst({
      where: {
        id: entryId,
        contentTypeId: contentType.id,
        tenantId: resolved.ctx.tenantId,
        deletedAt: null,
      },
    })
    if (!source) return actionError("Entri sumber tidak ditemukan")

    let sourceData: any = source.data
    if (typeof sourceData === "string") {
      try { sourceData = JSON.parse(sourceData) } catch { sourceData = {} }
    }

    const clonedData: Record<string, unknown> =
      sourceData && typeof sourceData === "object" && !Array.isArray(sourceData)
        ? { ...sourceData }
        : {}

    // Avoid unique-constraint collisions (e.g. slug, uid, unique code/email/text)
    // when cloning an existing entry into a new DRAFT.
    const copySuffix = Math.random().toString(36).slice(2, 6)
    for (const field of contentType.schemaFields) {
      const currentVal = clonedData[field.slug]
      if (currentVal === undefined || currentVal === null || currentVal === "") continue

      const isSlugLike = field.type === "slug" || field.type === "uid"
      if (!field.unique && !isSlugLike) continue

      if (isSlugLike && typeof currentVal === "string") {
        clonedData[field.slug] = `${currentVal.replace(/-copy-[a-z0-9]{4}$/i, "")}-copy-${copySuffix}`
      } else if (field.type === "email" && typeof currentVal === "string") {
        const atIndex = currentVal.indexOf("@")
        if (atIndex > 0) {
          clonedData[field.slug] = `${currentVal.slice(0, atIndex)}+copy-${copySuffix}${currentVal.slice(atIndex)}`
        } else {
          delete clonedData[field.slug]
        }
      } else if (typeof currentVal === "string") {
        clonedData[field.slug] = `${currentVal} (Copy ${copySuffix})`
      } else {
        // Non-string unique fields (number/integer/etc.) are cleared on the new DRAFT
        // so the editor can assign a fresh unique value without blocking duplication.
        delete clonedData[field.slug]
      }
    }

    const result = await createContentEntry(resolved.ctx, resolved.actor, {
      contentTypeSlug,
      data: clonedData,
      status: "DRAFT",
      locale: source.locale || "id",
      scheduledAt: null,
    })
    if (!result.ok) return serviceFailure(result)

    for (const path of contentRevalidatePaths(tenantSlug, contentTypeSlug)) revalidatePath(path)
    return actionOk(result.data)
  } catch (error) {
    console.error("Error duplicating entry:", error)
    return actionError("Gagal menduplikasi entri konten.")
  }
}

/**
 * Update an entry (or create translation)
 */
export async function updateEntryAction(tenantSlug: string, contentTypeSlug: string, entryId: string, payload: {
  data: any
  status?: string
  locale?: string
  scheduledAt?: Date | null
  expectedUpdatedAt?: Date | string | null
}) {
  try {
    const resolved = await resolveWriteContext(tenantSlug)
    if (!resolved.ok) return actionError(resolved.error)

    if (resolved.actor.kind === "staff") {
      // CONTENT_UPDATE_OWN-only roles (author/contributor) must still pass
      // this gate — entry-service.ts's ownership check below is what
      // actually decides whether THIS entry is theirs to touch.
      const allowed = await hasAnyPermission(tenantSlug, [PERMISSIONS.CONTENT_UPDATE, PERMISSIONS.CONTENT_UPDATE_OWN])
      if (!allowed) return actionError("Forbidden: Missing content.update permission")
    }

    const result = await updateContentEntry(resolved.ctx, resolved.actor, {
      contentTypeSlug,
      entryId,
      data: payload.data,
      status: payload.status,
      locale: payload.locale,
      scheduledAt: payload.scheduledAt ?? null,
      expectedUpdatedAt: payload.expectedUpdatedAt ?? null,
    })
    if (!result.ok) return serviceFailure(result)

    for (const path of contentRevalidatePaths(tenantSlug, contentTypeSlug)) revalidatePath(path)
    return actionOk(result.data)
  } catch (error) {
    console.error("Error updating entry:", error)
    return actionError("Gagal memperbarui entri konten.")
  }
}

/**
 * Delete an entry
 */
export async function deleteEntryAction(tenantSlug: string, contentTypeSlug: string, entryId: string) {
  try {
    const resolved = await resolveWriteContext(tenantSlug)
    if (!resolved.ok) return actionError(resolved.error)

    const result = await deleteContentEntry(resolved.ctx, resolved.actor, { contentTypeSlug, entryId })
    if (!result.ok) return serviceFailure(result)

    for (const path of contentRevalidatePaths(tenantSlug, contentTypeSlug)) revalidatePath(path)
    return { success: true }
  } catch (error) {
    console.error("Error deleting entry:", error)
    return actionError("Gagal menghapus entri konten.")
  }
}

/**
 * Restore a soft-deleted entry out of the trash.
 */
export async function restoreEntryAction(tenantSlug: string, contentTypeSlug: string, entryId: string) {
  try {
    const resolved = await resolveWriteContext(tenantSlug)
    if (!resolved.ok) return actionError(resolved.error)

    const result = await restoreContentEntry(resolved.ctx, resolved.actor, { contentTypeSlug, entryId })
    if (!result.ok) return serviceFailure(result)

    for (const path of contentRevalidatePaths(tenantSlug, contentTypeSlug)) revalidatePath(path)
    return { success: true }
  } catch (error) {
    console.error("Error restoring entry:", error)
    return actionError("Gagal mengembalikan entri konten.")
  }
}

/**
 * Permanently delete an entry that's already in the trash ("empty trash" /
 * "delete forever"). Unlike deleteEntryAction, this is unrecoverable.
 */
export async function permanentlyDeleteEntryAction(tenantSlug: string, contentTypeSlug: string, entryId: string) {
  try {
    const resolved = await resolveWriteContext(tenantSlug)
    if (!resolved.ok) return actionError(resolved.error)

    const result = await permanentlyDeleteContentEntry(resolved.ctx, resolved.actor, { contentTypeSlug, entryId })
    if (!result.ok) return serviceFailure(result)

    return { success: true }
  } catch (error) {
    console.error("Error permanently deleting entry:", error)
    return actionError("Gagal menghapus permanen entri konten.")
  }
}

/**
 * Update an entry's status
 */
export async function updateContentEntryStatusAction(
  tenantSlug: string,
  contentTypeSlug: string,
  entryId: string,
  status: string,
  scheduledAt?: string | null,
) {
  try {
    const resolved = await resolveWriteContext(tenantSlug)
    if (!resolved.ok) return actionError(resolved.error)

    if (resolved.actor.kind === "staff") {
      const allowed = await hasAnyPermission(tenantSlug, [PERMISSIONS.CONTENT_UPDATE, PERMISSIONS.CONTENT_UPDATE_OWN])
      if (!allowed) return actionError("Forbidden: Missing content.update permission")
    }

    let normalizedScheduledAt: string | null | undefined
    if (scheduledAt !== undefined) {
      if (scheduledAt === null || scheduledAt === "") {
        normalizedScheduledAt = null
      } else {
        const parsedDate = new Date(scheduledAt)
        if (Number.isNaN(parsedDate.getTime())) return actionError("Tanggal jadwal terbit tidak valid.")
        normalizedScheduledAt = parsedDate.toISOString()
      }
    }

    const result = await transitionContentEntryStatus(resolved.ctx, resolved.actor, {
      contentTypeSlug,
      entryId,
      status,
      ...(normalizedScheduledAt !== undefined ? { scheduledAt: normalizedScheduledAt } : {}),
    })
    if (!result.ok) return serviceFailure(result)

    for (const path of contentRevalidatePaths(tenantSlug, contentTypeSlug)) revalidatePath(path)
    return actionOk(result.data)
  } catch (error) {
    console.error("Error updating entry status:", error)
    return actionError("Gagal mengubah status entri konten.")
  }
}

const bulkEntryIdsSchema = z.array(z.string().min(1)).min(1, "Minimal 1 entri dipilih").max(200, "Maksimal 200 entri per aksi massal")

/**
 * Perform bulk action on multiple entries. `fieldUpdate` is required when
 * action === "setField" — {slug, value} to write into every selected entry.
 */
export async function bulkContentAction(
  tenantSlug: string,
  contentTypeSlug: string,
  entryIds: string[],
  action: string,
  fieldUpdate?: { slug: string; value: unknown },
) {
  try {
    const parsedIds = bulkEntryIdsSchema.safeParse(entryIds)
    if (!parsedIds.success) {
      return { error: parsedIds.error.issues[0]?.message || "Daftar ID entri tidak valid." }
    }
    const uniqueEntryIds = [...new Set(parsedIds.data)]

    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    if (tenantSlug === "admin") {
      if (session.user.role !== "super_admin") return { error: "Forbidden: Not Super Admin" }
      const globalType = await db.contentType.findFirst({
        where: { slug: contentTypeSlug, tenantId: null, draftTemplateId: null },
        select: { id: true },
      })
      if (!globalType) return { error: "Content type not found" }

      if (action === "delete") {
        await db.contentEntry.updateMany({
          where: { id: { in: uniqueEntryIds }, contentTypeId: globalType.id, tenantId: null, deletedAt: null },
          data: { deletedAt: new Date() },
        })
      } else if (["DRAFT", "PUBLISHED", "ARCHIVED"].includes(action)) {
        const updateData: any = { status: action }
        if (action === "PUBLISHED") updateData.publishedAt = new Date()
        else updateData.publishedAt = null
        await db.contentEntry.updateMany({
          where: { id: { in: uniqueEntryIds }, contentTypeId: globalType.id, tenantId: null, deletedAt: null },
          data: updateData,
        })
      } else {
        return { error: "Invalid action" }
      }
      logAudit({
        userId: session.user.id,
        action: AuditAction.CONTENT_UPDATED,
        entity: "content_entry_bulk",
        entityId: globalType.id,
        data: { contentType: contentTypeSlug, action, count: uniqueEntryIds.length },
      })
      revalidatePath(`/admin/content/${contentTypeSlug}`)
      return { success: true }
    }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }
    if (!isWorkspaceActive(access, session.user.role)) {
      return { error: "Workspace ini sedang ditangguhkan. Hubungi tim support atau selesaikan langganan terlebih dahulu." }
    }

    const allowed = await hasAnyPermission(tenantSlug, [
      PERMISSIONS.CONTENT_UPDATE,
      PERMISSIONS.CONTENT_UPDATE_OWN,
      PERMISSIONS.CONTENT_DELETE,
      PERMISSIONS.CONTENT_DELETE_OWN,
    ])
    if (!allowed) return actionError("Forbidden: Missing content.update permission")

    const resolved = await resolveWriteContext(tenantSlug)
    if (!resolved.ok) return { error: resolved.error }

    const tenantDb = resolved.ctx.client

    const contentType = await tenantDb.contentType.findFirst({
      where: {
        slug: contentTypeSlug,
        draftTemplateId: null,
        OR: [
          { tenantId: access.tenantId },
          { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
        ]
      }
    })

    if (!contentType) return { error: "Content type not found" }

    const entries = await tenantDb.contentEntry.findMany({
      where: { id: { in: uniqueEntryIds }, contentTypeId: contentType.id, tenantId: access.tenantId, deletedAt: null }
    })

    if (entries.length === 0) return { error: "No entries found" }

    let successCount = 0
    const failures: Array<{ entryId: string; error: string }> = []

    if (action === "delete") {
      for (const entry of entries) {
        const result = await deleteContentEntry(resolved.ctx, resolved.actor, { contentTypeSlug, entryId: entry.id })
        if (result.ok) successCount++
        else failures.push({ entryId: entry.id, error: result.message || "Delete failed" })
      }
    } else if (action === "publish" || action === "unpublish" || action === "draft") {
      const targetStatus = action === "publish" ? "PUBLISHED" : "DRAFT"
      for (const entry of entries) {
        if (entry.status !== targetStatus) {
          const result = await transitionContentEntryStatus(resolved.ctx, resolved.actor, {
            contentTypeSlug,
            entryId: entry.id,
            status: targetStatus,
          })
          if (result.ok) successCount++
          else failures.push({ entryId: entry.id, error: result.message || `${action} failed` })
        }
      }
    } else if (action === "setField") {
      if (!fieldUpdate || !fieldUpdate.slug) return { error: "fieldUpdate.slug is required for setField" }
      const targetField = await tenantDb.schemaField.findFirst({ where: { contentTypeId: contentType.id, slug: fieldUpdate.slug } })
      if (!targetField) return { error: `Field '${fieldUpdate.slug}' not found on this content type` }
      const SCALAR_BULK_TYPES = new Set([
        "text", "textarea", "richText", "markdown", "number", "currency", "percent",
        "date", "datetime", "time", "select", "boolean", "email", "url", "phone", "uid", "rating", "color",
      ])
      if (!SCALAR_BULK_TYPES.has(targetField.type)) {
        return { error: `Bulk edit belum didukung untuk tipe field '${targetField.type}'` }
      }
      for (const entry of entries) {
        let existingData: Record<string, unknown> = {}
        if (typeof entry.data === "string") {
          try {
            const parsed = JSON.parse(entry.data)
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) existingData = parsed
          } catch {
            existingData = {}
          }
        } else if (entry.data && typeof entry.data === "object" && !Array.isArray(entry.data)) {
          existingData = entry.data as Record<string, unknown>
        }
        const result = await updateContentEntry(resolved.ctx, resolved.actor, {
          contentTypeSlug,
          entryId: entry.id,
          data: { ...existingData, [fieldUpdate.slug]: fieldUpdate.value },
        })
        if (result.ok) successCount++
        else failures.push({ entryId: entry.id, error: result.message || "setField failed" })
      }
    } else {
      return { error: "Invalid action" }
    }

    for (const path of contentRevalidatePaths(tenantSlug, contentTypeSlug)) revalidatePath(path)

    return {
      success: failures.length === 0,
      count: successCount,
      failed: failures.length,
      failures,
      error: failures.length > 0 ? failures[0]?.error || "Sebagian entri gagal diproses." : undefined,
    }
  } catch (error) {
    console.error("Error performing bulk action:", error)
    return { error: "Gagal menjalankan aksi massal pada entri konten." }
  }
}

export async function assignReviewersAction(tenantSlug: string, entryId: string, reviewers: Array<{ userId: string; name?: string }>) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }
    if (!isWorkspaceActive(access, session.user.role)) {
      return { error: "Workspace ini sedang ditangguhkan. Hubungi tim support atau selesaikan langganan terlebih dahulu." }
    }

    if (!["owner", "admin"].includes(access.role)) {
      return { error: "Only workspace owners and admins can assign reviewers" }
    }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_UPDATE)
    if (!rbac.allowed) return actionError("Forbidden: Missing content.update permission")

    if (reviewers.length > 20 || reviewers.some((reviewer) => !reviewer.userId)) {
      return { error: "Invalid reviewer list" }
    }

    const normalizedReviewers = reviewers.map((reviewer) => ({
      userId: reviewer.userId,
      name: reviewer.name?.trim().slice(0, 200),
    }))

    const tenantDb = await getTenantDb(tenantSlug)
    const entry = await tenantDb.contentEntry.findFirst({
      where: { id: entryId, tenantId: access.tenantId, deletedAt: null },
      select: { id: true, status: true },
    })
    if (!entry) return { error: "Entry not found" }
    if (!["DRAFT", "IN_REVIEW"].includes(entry.status)) {
      return { error: "Reviewers can only be changed while content is Draft or In Review" }
    }

    const reviewerIds = [...new Set(normalizedReviewers.map((reviewer) => reviewer.userId))]
    if (reviewerIds.length !== normalizedReviewers.length) {
      return { error: "A reviewer can only be assigned once" }
    }

    const validReviewerCount = await db.tenantMember.count({
      where: {
        tenantId: access.tenantId,
        userId: { in: reviewerIds },
        role: { not: "viewer" },
      },
    })
    if (validReviewerCount !== reviewerIds.length) {
      return { error: "Every reviewer must be an active, non-viewer member of this workspace" }
    }

    const reviewerAccess = await Promise.all(
      reviewerIds.map((userId) => hasPermission(userId, access.tenantId, PERMISSIONS.CONTENT_READ))
    )
    if (reviewerAccess.some((allowed) => !allowed)) {
      return { error: "Every reviewer must have content.read permission" }
    }

    await assignReviewers(entry.id, normalizedReviewers, session.user.id, tenantDb)
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.CONTENT_UPDATED,
      entity: "content_review_assignment",
      entityId: entry.id,
      data: { reviewerIds },
    })
    revalidatePath(`/dashboard/${tenantSlug}/cms/content`)
    return { success: true }
  } catch (error) {
    console.error("Error assigning reviewers:", error)
    return { error: "Gagal menetapkan reviewer." }
  }
}

export async function submitReviewAction(tenantSlug: string, entryId: string, decision: "approved" | "rejected", comment?: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }
    if (!isWorkspaceActive(access, session.user.role)) {
      return { error: "Workspace ini sedang ditangguhkan. Hubungi tim support atau selesaikan langganan terlebih dahulu." }
    }

    // Check if user is an allowed reviewer
    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
    if (!rbac.allowed) return { error: "Forbidden: Missing content.read permission" }

    const tenantDb = await getTenantDb(tenantSlug)
    const entry = await tenantDb.contentEntry.findFirst({
      where: { id: entryId, tenantId: access.tenantId, deletedAt: null },
      select: { id: true, status: true, contentTypeId: true, contentType: { select: { slug: true } } },
    })
    if (!entry) return { error: "Entry not found" }
    if (entry.status !== "IN_REVIEW") {
      return { error: "Review decisions are only accepted while content is In Review" }
    }

    const normalizedComment = comment?.trim().slice(0, 2000)
    const result = await submitReview(entry.id, session.user.id, decision, normalizedComment, tenantDb)

    // If all approved or rejected, update the entry status accordingly
    if (result.allApproved || result.rejected) {
      const status: ContentStatus = result.allApproved ? "APPROVED" : "REJECTED"
      
      const updated = await tenantDb.contentEntry.updateMany({
        where: { id: entryId, tenantId: access.tenantId, status: "IN_REVIEW", deletedAt: null },
        data: { status, reviewComment: normalizedComment },
      })

      if (updated.count > 0) {
        triggerWebhooks(access.tenantId, WebhookEvents.CONTENT_UPDATED, {
          entry: { id: entry.id, contentType: entry.contentType?.slug ?? entry.contentTypeId, status },
        }).catch(() => {})
        if (entry.contentType?.slug) {
          await invalidateContentCaches(access.tenant.slug, entry.contentType.slug, access.tenantId)
        }
      }
    }

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.CONTENT_UPDATED,
      entity: "content_review",
      entityId: entry.id,
      data: {
        decision,
        status: result.allApproved ? "APPROVED" : result.rejected ? "REJECTED" : entry.status,
        comment: normalizedComment || null,
      },
    })

    revalidatePath(`/dashboard/${tenantSlug}/cms/content`)
    return { success: true, ...result }
  } catch (error) {
    console.error("Error submitting review:", error)
    const msg = error instanceof Error ? error.message : ""
    if (msg.includes("turn") || msg.includes("pending review") || msg.includes("already been decided")) {
      return { error: msg }
    }
    return { error: "Gagal mengirim keputusan review." }
  }
}
