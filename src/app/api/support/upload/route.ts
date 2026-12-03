import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { isObjectStorageConfigured, uploadToSharedStorage, uploadToLocal } from "@/lib/r2"
import { isAllowedFileSize, validateMagicBytes, sniffMimeTypeFromBuffer, MAX_FILE_SIZE } from "@/lib/validations/media"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit } from "@/lib/audit-log"
import path from "path"

export const dynamic = "force-dynamic"

// Support attachments are narrower than the general media library's
// whitelist (no video/zip/docx here) — screenshots plus small text-based
// error logs, matching the input's own accept="image/*,.pdf,.txt,.log,.json".
const IMAGE_AND_PDF_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "application/pdf"])
const PLAIN_TEXT_EXTENSIONS = [".txt", ".log", ".json"]

/** Plain text has no magic-byte signature — reject binary control bytes and HTML/SVG markup. */
function looksLikePlainText(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 8192)
  for (const byte of sample) {
    if (byte === 0x09 || byte === 0x0a || byte === 0x0d) continue
    if (byte >= 0x20) continue
    return false
  }
  const head = sample.toString("utf8").trimStart().toLowerCase()
  if (
    head.startsWith("<!doctype html") ||
    head.startsWith("<html") ||
    head.startsWith("<svg") ||
    /<script[\s>/]/.test(head)
  ) {
    return false
  }
  return true
}

// POST /api/support/upload - Upload screenshots / error logs for support chat
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const rl = await rateLimit(`support:upload:${session.user.id}`, { limit: 20, windowSeconds: 300 })
    if (!rl.success) {
      return NextResponse.json({ error: "Terlalu banyak unggahan lampiran. Coba lagi beberapa menit lagi." }, { status: 429 })
    }

    const formData = await request.formData()
    const file = formData.get("file") as File | null

    if (!file || typeof file.arrayBuffer !== "function") {
      return NextResponse.json({ error: "File tidak ditemukan" }, { status: 400 })
    }

    if (!isAllowedFileSize(file.size)) {
      return NextResponse.json({ error: `Ukuran file maksimal ${MAX_FILE_SIZE / 1024 / 1024}MB` }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const rawName = path.basename(file.name || `support-attachment-${Date.now()}`)
    const filename = rawName.replace(/[^a-zA-Z0-9._-]/g, "_") || `support-attachment-${Date.now()}.txt`
    const lowerName = filename.toLowerCase()
    let mimeType = file.type || "application/octet-stream"

    if (IMAGE_AND_PDF_TYPES.has(mimeType)) {
      if (!validateMagicBytes(buffer, mimeType)) {
        return NextResponse.json({ error: `Signature file tidak valid untuk tipe: ${mimeType}` }, { status: 400 })
      }
    } else if (
      mimeType === "text/plain" ||
      mimeType === "application/json" ||
      mimeType === "application/octet-stream" ||
      PLAIN_TEXT_EXTENSIONS.some((ext) => lowerName.endsWith(ext))
    ) {
      const sniffed = sniffMimeTypeFromBuffer(buffer)
      if (sniffed && IMAGE_AND_PDF_TYPES.has(sniffed)) {
        mimeType = sniffed
      } else if (looksLikePlainText(buffer)) {
        mimeType = mimeType === "application/json" || lowerName.endsWith(".json") ? "application/json" : "text/plain"
      } else {
        return NextResponse.json({ error: "Tidak bisa memverifikasi konten file — format tidak dikenali atau dilarang." }, { status: 400 })
      }
    } else {
      return NextResponse.json({ error: `Tipe file tidak diizinkan: ${mimeType}` }, { status: 400 })
    }

    const tenantSlug = "global"

    let fileUrl = ""
    if (isObjectStorageConfigured()) {
      const uploadRes = await uploadToSharedStorage(tenantSlug, buffer, filename, mimeType)
      fileUrl = uploadRes.url
    } else {
      const localRes = await uploadToLocal(tenantSlug, buffer, filename, mimeType)
      fileUrl = localRes.url
    }

    logAudit({
      userId: session.user.id,
      action: "support.upload",
      entity: "SupportAttachment",
      data: { filename, mimeType, size: file.size },
    })

    return NextResponse.json({
      success: true,
      url: fileUrl,
      name: filename,
      size: file.size,
      type: mimeType,
    })
  } catch (error) {
    console.error("[Support Attachment Upload Error]:", error)
    return NextResponse.json({ error: "Gagal mengunggah berkas" }, { status: 500 })
  }
}
