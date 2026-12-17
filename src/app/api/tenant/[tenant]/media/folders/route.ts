import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { getTenantDb } from "@/lib/database"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"
import { logAudit, AuditAction } from "@/lib/audit-log"

const createFolderSchema = z.object({
  name: z.string().trim().min(1, "Nama folder wajib diisi").max(80, "Nama folder maksimal 80 karakter"),
  parentId: z.string().nullable().optional(),
})

const deleteFolderSchema = z.object({
  folderId: z.string().min(1),
})

export const GET = withStaffAuth(async (_request, context, { access }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_READ)) {
    return apiError("forbidden", { message: "Missing media.read permission" })
  }
  const { tenant: tenantSlug } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)

  try {
    const folders = await tenantDb.mediaFolder.findMany({
      where: { tenantId: access.tenantId },
      orderBy: { name: "asc" },
      take: 200,
      select: {
        id: true,
        name: true,
        parentId: true,
        createdAt: true,
        _count: { select: { media: true } },
      },
    })
    return NextResponse.json({
      folders: folders.map((f) => ({
        id: f.id,
        name: f.name,
        parentId: f.parentId,
        createdAt: f.createdAt,
        count: f._count.media,
      })),
    }, {
      headers: { "Cache-Control": "private, no-store" },
    })
  } catch (err) {
    // Graceful empty fallback for older BYODB schemas without media_folders
    console.warn("[media/folders GET] fallback to empty list:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ folders: [] }, {
      headers: { "Cache-Control": "private, no-store" },
    })
  }
})

export const POST = withStaffAuth(async (request, context, { access, session }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_UPLOAD)) {
    return apiError("forbidden", { message: "Missing media.upload permission" })
  }
  const parsed = await readJson(request, createFolderSchema)
  if (!parsed.ok) return parsed.response

  const { tenant: tenantSlug } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)

  let parentPath = ""
  if (parsed.data.parentId) {
    const parent = await tenantDb.mediaFolder.findFirst({
      where: { id: parsed.data.parentId, tenantId: access.tenantId },
      select: { id: true, path: true },
    })
    if (!parent) return apiError("not_found", { message: "Folder induk tidak ditemukan." })
    parentPath = parent.path.replace(/\/+$/, "")
  }

  const slugPart = parsed.data.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "folder"
  const folderPath = `${parentPath}/${slugPart}-${Date.now().toString(36)}`

  const folder = await tenantDb.mediaFolder.create({
    data: {
      tenantId: access.tenantId,
      name: parsed.data.name,
      path: folderPath,
      parentId: parsed.data.parentId ?? null,
    },
  })

  logAudit({
    tenantId: access.tenantId,
    userId: session.user.id,
    action: AuditAction.MEDIA_UPLOADED,
    entity: "MediaFolder",
    entityId: folder.id,
    data: { name: folder.name },
  })

  return NextResponse.json({ folder: { ...folder, count: 0 } }, {
    status: 201,
    headers: { "Cache-Control": "private, no-store" },
  })
})

export const DELETE = withStaffAuth(async (request, context, { access, session }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_DELETE)) {
    return apiError("forbidden", { message: "Missing media.delete permission" })
  }
  const parsed = await readJson(request, deleteFolderSchema)
  if (!parsed.ok) return parsed.response

  const { tenant: tenantSlug } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)

  const existing = await tenantDb.mediaFolder.findFirst({
    where: { id: parsed.data.folderId, tenantId: access.tenantId },
    select: { id: true, name: true },
  })
  if (!existing) return apiError("not_found", { message: "Folder tidak ditemukan." })

  // Move assets back to root before removing the folder. Sequential awaits on
  // purpose: the array form of tenantDb.$transaction throws for dedicated-DB
  // tenants (the Proxy strips PrismaPromise branding). If the second step
  // fails, the assets are already at root and the folder can be deleted again.
  await tenantDb.media.updateMany({
    where: { tenantId: access.tenantId, folderId: existing.id },
    data: { folderId: null },
  })
  await tenantDb.mediaFolder.delete({ where: { id: existing.id } })

  logAudit({
    tenantId: access.tenantId,
    userId: session.user.id,
    action: AuditAction.MEDIA_DELETED,
    entity: "MediaFolder",
    entityId: existing.id,
    data: { name: existing.name },
  })

  return NextResponse.json({ success: true }, {
    headers: { "Cache-Control": "private, no-store" },
  })
})
