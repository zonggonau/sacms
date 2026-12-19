// Workspace MCP — media library tools (list_media, upload_media, delete_media).
import { z } from "zod"
import { db, getTenantDb } from "@/lib/database"
import { deleteFromStorage, uploadTenantMedia, type UploadResult } from "@/lib/r2"
import {
  isAllowedMimeType,
  validateMagicBytes,
  sniffMimeTypeFromBuffer,
} from "@/lib/validations"
import { getUploadPolicy } from "@/lib/upload-policy"
import { triggerWebhooks, WebhookEvents } from "@/lib/webhooks"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { fetchRemoteMediaSafely, MediaImportError } from "@/lib/infrastructure/media-url-import"
import { authContext, hasScope, permissionDenied, UNAUTHORIZED, type McpServer } from "./context"

const MCP_MEDIA_MAX_BYTES = 5 * 1024 * 1024 // 5 MB cap for JSON-RPC base64 uploads

const MEDIA_ITEM_OUTPUT = z.object({
  id: z.string(),
  name: z.string(),
  originalName: z.string(),
  mimeType: z.string(),
  size: z.number(),
  url: z.string(),
  thumbnailUrl: z.string().nullable(),
  mediumUrl: z.string().nullable(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  alt: z.string().nullable(),
  createdAt: z.string(),
})

function serializeMedia(m: {
  id: string
  name: string
  originalName: string
  mimeType: string
  size: number
  url: string
  thumbnailUrl: string | null
  mediumUrl: string | null
  width: number | null
  height: number | null
  alt: string | null
  createdAt: Date
}) {
  return {
    id: m.id,
    name: m.name,
    originalName: m.originalName,
    mimeType: m.mimeType,
    size: m.size,
    url: m.url,
    thumbnailUrl: m.thumbnailUrl,
    mediumUrl: m.mediumUrl,
    width: m.width,
    height: m.height,
    alt: m.alt,
    createdAt: m.createdAt.toISOString(),
  }
}

export function registerMediaTools(server: McpServer) {
  server.registerTool(
    "list_media",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "List Workspace Media Files",
      description:
        "List uploaded media assets (images, PDFs, documents) in this workspace's media library with optional search and MIME-type filtering. Use returned URLs or IDs in media/mediaMultiple fields.",
      inputSchema: {
        search: z.string().max(120).optional().describe("Case-insensitive filter on file name or alt text."),
        mimeTypePrefix: z.string().max(60).optional().describe("Filter by MIME prefix, e.g. 'image/' or 'application/pdf'."),
        page: z.number().int().min(1).default(1).describe("Page number (1-indexed)."),
        limit: z.number().int().min(1).max(100).default(25).describe("Items per page (max 100)."),
      },
      outputSchema: {
        items: z.array(MEDIA_ITEM_OUTPUT),
        total: z.number(),
        page: z.number(),
        limit: z.number(),
      },
    },
    async ({ search, mimeTypePrefix, page, limit }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const tenantDb = await getTenantDb(auth.tenantSlug)
      const where: Record<string, unknown> = { tenantId: auth.tenantId }
      if (mimeTypePrefix?.trim()) {
        where.mimeType = { startsWith: mimeTypePrefix.trim() }
      }
      if (search?.trim()) {
        const q = search.trim()
        where.OR = [
          { name: { contains: q, mode: "insensitive" } },
          { originalName: { contains: q, mode: "insensitive" } },
          { alt: { contains: q, mode: "insensitive" } },
        ]
      }

      const [rows, total] = await Promise.all([
        tenantDb.media.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
        }),
        tenantDb.media.count({ where }),
      ])

      const structured = {
        items: rows.map(serializeMedia),
        total,
        page,
        limit,
      }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  server.registerTool(
    "upload_media",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      title: "Upload Media to Workspace Library",
      description:
        "Upload an image or document (base64, up to 5 MB) into this workspace's media storage (including BYOS MinIO when configured) and register it in the Media Library. Returns the stored URL and ID for use in Content Entries or Single Types.",
      inputSchema: {
        filename: z.string().trim().min(1).max(150).describe("File name including extension, e.g. 'hero-banner.webp' or 'brochure.pdf'."),
        base64: z
          .string()
          .min(4)
          .max(Math.ceil((MCP_MEDIA_MAX_BYTES / 3) * 4) + 128)
          .describe("Raw base64 file bytes (with or without a data URI prefix), up to 5 MB decoded."),
        mimeType: z.string().max(120).optional().describe("MIME type (e.g. 'image/png'). Auto-detected from file bytes if omitted."),
        alt: z.string().max(500).optional().describe("Optional alt text for accessibility."),
      },
      outputSchema: {
        media: MEDIA_ITEM_OUTPUT,
      },
    },
    async ({ filename, base64, mimeType: suppliedMime, alt }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "write")) return permissionDenied("write")

      // Strip optional data URI prefix (e.g. data:image/png;base64,...)
      const cleanBase64 = base64.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "")
      const buffer = Buffer.from(cleanBase64, "base64")
      const policy = await getUploadPolicy()
      const maxBytes = Math.min(MCP_MEDIA_MAX_BYTES, policy.maxBytes)
      const maxMb = maxBytes / 1024 / 1024
      if (!buffer.length || buffer.length > maxBytes) {
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "INVALID_SIZE", message: `Ukuran file harus antara 1 byte dan ${maxMb} MB.` },
          content: [{ type: "text" as const, text: `❌ Ukuran file tidak valid (harus 1 byte – ${maxMb} MB).` }],
        }
      }

      let mimeType = suppliedMime?.trim() || "application/octet-stream"
      if (mimeType === "application/octet-stream") {
        mimeType = filename.toLowerCase().endsWith(".docx")
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : sniffMimeTypeFromBuffer(buffer) ?? ""
      }
      if (!mimeType || !isAllowedMimeType(mimeType) || !policy.allowsMimeType(mimeType) || !validateMagicBytes(buffer, mimeType)) {
        return {
          isError: true as const,
          structuredContent: {
            ok: false,
            code: "UNSUPPORTED_MEDIA_TYPE",
            message: `Tipe file atau signature tidak didukung (${mimeType || "unknown"}).`,
          },
          content: [{ type: "text" as const, text: `❌ Tipe file atau magic bytes tidak valid (${mimeType || "unknown"}).` }],
        }
      }

      const { checkStorageUpload } = await import("@/lib/plan-enforcement")
      const storageCheck = await checkStorageUpload(auth.tenantId, buffer.length)
      if (!storageCheck.allowed) {
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "STORAGE_LIMIT", message: storageCheck.message || "Batas storage tercapai." },
          content: [{ type: "text" as const, text: `❌ ${storageCheck.message || "Batas storage workspace tercapai."}` }],
        }
      }

      const tenant = await db.tenant.findUnique({ where: { id: auth.tenantId }, select: { id: true, slug: true } })
      let upload: UploadResult
      try {
        upload = await uploadTenantMedia(tenant ?? { id: auth.tenantId, slug: auth.tenantSlug }, buffer, filename, mimeType)
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal mengunggah file ke storage."
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "UPLOAD_FAILED", message: msg },
          content: [{ type: "text" as const, text: `❌ Gagal mengunggah media: ${msg}` }],
        }
      }

      const tenantDb = await getTenantDb(auth.tenantSlug)
      let media
      try {
        media = await tenantDb.media.create({
          data: {
            tenantId: auth.tenantId,
            name: filename.replace(/\.[^/.]+$/, ""),
            originalName: filename,
            mimeType,
            size: buffer.length,
            alt: alt?.trim() || null,
            ...upload,
          },
        })
      } catch (err: unknown) {
        await deleteFromStorage(upload.storageKey, auth.tenantId).catch(() => {})
        const msg = err instanceof Error ? err.message : "Gagal menyimpan metadata media."
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "DB_ERROR", message: msg },
          content: [{ type: "text" as const, text: `❌ Gagal mencatat media di database: ${msg}` }],
        }
      }

      triggerWebhooks(auth.tenantId, WebhookEvents.MEDIA_UPLOADED, {
        media: { id: media.id, name: media.name, mimeType: media.mimeType, size: media.size, url: media.url },
      }).catch(() => {})

      logAudit({
        tenantId: auth.tenantId,
        action: AuditAction.MEDIA_UPLOADED,
        entity: "Media",
        entityId: media.id,
        data: { name: media.name, mimeType: media.mimeType, size: media.size, source: "mcp" },
      })

      const structured = { media: serializeMedia(media) }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  server.registerTool(
    "import_media_from_url",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      title: "Import Media from Public HTTPS URL",
      description:
        "Download a real, licensed image (e.g. from images.unsplash.com or images.pexels.com) directly from a public HTTPS URL into this workspace's media storage without sending base64 through the LLM context. Automatically validates SSRF/magic bytes, rejects SVG/HTML, optimizes raster images to WebP (max 1920px), and returns the stored Media ID + URL ready for Content Entries, Single Types, or seed_sample_content(mediaIds).",
      inputSchema: {
        url: z.string().trim().url().max(2000).describe("Public HTTPS URL of the image (e.g. 'https://images.unsplash.com/photo-...')."),
        filename: z.string().trim().min(1).max(150).optional().describe("Optional descriptive filename, e.g. 'hero-office.webp'."),
        alt: z.string().max(500).optional().describe("Descriptive alt text for accessibility and SEO."),
        optimizeWebp: z.boolean().default(true).describe("Convert JPEG/PNG rasters to optimized WebP (default true)."),
      },
      outputSchema: {
        media: MEDIA_ITEM_OUTPUT,
        sourceUrl: z.string(),
      },
    },
    async ({ url, filename, alt, optimizeWebp }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "write")) return permissionDenied("write")

      let fetched
      try {
        fetched = await fetchRemoteMediaSafely(url, {
          filename,
          optimizeWebp,
          maxBytes: MCP_MEDIA_MAX_BYTES,
          allowDocuments: true,
        })
      } catch (err: unknown) {
        const code = err instanceof MediaImportError ? err.code : "IMPORT_FAILED"
        const msg = err instanceof Error ? err.message : "Gagal mengimpor media dari URL."
        return {
          isError: true as const,
          structuredContent: { ok: false, code, message: msg },
          content: [{ type: "text" as const, text: `❌ [${code}] ${msg}` }],
        }
      }

      const { checkStorageUpload } = await import("@/lib/plan-enforcement")
      const storageCheck = await checkStorageUpload(auth.tenantId, fetched.buffer.length)
      if (!storageCheck.allowed) {
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "STORAGE_LIMIT", message: storageCheck.message || "Batas storage tercapai." },
          content: [{ type: "text" as const, text: `❌ ${storageCheck.message || "Batas storage workspace tercapai."}` }],
        }
      }

      const tenant = await db.tenant.findUnique({ where: { id: auth.tenantId }, select: { id: true, slug: true } })
      let upload: UploadResult
      try {
        upload = await uploadTenantMedia(
          tenant ?? { id: auth.tenantId, slug: auth.tenantSlug },
          fetched.buffer,
          fetched.filename,
          fetched.mimeType,
        )
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal mengunggah file ke storage."
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "UPLOAD_FAILED", message: msg },
          content: [{ type: "text" as const, text: `❌ Gagal mengunggah media hasil impor: ${msg}` }],
        }
      }

      const tenantDb = await getTenantDb(auth.tenantSlug)
      let media
      try {
        media = await tenantDb.media.create({
          data: {
            tenantId: auth.tenantId,
            name: fetched.filename.replace(/\.[^/.]+$/, ""),
            originalName: fetched.filename,
            mimeType: fetched.mimeType,
            size: fetched.buffer.length,
            alt: alt?.trim() || null,
            ...upload,
            width: upload.width ?? fetched.width,
            height: upload.height ?? fetched.height,
          },
        })
      } catch (err: unknown) {
        await deleteFromStorage(upload.storageKey, auth.tenantId).catch(() => {})
        const msg = err instanceof Error ? err.message : "Gagal menyimpan metadata media."
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "DB_ERROR", message: msg },
          content: [{ type: "text" as const, text: `❌ Gagal mencatat media di database: ${msg}` }],
        }
      }

      triggerWebhooks(auth.tenantId, WebhookEvents.MEDIA_UPLOADED, {
        media: { id: media.id, name: media.name, mimeType: media.mimeType, size: media.size, url: media.url },
      }).catch(() => {})

      logAudit({
        tenantId: auth.tenantId,
        action: AuditAction.MEDIA_UPLOADED,
        entity: "Media",
        entityId: media.id,
        data: { name: media.name, mimeType: media.mimeType, size: media.size, source: "mcp_url_import", sourceUrl: fetched.sourceUrl },
      })

      const structured = { media: serializeMedia(media), sourceUrl: fetched.sourceUrl }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  server.registerTool(
    "delete_media",
    {
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      title: "Delete Media File",
      description: "Permanently delete a media asset by ID from both the workspace's storage bucket and Media Library database.",
      inputSchema: {
        id: z.string().min(1).describe("Media record ID to delete."),
      },
      outputSchema: {
        deleted: z.boolean(),
        id: z.string(),
        originalName: z.string(),
      },
    },
    async ({ id }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "delete")) return permissionDenied("delete")

      const tenantDb = await getTenantDb(auth.tenantSlug)
      const existing = await tenantDb.media.findFirst({
        where: { id, tenantId: auth.tenantId },
      })
      if (!existing) {
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "NOT_FOUND", message: `Media '${id}' tidak ditemukan.` },
          content: [{ type: "text" as const, text: `❌ Media '${id}' tidak ditemukan di workspace ini.` }],
        }
      }

      if (existing.storageKey) {
        await deleteFromStorage(existing.storageKey, auth.tenantId).catch(() => {})
      }
      await tenantDb.media.delete({ where: { id: existing.id } })

      logAudit({
        tenantId: auth.tenantId,
        action: AuditAction.MEDIA_DELETED,
        entity: "Media",
        entityId: existing.id,
        data: { originalName: existing.originalName, source: "mcp" },
      })

      const structured = { deleted: true, id: existing.id, originalName: existing.originalName }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )
}
