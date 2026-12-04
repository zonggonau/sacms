import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { updatePermissionSchema } from "@/lib/validations"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { AuditAction, logAudit } from "@/lib/audit-log"
import { SYSTEM_PLATFORM_PERMISSION_NAMES } from "@/lib/rbac/platform-permissions"

export const PATCH = withAdminAuth(async (request, context, { session }) => {
  const { id } = await context.params
  const target = await db.permission.findUnique({ where: { id } })
  if (!target) return apiError("not_found", { message: "Izin tidak ditemukan" })

  const result = await validateBody(request, updatePermissionSchema)
  if ("error" in result) return result.error
  const data = { ...result.data }

  if (data.name) {
    data.name = data.name.trim().toLowerCase()
    if (SYSTEM_PLATFORM_PERMISSION_NAMES.has(target.name) && data.name !== target.name) {
      return apiError("validation", {
        message: "Kode slug izin bawaan sistem tidak boleh diubah.",
      })
    }
    const existing = await db.permission.findUnique({ where: { name: data.name } })
    if (existing && existing.id !== id) {
      return apiError("conflict", { message: "Izin dengan kode slug tersebut sudah ada" })
    }
  }

  const permission = await db.permission.update({ where: { id }, data })

  logAudit({
    userId: session.user.id,
    action: AuditAction.RBAC_UPDATED,
    entity: "Permission",
    entityId: id,
    data: { op: "updated", name: permission.name, changedFields: Object.keys(data) },
  })

  return NextResponse.json({ permission })
})

export const DELETE = withAdminAuth(async (_request, context, { session }) => {
  const { id } = await context.params
  const target = await db.permission.findUnique({ where: { id } })
  if (!target) return apiError("not_found", { message: "Izin tidak ditemukan" })

  if (SYSTEM_PLATFORM_PERMISSION_NAMES.has(target.name)) {
    return apiError("validation", {
      message: `Izin bawaan sistem "${target.name}" tidak dapat dihapus.`,
    })
  }

  await db.permission.delete({ where: { id } })

  logAudit({
    userId: session.user.id,
    action: AuditAction.RBAC_UPDATED,
    entity: "Permission",
    entityId: id,
    data: { op: "deleted", name: target.name },
  })

  return NextResponse.json({ success: true })
})
