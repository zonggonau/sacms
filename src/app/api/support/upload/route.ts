import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { isObjectStorageConfigured, uploadToSharedStorage, uploadToLocal } from "@/lib/r2"
import { isAllowedFileSize, validateMagicBytes, sniffMimeTypeFromBuffer, MAX_FILE_SIZE } from "@/lib/validations/media"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit } from "@/lib/audit-log"
import { uploaderTagForUser } from "@/lib/support-attachments"
import path from "path"

export const dynamic = "force-dynamic"

const IMAGE_AND_PDF_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "application/pdf",
])
const PLAIN_TEXT_EXTENSIONS = [".txt", ".log", ".json"]

/** Scan full buffer — reject binary control bytes and embedded HTML/SVG/script markup. */
function looksLikePlainText(buffer: Buffer): boolean {
  for (let i = 0; i < buffer.length; i++) {
    const byte = buffer[i]
    if (byte === 0x09 || byte === 0x0a || byte === 0x0d) continue
    if (byte >= 0x20) continue
    return false
  }
  const text = buffer.toString("utf8").toLowerCase()
  const trimmed = text.trimStart()
  if (
    trimmed.startsWith("<!doctype html") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<svg") ||
    /<script[\s>/]/i.test(text) ||
    /<svg[\s>/]/i.test(text)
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
    const cleanName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_") || `support-attachment-${Date.now()}.txt`
    const taggedFilename = `${uploaderTagForUser(session.user.id)}_${cleanName}`
    const lowerName = cleanName.toLowerCase()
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

    let storageKey = ""
    if (isObjectStorageConfigured()) {
      const uploadRes = await uploadToSharedStorage(tenantSlug, buffer, taggedFilename, mimeType)
      storageKey = uploadRes.storageKey
    } else {
      const localRes = await uploadToLocal(tenantSlug, buffer, taggedFilename, mimeType)
      storageKey = localRes.storageKey
    }

    // Serve strictly through authenticated support attachment route (never public unauth URL)
    const fileUrl = `/api/support/attachments?key=${encodeURIComponent(storageKey)}`

    logAudit({
      userId: session.user.id,
      action: "support.upload",
      entity: "SupportAttachment",
      data: { filename: cleanName, mimeType, size: file.size },
    })

    return NextResponse.json({
      success: true,
      url: fileUrl,
      name: cleanName,
      size: file.size,
      type: mimeType,
    })
  } catch (error) {
    console.error("[Support Attachment Upload Error]:", error)
    return NextResponse.json({ error: "Gagal mengunggah berkas" }, { status: 500 })
  }
}
