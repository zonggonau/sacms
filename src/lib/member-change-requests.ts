import { z } from "zod"
import { db, getTenantDbById } from "@/lib/database"
import { invalidatePattern } from "@/lib/cache"
import { logAudit } from "@/lib/audit-log"
import { EXCLUDE_PLATFORM_CONTENT_TYPES } from "@/lib/platform-content-types"
import { ensureSystemRoles, getSystemDefaultPermissions, invalidatePermissionCache, isOwnOnly, type ContentAction } from "@/lib/permissions-engine"
import { memberFieldSchema, memberFieldsSchema, readMemberFields, type MemberField } from "@/lib/member-fields"

// Changes to member fields, roles and permissions that an AI agent proposes over
// Workspace MCP. Nothing is applied until a workspace admin approves it in the
// dashboard; the agent has no way to approve.

const ACTIONS = ["find", "findOne", "create", "update", "delete"] as const
const MAX_ROLES = 50
const roleSlug = z.string().regex(/^[a-z0-9-]{1,60}$/, "role slugs use lowercase letters, digits and hyphens")

export const memberChangesSchema = z.object({
  upsertFields: z.array(memberFieldSchema).max(40).optional().describe("Custom member fields to add, or to replace by slug. Other fields stay."),
  removeFieldSlugs: z.array(z.string().max(40)).max(40).optional().describe("Field definitions to remove. Stored values are kept."),
  createRoles: z.array(z.object({ slug: roleSlug, name: z.string().trim().min(1).max(60), description: z.string().max(300).optional() })).max(10).optional()
    .describe("New roles. They start with no permissions. An existing slug is left unchanged."),
  defaultRole: roleSlug.optional().describe("Role given to members who register themselves."),
  permissions: z.array(z.object({
    role: roleSlug,
    contentTypeSlug: z.string().regex(/^(\*|[a-z0-9-]{1,80})$/).describe("Content Type slug, or \"*\" for every type without its own rule."),
    actions: z.array(z.enum(ACTIONS)).min(1),
    access: z.enum(["none", "own", "all"]).describe("\"own\": only entries that member created. For create, \"own\" and \"all\" are the same."),
  })).max(100).optional(),
}).strict()
export type MemberChanges = z.infer<typeof memberChangesSchema>

type Access = "none" | "own" | "all"
type TenantDb = Awaited<ReturnType<typeof getTenantDbById>>

async function loadState(tenantId: string, tenantDb: TenantDb) {
  await ensureSystemRoles(tenantId, tenantDb)
  const [tenant, roles, types] = await Promise.all([
    db.tenant.findUnique({ where: { id: tenantId }, select: { slug: true, memberFields: true, memberDefaultRole: true } }),
    tenantDb.memberRole.findMany({ where: { tenantId }, include: { permissions: true } }),
    tenantDb.contentType.findMany({
      where: { OR: [{ tenantId }, { tenantId: null, ...EXCLUDE_PLATFORM_CONTENT_TYPES }] },
      select: { slug: true, name: true },
    }),
  ])
  return { slug: tenant?.slug ?? "", fields: readMemberFields(tenant?.memberFields), defaultRole: tenant?.memberDefaultRole ?? "authenticated", roles, types }
}
type State = Awaited<ReturnType<typeof loadState>>

function mergeFields(current: MemberField[], changes: MemberChanges): MemberField[] {
  const removed = new Set(changes.removeFieldSlugs)
  const incoming = new Map((changes.upsertFields ?? []).map((field) => [field.slug, field]))
  const kept = current.filter((field) => !removed.has(field.slug)).map((field) => incoming.get(field.slug) ?? field)
  return [...kept, ...(changes.upsertFields ?? []).filter((field) => !kept.some((k) => k.slug === field.slug))]
}

/** Why these changes cannot be applied to the workspace as it is now, or null. */
function findProblem(changes: MemberChanges, state: State): string | null {
  const { upsertFields = [], removeFieldSlugs = [], createRoles = [], permissions = [], defaultRole } = changes
  if (!upsertFields.length && !removeFieldSlugs.length && !createRoles.length && !permissions.length && !defaultRole) return "No changes given."
  if (new Set(upsertFields.map((f) => f.slug)).size !== upsertFields.length) return "upsertFields has the same slug twice."
  const both = upsertFields.find((f) => removeFieldSlugs.includes(f.slug))
  if (both) return `Field "${both.slug}" is both added and removed.`
  const fields = memberFieldsSchema.safeParse(mergeFields(state.fields, changes))
  if (!fields.success) return fields.error.issues[0].message

  if (createRoles.some((r) => r.slug === "public" || r.slug === "authenticated")) return "\"public\" and \"authenticated\" are system roles."
  const roleSlugs = new Set([...state.roles.map((r) => r.slug), ...createRoles.map((r) => r.slug)])
  if (roleSlugs.size > MAX_ROLES) return `A workspace can have at most ${MAX_ROLES} roles.`
  if (defaultRole === "public") return "The default role cannot be \"public\"."
  if (defaultRole && !roleSlugs.has(defaultRole)) return `Unknown member role: ${defaultRole}`

  const typeSlugs = new Set(state.types.map((t) => t.slug))
  const seen = new Set<string>()
  for (const { role, contentTypeSlug, actions, access } of permissions) {
    if (!roleSlugs.has(role)) return `Unknown member role: ${role}`
    if (contentTypeSlug !== "*" && !typeSlugs.has(contentTypeSlug)) return `Unknown Content Type: ${contentTypeSlug}`
    for (const action of actions) {
      const key = `${role}|${contentTypeSlug}|${action}`
      if (seen.has(key)) return `Two rules for ${role} / ${contentTypeSlug} / ${action}.`
      seen.add(key)
      if (role !== "public" || access === "none") continue
      if (access === "own") return "Anonymous visitors own no entries: use \"all\" or \"none\" for the public role."
      if (action !== "find" && action !== "findOne") return "The public role can only be given read access here. Send forms from the server with SACMS_FORM_TOKEN instead."
    }
  }
  return null
}

function currentAccess(state: State, role: string, contentTypeSlug: string, action: ContentAction): Access {
  const found = state.roles.find((r) => r.slug === role)
  if (!found) return "none"
  if (!found.permissions.length) {
    if (!getSystemDefaultPermissions(role)?.[action]) return "none"
    return isOwnOnly(action, null) ? "own" : "all"
  }
  const row = found.permissions.find((p) => p.contentTypeSlug === contentTypeSlug && p.action === action)
    ?? found.permissions.find((p) => p.contentTypeSlug === "*" && p.action === action)
  if (!row?.granted) return "none"
  return isOwnOnly(action, row.conditions) ? "own" : "all"
}

export interface ChangeLine {
  text: string
  /** Opens data up: shown with a warning. */
  risky: boolean
}

const ACTION_LABELS: Record<ContentAction, string> = { find: "Daftar", findOne: "Baca", create: "Buat", update: "Ubah", delete: "Hapus" }
const ACCESS_LABELS: Record<Access, string> = { none: "ditolak", own: "milik sendiri", all: "semua entri" }
const RANK: Record<Access, number> = { none: 0, own: 1, all: 2 }

/** What approving would change, in plain Indonesian, compared with the workspace as it is now. */
function describe(changes: MemberChanges, state: State): ChangeLine[] {
  const lines: ChangeLine[] = []
  const line = (text: string, risky = false) => lines.push({ text, risky })
  for (const field of changes.upsertFields ?? []) {
    const before = state.fields.find((f) => f.slug === field.slug)
    const detail = [`tipe ${field.type}`, field.options?.length ? `opsi: ${field.options.join(", ")}` : "", field.required ? "wajib diisi" : "", field.editableBy === "admin" ? "hanya admin yang mengisi" : "diisi pengguna"].filter(Boolean).join(", ")
    line(`${before ? "Ubah" : "Tambah"} field "${field.name}" (${field.slug}): ${detail}`, before?.editableBy === "admin" && field.editableBy === "member")
  }
  for (const slug of changes.removeFieldSlugs ?? []) if (state.fields.some((f) => f.slug === slug)) line(`Hapus field "${slug}" (data yang tersimpan tetap ada)`)
  for (const role of changes.createRoles ?? []) if (!state.roles.some((r) => r.slug === role.slug)) line(`Buat peran "${role.name}" (${role.slug})`)
  if (changes.defaultRole && changes.defaultRole !== state.defaultRole) line(`Peran bawaan pendaftar baru: ${state.defaultRole} → ${changes.defaultRole}`, true)
  for (const { role, contentTypeSlug, actions, access } of changes.permissions ?? []) {
    const type = contentTypeSlug === "*" ? "semua tipe konten" : state.types.find((t) => t.slug === contentTypeSlug)?.name ?? contentTypeSlug
    for (const action of actions) {
      const before = currentAccess(state, role, contentTypeSlug, action)
      const simple = (value: Access) => (action === "create" ? (value === "none" ? "ditolak" : "diizinkan") : ACCESS_LABELS[value])
      if (simple(before) === simple(access)) continue
      line(`Peran ${role}, ${type}, ${ACTION_LABELS[action]}: ${simple(before)} → ${simple(access)}`, RANK[access] > RANK[before] && (access === "all" && action !== "create" || contentTypeSlug === "*"))
    }
  }
  return lines
}

/** Queue a proposal. A newer proposal replaces one that is still waiting. */
export async function requestMemberChanges(input: { tenantId: string; reason: string; changes: MemberChanges }) {
  const tenantDb = await getTenantDbById(input.tenantId)
  const state = await loadState(input.tenantId, tenantDb)
  const problem = findProblem(input.changes, state)
  if (problem) return { ok: false as const, error: problem }
  const lines = describe(input.changes, state)
  if (!lines.length) return { ok: false as const, error: "The workspace already matches these changes." }

  const [, request] = await db.$transaction([
    db.memberChangeRequest.updateMany({ where: { tenantId: input.tenantId, status: "pending" }, data: { status: "superseded" } }),
    db.memberChangeRequest.create({ data: { tenantId: input.tenantId, reason: input.reason, changes: input.changes } }),
  ])
  logAudit({ tenantId: input.tenantId, action: "member_changes.requested", entity: "MemberChangeRequest", entityId: request.id, data: { reason: input.reason, changes: input.changes } })
  return { ok: true as const, id: request.id, lines }
}

/** Proposals waiting for this workspace, described against its current state. */
export async function listPendingMemberChanges(tenantId: string) {
  const requests = await db.memberChangeRequest.findMany({ where: { tenantId, status: "pending" }, orderBy: { createdAt: "desc" }, take: 5 })
  if (!requests.length) return []
  const state = await loadState(tenantId, await getTenantDbById(tenantId))
  return requests.map((request) => {
    const parsed = memberChangesSchema.safeParse(request.changes)
    return {
      id: request.id,
      reason: request.reason,
      createdAt: request.createdAt.toISOString(),
      lines: parsed.success ? describe(parsed.data, state) : [],
      problem: parsed.success ? findProblem(parsed.data, state) : "Isi pengajuan tidak bisa dibaca.",
    }
  })
}

async function apply(tenantId: string, changes: MemberChanges): Promise<void> {
  const tenantDb = await getTenantDbById(tenantId)
  const state = await loadState(tenantId, tenantDb)
  const problem = findProblem(changes, state)
  if (problem) throw new Error(problem)

  const { createRoles = [], permissions = [] } = changes
  const touched = new Set([...createRoles, ...permissions.map((p) => ({ slug: p.role }))].map((r) => r.slug))
  if (touched.size) {
    await tenantDb.$transaction(async (tx) => {
      const ids = new Map(state.roles.map((r) => [r.slug, r.id]))
      for (const role of createRoles) {
        if (ids.has(role.slug)) continue
        const created = await tx.memberRole.create({ data: { tenantId, ...role } })
        ids.set(role.slug, created.id)
        await tx.memberRolePermission.createMany({ data: ACTIONS.map((action) => ({ memberRoleId: created.id, contentTypeSlug: "*", action, granted: false })) })
      }
      for (const slug of new Set(permissions.map((p) => p.role))) {
        // A system role without rows runs on built-in defaults, which stop
        // applying with the first row: write them out before changing anything.
        const role = state.roles.find((r) => r.slug === slug)
        const defaults = role && !role.permissions.length ? getSystemDefaultPermissions(slug) : null
        if (role && defaults) {
          await tx.memberRolePermission.createMany({ data: ACTIONS.map((action) => ({ memberRoleId: role.id, contentTypeSlug: "*", action, granted: defaults[action] })), skipDuplicates: true })
        }
      }
      for (const { role, contentTypeSlug, actions, access } of permissions) {
        const memberRoleId = ids.get(role)!
        for (const action of actions) {
          const data = { granted: access !== "none", conditions: { owner: access === "own" } }
          await tx.memberRolePermission.upsert({
            where: { memberRoleId_contentTypeSlug_action: { memberRoleId, contentTypeSlug, action } },
            create: { memberRoleId, contentTypeSlug, action, ...data },
            update: data,
          })
        }
      }
    })
    await Promise.all([...touched].map((slug) => invalidatePermissionCache(tenantId, slug)))
    await invalidatePattern(`public_api:${state.slug}:*`).catch(() => {})
  }

  const fieldsChanged = !!(changes.upsertFields?.length || changes.removeFieldSlugs?.length)
  if (fieldsChanged || changes.defaultRole) {
    await db.tenant.update({
      where: { id: tenantId },
      data: { ...(fieldsChanged ? { memberFields: mergeFields(state.fields, changes) } : {}), ...(changes.defaultRole ? { memberDefaultRole: changes.defaultRole } : {}) },
    })
  }
}

/** Approve or reject. The status change is conditional, so a request is decided only once. */
export async function decideMemberChanges(input: { tenantId: string; id: string; decision: "approve" | "reject"; userId: string }) {
  const { tenantId, id, decision, userId } = input
  const claimed = await db.memberChangeRequest.updateMany({
    where: { id, tenantId, status: "pending" },
    data: { status: decision === "approve" ? "processing" : "rejected", decidedBy: userId, decidedAt: new Date() },
  })
  if (!claimed.count) return { ok: false as const, status: 409, error: "Pengajuan ini sudah diputuskan, diganti pengajuan baru, atau tidak ditemukan." }

  let error: string | null = null
  if (decision === "approve") {
    try {
      const request = await db.memberChangeRequest.findFirstOrThrow({ where: { id, tenantId } })
      await apply(tenantId, memberChangesSchema.parse(request.changes))
    } catch (err) {
      error = err instanceof Error ? err.message : "Gagal menerapkan perubahan."
    }
    await db.memberChangeRequest.update({ where: { id }, data: { status: error ? "failed" : "approved", resultMessage: error?.slice(0, 500) ?? null } })
  }
  logAudit({ tenantId, userId, action: `member_changes.${error ? "failed" : decision === "approve" ? "approved" : "rejected"}`, entity: "MemberChangeRequest", entityId: id })
  return error ? { ok: false as const, status: 422, error } : { ok: true as const }
}
