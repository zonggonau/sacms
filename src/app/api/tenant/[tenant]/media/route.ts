import { NextResponse } from "next/server"
import crypto from "crypto"
import { db, getTenantDb } from "@/lib/database"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"
import { isAllowedMimeType, validateMagicBytes, sniffMimeTypeFromBuffer } from "@/lib/validations"
import { getUploadPolicy, MAX_UPLOAD_BATCH_BYTES } from "@/lib/upload-policy"
import { deleteFromStorage, uploadTenantMedia, type UploadResult } from "@/lib/r2"
import type { Media } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { triggerWebhooks, WebhookEvents } from "@/lib/webhooks"
import { logAudit, AuditAction } from "@/lib/audit-log"

// GET - list media for a workspace (supports optional q, mime, folderId, page, pageSize)
export const GET = withStaffAuth(async (request, context, { access }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_READ)) {
    return apiError("forbidden", { message: "Missing media.read permission" })
  }
  const { tenant: tenantSlug } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)
  const { searchParams } = new URL(request.url)

  const q = searchParams.get("q")?.trim().slice(0, 120) || ""
  const mime = searchParams.get("mime")?.trim() || ""
  const folderIdParam = searchParams.get("folderId")
  const rawPage = parseInt(searchParams.get("page") || "0", 10)
  const rawPageSize = parseInt(searchParams.get("pageSize") || "0", 10)
  const usePagination = Number.isFinite(rawPage) && rawPage > 0
  const page = usePagination ? Math.max(1, rawPage) : 1
  const pageSize = usePagination ? Math.min(100, Math.max(1, rawPageSize || 48)) : 500

  const where: Record<string, unknown> = { tenantId: access.tenantId }
  if (mime && mime !== "all") {
    where.mimeType = { startsWith: mime }
  }
  if (folderIdParam === "root") {
    where.folderId = null
  } else if (folderIdParam && folderIdParam !== "all") {
    where.folderId = folderIdParam
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { originalName: { contains: q, mode: "insensitive" } },
      { alt: { contains: q, mode: "insensitive" } },
      { caption: { contains: q, mode: "insensitive" } },
    ]
  }

  const [policy, media, total] = await Promise.all([
    getUploadPolicy(),
    tenantDb.media.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    tenantDb.media.count({ where }),
  ])

  return NextResponse.json({
    media,
    meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    uploadPolicy: { maxFileSizeMb: policy.maxFileSizeMb, extensions: policy.extensions },
    permissions: {
      upload: roleHasPermission(access.role, PERMISSIONS.MEDIA_UPLOAD),
      delete: roleHasPermission(access.role, PERMISSIONS.MEDIA_DELETE),
    },
  }, {
    headers: { "Cache-Control": "private, no-store" },
  })
})

// POST - upload media
export const POST = withStaffAuth(async (request, context, { access, session }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_UPLOAD)) {
    return apiError("forbidden", { message: "Missing media.upload permission" })
  }
  const { tenant: tenantSlug } = await context.params
  const tenantId = access.tenantId
  const userId = session.user.id

  const rl = await rateLimit(`media:upload:${tenantId}:${userId}`, RATE_LIMITS.api)
  if (rl && !rl.success) {
    return apiError("rate_limited", { message: "Too many media uploads. Please slow down." })
  }

  // A larger body is cut off before it gets here and would fail to parse.
  const batchTooLarge = `Total satu kali unggah maksimal ${MAX_UPLOAD_BATCH_BYTES / 1024 / 1024} MB. Unggah berkas secara bertahap.`
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD_BATCH_BYTES + 1024 * 1024) {
    return apiError("validation", { message: batchTooLarge })
  }

  const formData = await request.formData()
  const rawFolderId = formData.get("folderId")
  const folderId = typeof rawFolderId === "string" && rawFolderId.trim() && rawFolderId !== "all" && rawFolderId !== "root"
    ? rawFolderId.trim()
    : null
  const files = [...formData.getAll("files"), ...formData.getAll("file")]
    .filter((value): value is File => typeof value !== "string")

  if (files.length === 0) return apiError("validation", { message: "No files provided" })
  if (files.length > 20) {
    return apiError("validation", { message: "Maximum 20 files per upload batch" })
  }
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
  if (totalBytes > MAX_UPLOAD_BATCH_BYTES) {
    return apiError("validation", { message: batchTooLarge })
  }

  const { checkStorageUpload } = await import("@/lib/plan-enforcement")
  const storage = await checkStorageUpload(tenantId, totalBytes)
  if (!storage.allowed) return apiError("plan_limit", { message: storage.message })

  // Validate the entire request before touching storage or creating any records.
  const policy = await getUploadPolicy()
  const validatedFiles: Array<{ file: File; buffer: Buffer; mimeType: string }> = []
  for (const file of files) {
    if (file.size <= 0 || file.size > policy.maxBytes) {
      return apiError("validation", { message: `${file.name}: file size must be between 1 byte and ${policy.maxFileSizeMb} MB` })
    }
    const buffer = Buffer.from(await file.arrayBuffer())
    let mimeType = file.type || "application/octet-stream"
    if (mimeType === "application/octet-stream") {
      mimeType = file.name.toLowerCase().endsWith(".docx")
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : sniffMimeTypeFromBuffer(buffer) ?? ""
    }
    if (!mimeType) {
      return apiError("validation", { message: `${file.name}: unrecognized or corrupted file` })
    }
    if (!isAllowedMimeType(mimeType) || !validateMagicBytes(buffer, mimeType)) {
      return apiError("validation", { message: `${file.name}: unsupported file type or invalid file signature (${mimeType})` })
    }
    if (!policy.allowsMimeType(mimeType)) {
      return apiError("validation", { message: `${file.name}: format ini tidak diizinkan. Yang diizinkan: ${policy.extensions.join(", ")}` })
    }
    validatedFiles.push({ file, buffer, mimeType })
  }

  const tenantDb = await getTenantDb(tenantSlug)
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true, slug: true } })

  // Validate folder ownership if provided
  let resolvedFolderId: string | null = null
  if (folderId && tenantDb.mediaFolder?.findFirst) {
    try {
      const folder = await tenantDb.mediaFolder.findFirst({
        where: { id: folderId, tenantId },
        select: { id: true },
      })
      if (folder) resolvedFolderId = folder.id
    } catch {
      resolvedFolderId = null
    }
  }

  const uploadedMedia: Media[] = []
  const failures: Array<{ name: string; error: string }> = []
  const duplicates: Array<{ name: string; existingName: string }> = []

  for (const { file, buffer, mimeType } of validatedFiles) {
    // Lightweight duplicate check by size + originalName (warns user without blocking upload)
    const contentHash = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 16)
    try {
      const existingSame = await tenantDb.media.findFirst({
        where: { tenantId, size: file.size, originalName: file.name },
        select: { originalName: true },
      })
      if (existingSame) {
        duplicates.push({ name: file.name, existingName: existingSame.originalName })
      }
    } catch {
      // Non-blocking duplicate detection
    }

    let upload: UploadResult
    try {
      upload = await uploadTenantMedia(tenant ?? { id: tenantId, slug: tenantSlug }, buffer, file.name, mimeType)
    } catch (error) {
      console.error("[media POST] Failed to write object:", error)
      failures.push({ name: file.name, error: "Failed to upload file to storage" })
      continue
    }

    let media: Media | null
    const baseRecordData = {
      tenantId,
      name: file.name.replace(/\.[^/.]+$/, ""),
      originalName: file.name,
      mimeType,
      size: file.size,
      ...upload,
      uploadedBy: userId,
      ...(resolvedFolderId ? { folderId: resolvedFolderId } : {}),
    }
    try {
      media = await tenantDb.media.create({ data: baseRecordData })
    } catch (error: any) {
      // Legacy BYODB fallback: if `variantBytes` column does not exist yet on dedicated DB, retry without it
      const msg = String(error?.message || "")
      if (msg.includes("variantBytes")) {
        try {
          const { variantBytes: _omit, ...legacyData } = baseRecordData
          media = await tenantDb.media.create({ data: legacyData as any })
        } catch (retryErr) {
          console.error("[media POST] Legacy retry failed:", retryErr)
          media = null
        }
      } else {
        console.error("[media POST] Failed to record uploaded media:", error)
        media = null
      }
      if (!media) {
        try {
          media = await tenantDb.media.findFirst({ where: { tenantId, storageKey: upload.storageKey } })
          if (!media) await deleteFromStorage(upload.storageKey, tenantId)
        } catch (cleanupError) {
          console.error("[media POST] Failed to reconcile uploaded object:", cleanupError)
        }
        if (!media) {
          failures.push({ name: file.name, error: "Failed to save media record" })
          continue
        }
      }
    }

    uploadedMedia.push(media)
    triggerWebhooks(tenantId, WebhookEvents.MEDIA_UPLOADED, {
      media: { id: media.id, name: media.name, mimeType: media.mimeType, size: media.size, url: media.url },
    }).catch(() => {})
    logAudit({
      tenantId,
      userId,
      action: AuditAction.MEDIA_UPLOADED,
      entity: "Media",
      entityId: media.id,
      data: { name: media.name, mimeType: media.mimeType, size: media.size, sha256Prefix: contentHash },
    })
  }

  return NextResponse.json({
    media: uploadedMedia,
    url: uploadedMedia[0]?.url,
    file: uploadedMedia[0],
    failures,
    duplicates,
    error: uploadedMedia.length === 0 ? failures[0]?.error : undefined,
  }, {
    status: uploadedMedia.length > 0 ? 200 : 503,
    headers: { "Cache-Control": "private, no-store" },
  })
})
