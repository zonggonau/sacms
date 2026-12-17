import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { isObjectStorageConfigured, uploadToSharedStorage, uploadToLocal, deleteFromStorage } from "@/lib/r2"
import { validateMagicBytes } from "@/lib/validations/media"
import { isCrossOriginSubdomainCsrf } from "@/lib/api/route-helpers"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { logAudit, AuditAction } from "@/lib/audit-log"

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" }

function extractAvatarStorageKey(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null
  if (imageUrl.startsWith("/upload/avatars/")) return imageUrl.slice(1)
  if (imageUrl.startsWith("/api/media/serve?")) {
    const key = new URLSearchParams(imageUrl.split("?")[1] || "").get("key")
    return key && key.startsWith("upload/avatars/") ? key : null
  }
  const idx = imageUrl.indexOf("upload/avatars/")
  if (idx !== -1) return imageUrl.slice(idx).split("?")[0]
  return null
}

const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5MB
// Raster formats only — never allow SVG avatars (stored XSS vector).
const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]

export async function POST(request: NextRequest) {
  try {
    if (isCrossOriginSubdomainCsrf(request)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE_HEADERS })
    }

    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS })
    }

    const rl = await rateLimit(`avatar:${session.user.id}`, RATE_LIMITS.api)
    if (rl && !rl.success) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429, headers: NO_STORE_HEADERS })
    }

    const existingUser = await db.user.findUnique({
      where: { id: session.user.id },
      select: { image: true },
    })

    const formData = await request.formData()
    const file = formData.get("file") as File | null

    if (!file) {
      return NextResponse.json({ error: "No image file provided" }, { status: 400 })
    }

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: "Invalid file type. Please upload a JPG, PNG, WEBP, or GIF image." },
        { status: 400 }
      )
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "Image file is too large. Maximum allowed size is 5MB." },
        { status: 400 }
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    if (!validateMagicBytes(buffer, file.type)) {
      return NextResponse.json(
        { error: "File content does not match the declared image format." },
        { status: 400 }
      )
    }
    const filename = `avatar_${session.user.id}_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.-]/g, "_")}`

    let uploadResult
    if (isObjectStorageConfigured()) {
      uploadResult = await uploadToSharedStorage("avatars", buffer, filename, file.type)
    } else {
      uploadResult = await uploadToLocal("avatars", buffer, filename, file.type)
    }

    const updatedUser = await db.user.update({
      where: { id: session.user.id },
      data: { image: uploadResult.url },
      select: { id: true, name: true, email: true, image: true, role: true }
    })

    const previousKey = extractAvatarStorageKey(existingUser?.image)
    if (previousKey && previousKey !== uploadResult.storageKey) {
      deleteFromStorage(previousKey).catch(() => {})
    }

    logAudit({
      userId: session.user.id,
      action: AuditAction.SETTINGS_UPDATED,
      entity: "UserAvatar",
      entityId: session.user.id,
      data: { action: "uploaded" },
    })

    return NextResponse.json({
      success: true,
      url: uploadResult.url,
      user: updatedUser
    }, { headers: NO_STORE_HEADERS })
  } catch (error) {
    console.error("Error uploading avatar:", error)
    return NextResponse.json(
      { error: "Failed to upload profile picture" },
      { status: 500, headers: NO_STORE_HEADERS }
    )
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (isCrossOriginSubdomainCsrf(request)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE_HEADERS })
    }

    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS })
    }

    const rl = await rateLimit(`avatar:${session.user.id}`, RATE_LIMITS.api)
    if (rl && !rl.success) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429, headers: NO_STORE_HEADERS })
    }

    const existingUser = await db.user.findUnique({
      where: { id: session.user.id },
      select: { image: true },
    })

    const updatedUser = await db.user.update({
      where: { id: session.user.id },
      data: { image: null },
      select: { id: true, name: true, email: true, image: true, role: true }
    })

    const previousKey = extractAvatarStorageKey(existingUser?.image)
    if (previousKey) {
      deleteFromStorage(previousKey).catch(() => {})
    }

    logAudit({
      userId: session.user.id,
      action: AuditAction.SETTINGS_UPDATED,
      entity: "UserAvatar",
      entityId: session.user.id,
      data: { action: "deleted" },
    })

    return NextResponse.json({
      success: true,
      user: updatedUser
    }, { headers: NO_STORE_HEADERS })
  } catch (error) {
    console.error("Error deleting avatar:", error)
    return NextResponse.json(
      { error: "Failed to remove profile picture" },
      { status: 500, headers: NO_STORE_HEADERS }
    )
  }
}
