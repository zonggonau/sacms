import { NextResponse } from "next/server"
import { z } from "zod"
import { getTenantDbById } from "@/lib/database"
import { ensureSystemRoles } from "@/lib/permissions-engine"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"

const MAX_ROLES_PER_TENANT = 50
const ALL_ACTIONS = ["find", "findOne", "create", "update", "delete"] as const

const CreateRoleSchema = z.object({
  name: z.string().min(1).max(60).trim(),
  slug: z.string().min(1).max(60).toLowerCase().regex(/^[a-z0-9-]+$/, "slug must be lowercase alphanumeric and hyphens"),
  description: z.string().max(300).optional(),
})

export const GET = withStaffAuth(
  async (_request, _context, { access }) => {
    const tenantDb = await getTenantDbById(access.tenantId)
    await ensureSystemRoles(access.tenantId, tenantDb)

    const roles = await tenantDb.memberRole.findMany({
      where: { tenantId: access.tenantId },
      include: { _count: { select: { permissions: true } } },
      orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
      take: 100,
    })

    const memberCounts = await tenantDb.member.groupBy({ by: ["role"], where: { tenantId: access.tenantId }, _count: true })
    const countMap = Object.fromEntries(memberCounts.map((r) => [r.role, r._count]))

    return NextResponse.json(
      { roles: roles.map((r) => ({ ...r, memberCount: countMap[r.slug] ?? 0 })) },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)

export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const body = await readJson(request, CreateRoleSchema)
    if (!body.ok) return body.response
    const { name, slug, description } = body.data

    if (slug === "public" || slug === "authenticated") {
      return apiError("validation", { message: `"${slug}" is a reserved system role slug` })
    }

    const tenantDb = await getTenantDbById(access.tenantId)
    const [existing, roleCount] = await Promise.all([
      tenantDb.memberRole.findFirst({ where: { tenantId: access.tenantId, slug } }),
      tenantDb.memberRole.count({ where: { tenantId: access.tenantId } }),
    ])
    if (existing) return apiError("conflict", { message: "A role with this slug already exists" })
    if (roleCount >= MAX_ROLES_PER_TENANT) {
      return apiError("validation", { message: `Maximum ${MAX_ROLES_PER_TENANT} roles per workspace reached` })
    }

    let role
    try {
      const createWithDenyDefaults = async (tx: typeof tenantDb) => {
        const created = await tx.memberRole.create({
          data: { tenantId: access.tenantId, name, slug, description },
        })
        // Persist explicit deny-all rows on "*" so custom roles are fail-closed
        // immediately upon creation (never falling back to permissive defaults).
        if (typeof tx.memberRolePermission?.createMany === "function") {
          await tx.memberRolePermission.createMany({
            data: ALL_ACTIONS.map((action) => ({
              memberRoleId: created.id,
              contentTypeSlug: "*",
              action,
              granted: false,
            })),
          })
        }
        return created
      }
      role =
        typeof tenantDb.$transaction === "function"
          ? await tenantDb.$transaction((tx) => createWithDenyDefaults(tx as unknown as typeof tenantDb))
          : await createWithDenyDefaults(tenantDb)
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === "P2002") {
        return apiError("conflict", { message: "Peran dengan slug ini sudah ada" })
      }
      throw err
    }

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "member_role.created",
      entity: "MemberRole",
      entityId: role.id,
      data: { name, slug },
    })
    return NextResponse.json({ role }, { status: 201, headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)
