import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { createPermissionSchema } from "@/lib/validations"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { AuditAction, logAudit } from "@/lib/audit-log"
import { DEFAULT_PLATFORM_PERMISSIONS } from "@/lib/rbac/platform-permissions"

// GET /api/admin/rbac/permissions - platform-admin permissions catalog
export const GET = withAdminAuth(async () => {
  let permissions = await db.permission.findMany({
    orderBy: [{ category: "asc" }, { name: "asc" }],
  })

  if (permissions.length === 0 || (permissions.length >= 10 && !permissions.some((p) => p.category === "support"))) {
    await db.permission.createMany({ data: [...DEFAULT_PLATFORM_PERMISSIONS], skipDuplicates: true })
    permissions = await db.permission.findMany({
      orderBy: [{ category: "asc" }, { name: "asc" }],
    })
  }

  return NextResponse.json({ permissions })
})

// POST /api/admin/rbac/permissions - create a permission
export const POST = withAdminAuth(async (request, _context, { session }) => {
  const result = await validateBody(request, createPermissionSchema)
  if ("error" in result) return result.error
  const name = result.data.name.trim().toLowerCase()
  const { displayName, description, category } = result.data

  const existing = await db.permission.findUnique({ where: { name } })
  if (existing) return apiError("conflict", { message: "Izin dengan kode slug tersebut sudah ada" })

  const permission = await db.permission.create({
    data: {
      name,
      displayName: displayName?.trim() || name,
      description: description?.trim() || null,
      category: category?.trim() || "general",
    },
  })

  logAudit({
    userId: session.user.id,
    action: AuditAction.RBAC_UPDATED,
    entity: "Permission",
    entityId: permission.id,
    data: { op: "created", name: permission.name, category: permission.category },
  })

  return NextResponse.json({ permission })
})
