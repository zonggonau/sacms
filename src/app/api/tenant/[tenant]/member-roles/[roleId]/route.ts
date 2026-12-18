import { NextResponse } from "next/server"
import { z } from "zod"
import { db, getTenantDbById } from "@/lib/database"
import { invalidatePermissionCache } from "@/lib/permissions-engine"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"

const UpdateSchema = z.object({
  name: z.string().min(1).max(60).trim().optional(),
  description: z.string().max(300).optional(),
})

export const GET = withStaffAuth(
  async (_request, context, { access }) => {
    const { roleId } = await context.params
    const tenantDb = await getTenantDbById(access.tenantId)
    const role = await tenantDb.memberRole.findFirst({
      where: { id: roleId, tenantId: access.tenantId },
      include: { permissions: { orderBy: [{ contentTypeSlug: "asc" }, { action: "asc" }] } },
    })
    if (!role) return apiError("not_found", { message: "Role not found" })
    return NextResponse.json({ role }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)

export const PATCH = withStaffAuth(
  async (request, context, { access, session }) => {
    const { roleId } = await context.params
    const tenantDb = await getTenantDbById(access.tenantId)
    const role = await tenantDb.memberRole.findFirst({ where: { id: roleId, tenantId: access.tenantId } })
    if (!role) return apiError("not_found", { message: "Role not found" })
    if (role.isSystem) return apiError("forbidden", { message: "System roles cannot be renamed" })

    const body = await readJson(request, UpdateSchema)
    if (!body.ok) return body.response

    const updated = await tenantDb.memberRole.update({
      where: { id: roleId, tenantId: access.tenantId },
      data: body.data,
    })
    await invalidatePermissionCache(access.tenantId, role.slug)
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "member_role.updated",
      entity: "MemberRole",
      entityId: roleId,
      data: { slug: role.slug, changes: body.data },
    })
    return NextResponse.json({ role: updated }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)

export const DELETE = withStaffAuth(
  async (_request, context, { access, session }) => {
    const { roleId } = await context.params
    const tenantDb = await getTenantDbById(access.tenantId)
    const role = await tenantDb.memberRole.findFirst({ where: { id: roleId, tenantId: access.tenantId } })
    if (!role) return apiError("not_found", { message: "Role not found" })
    if (role.isSystem) return apiError("forbidden", { message: "System roles cannot be deleted" })
    const policy = await db.tenant.findUnique({ where: { id: access.tenantId }, select: { memberDefaultRole: true } })
    if (policy?.memberDefaultRole === role.slug) {
      return apiError("conflict", { message: "Role ini adalah role bawaan untuk pendaftar baru. Pilih role bawaan lain dulu di halaman Pengguna Aplikasi, lalu hapus." })
    }

    // Member.role is a plain slug with no foreign key, so check & delete atomically when supported.
    const runDelete = async (tx: typeof tenantDb) => {
      const count = await tx.member.count({ where: { tenantId: access.tenantId, role: role.slug } })
      if (count > 0) return count
      await tx.memberRole.delete({ where: { id: roleId } })
      return 0
    }
    const inUse =
      typeof tenantDb.$transaction === "function"
        ? await tenantDb.$transaction((tx) => runDelete(tx as unknown as typeof tenantDb))
        : await runDelete(tenantDb)
    if (inUse > 0) {
      return apiError("conflict", { message: `Role ini masih dipakai ${inUse} anggota. Pindahkan anggota itu ke role lain dulu, lalu hapus.` })
    }

    await invalidatePermissionCache(access.tenantId, role.slug)
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "member_role.deleted",
      entity: "MemberRole",
      entityId: roleId,
      data: { slug: role.slug, name: role.name },
    })
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)
