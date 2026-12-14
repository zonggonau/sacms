import { NextResponse } from "next/server"
import { z } from "zod"
import { getTenantDbById, type Prisma } from "@/lib/database"
import { invalidatePermissionCache } from "@/lib/permissions-engine"
import { invalidatePattern } from "@/lib/cache"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"

const ALL_ACTIONS = ["find", "findOne", "create", "update", "delete"] as const

const PermissionsSchema = z.object({
  permissions: z
    .array(
      z.object({
        contentTypeSlug: z.string().min(1).max(80).regex(/^(\*|[a-z0-9-]+)$/, "Invalid contentTypeSlug"),
        action: z.enum(ALL_ACTIONS),
        granted: z.boolean().default(true),
        conditions: z
          .record(z.string(), z.unknown())
          .refine((val) => JSON.stringify(val).length <= 8192, "Conditions payload too large")
          .optional(),
      }),
    )
    .max(500),
})

export const GET = withStaffAuth(
  async (_request, context, { access }) => {
    const { roleId } = await context.params
    const tenantDb = await getTenantDbById(access.tenantId)
    const role = await tenantDb.memberRole.findFirst({
      where: { id: roleId, tenantId: access.tenantId },
      select: {
        permissions: { orderBy: [{ contentTypeSlug: "asc" }, { action: "asc" }] },
      },
    })
    if (!role) return apiError("not_found", { message: "Role not found" })
    return NextResponse.json(
      { permissions: role.permissions },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)

/** PUT replaces the entire permission set for a role (idempotent matrix save). */
export const PUT = withStaffAuth(
  async (request, context, { access, session }) => {
    const { roleId } = await context.params
    const tenantDb = await getTenantDbById(access.tenantId)
    const body = await readJson(request, PermissionsSchema)
    if (!body.ok) return body.response
    const { permissions } = body.data
    const keys = new Set(permissions.map(({ contentTypeSlug, action }) => JSON.stringify([contentTypeSlug, action])))
    if (keys.size !== permissions.length) return apiError("validation", { message: "Each permission may appear only once" })

    const role = await tenantDb.$transaction(async (tx) => {
      // Concurrent saves for one role must serialize the whole replacement.
      const [lockedRole] = await tx.$queryRaw<Array<{ slug: string }>>`
        SELECT slug FROM "member_roles" WHERE id = ${roleId} AND "tenantId" = ${access.tenantId} FOR UPDATE
      `
      if (!lockedRole) return null
      await tx.memberRolePermission.deleteMany({ where: { memberRoleId: roleId } })
      // If all permissions were unchecked, persist explicit deny-all rows on "*"
      // so permissions-engine never treats an empty table as "unconfigured" and
      // silently falls back to permissive DEFAULT_PUBLIC/AUTHENTICATED permissions.
      const rowsToInsert =
        permissions.length > 0
          ? permissions.map(({ contentTypeSlug, action, granted, conditions }) => ({
              memberRoleId: roleId,
              contentTypeSlug,
              action,
              granted,
              ...(conditions !== undefined ? { conditions: conditions as Prisma.InputJsonValue } : {}),
            }))
          : ALL_ACTIONS.map((action) => ({
              memberRoleId: roleId,
              contentTypeSlug: "*",
              action,
              granted: false,
            }))

      await tx.memberRolePermission.createMany({ data: rowsToInsert })
      return lockedRole
    })
    if (!role) return apiError("not_found", { message: "Role not found" })

    await invalidatePermissionCache(access.tenantId, role.slug)
    if (access.tenant?.slug) {
      void invalidatePattern(`public_api:${access.tenant.slug}:*`).catch(() => {})
    }
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "member_role.permissions_updated",
      entity: "MemberRole",
      entityId: roleId,
      data: { roleSlug: role.slug, count: permissions.length, explicitDenyAll: permissions.length === 0 },
    })
    return NextResponse.json(
      { ok: true, count: permissions.length },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)
