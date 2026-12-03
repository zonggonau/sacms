import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { deleteFromStorage } from "@/lib/r2"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"
import { triggerWebhooks, WebhookEvents } from "@/lib/webhooks"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { mediaUpdateSchema } from "@/lib/validations/media"

/** PATCH — update media metadata (needs media.upload). */
export const PATCH = withStaffAuth(async (request, context, { access, session }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_UPLOAD)) {
    return apiError("forbidden", { message: "Missing media.upload permission" })
  }
  const { tenant: tenantSlug, mediaId } = await context.params
  const parsed = await readJson(request, mediaUpdateSchema)
  if (!parsed.ok) return parsed.response

  const tenantDb = await getTenantDb(tenantSlug)
  const existing = await tenantDb.media.findFirst({ where: { id: mediaId, tenantId: access.tenantId } })
  if (!existing) return apiError("not_found", { message: "Media not found" })

  if (parsed.data.folderId) {
    const folder = await tenantDb.mediaFolder.findFirst({
      where: { id: parsed.data.folderId, tenantId: access.tenantId },
      select: { id: true },
    })
    if (!folder) return apiError("not_found", { message: "Folder target tidak ditemukan." })
  }

  const updated = await tenantDb.media.update({
    where: { id: mediaId },
    data: {
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.alt !== undefined ? { alt: parsed.data.alt } : {}),
      ...(parsed.data.caption !== undefined ? { caption: parsed.data.caption } : {}),
      ...(parsed.data.folderId !== undefined ? { folderId: parsed.data.folderId } : {}),
    },
  })

  logAudit({
    tenantId: access.tenantId,
    userId: session.user.id,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "Media",
    entityId: mediaId,
    data: { name: updated.name, folderId: updated.folderId },
  })

  return NextResponse.json({ media: updated })
})

/** DELETE — remove a media asset and its stored file (needs media.delete). */
export const DELETE = withStaffAuth(async (_request, context, { access, session }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_DELETE)) {
    return apiError("forbidden", { message: "Missing media.delete permission" })
  }
  const { tenant: tenantSlug, mediaId } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)

  const media = await tenantDb.media.findFirst({ where: { id: mediaId, tenantId: access.tenantId } })
  if (!media) return apiError("not_found", { message: "Media not found" })

  // Delete DB row first so storage flakiness never leaves an undeletable ghost record
  await tenantDb.media.delete({ where: { id: mediaId } })

  if (media.storageKey) {
    try {
      await deleteFromStorage(media.storageKey, access.tenantId)
    } catch (err) {
      console.error("[media DELETE] storage delete failed:", err)
    }
  }

  triggerWebhooks(access.tenantId, WebhookEvents.MEDIA_DELETED, {
    media: { id: media.id, name: media.name },
  }).catch(() => {})

  logAudit({
    tenantId: access.tenantId,
    userId: session.user.id,
    action: AuditAction.MEDIA_DELETED,
    entity: "Media",
    entityId: mediaId,
    data: { name: media.name, mimeType: media.mimeType },
  })

  return NextResponse.json({ success: true })
})

/** GET — single media asset (needs media.read). */
export const GET = withStaffAuth(async (_request, context, { access }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_READ)) {
    return apiError("forbidden", { message: "Missing media.read permission" })
  }
  const { tenant: tenantSlug, mediaId } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)

  const media = await tenantDb.media.findFirst({ where: { id: mediaId, tenantId: access.tenantId } })
  if (!media) return apiError("not_found", { message: "Media not found" })
  return NextResponse.json({ media })
})
