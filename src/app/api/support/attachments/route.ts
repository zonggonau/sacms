import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { readFromStorage } from "@/lib/r2"
import { buildMediaResponse } from "@/lib/media-http"
import { isPlatformStaff } from "@/lib/platform-roles"
import { uploaderTagForUser } from "@/lib/support-attachments"
import fs from "fs/promises"
import path from "path"

export const dynamic = "force-dynamic"

const KEY_RE = /^upload\/global\/[a-z0-9_-]+\/[a-zA-Z0-9._-]+$/

function guessContentType(key: string): string {
  const lower = key.toLowerCase()
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg"
  if (lower.endsWith(".png")) return "image/png"
  if (lower.endsWith(".gif")) return "image/gif"
  if (lower.endsWith(".webp")) return "image/webp"
  if (lower.endsWith(".avif")) return "image/avif"
  if (lower.endsWith(".pdf")) return "application/pdf"
  if (lower.endsWith(".json")) return "application/json"
  return "text/plain; charset=utf-8"
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const key = request.nextUrl.searchParams.get("key")?.trim() || ""
  if (!KEY_RE.test(key) || key.includes("..")) {
    return NextResponse.json({ error: "Invalid attachment key" }, { status: 400 })
  }

  const isSupportStaff =
    isPlatformStaff(session.user.role) || session.user.role === "employee"

  if (!isSupportStaff) {
    const filename = path.basename(key)
    const ownTag = `${uploaderTagForUser(session.user.id)}_`
    const isUploader = filename.startsWith(ownTag)

    if (!isUploader) {
      // Allow workspace admins / ticket creators whose ticket references this attachment key
      const memberships = await db.tenantMember.findMany({
        where: { userId: session.user.id, role: { in: ["owner", "admin"] } },
        select: { tenantId: true },
      })
      const adminTenantIds = memberships.map((m) => m.tenantId)
      const encodedUrl = `/api/support/attachments?key=${encodeURIComponent(key)}`
      const legacyUrl = `/${key}`

      const matchingMessage = await db.supportMessage.findFirst({
        where: {
          OR: [
            { attachments: { array_contains: [encodedUrl] } as any },
            { attachments: { array_contains: [legacyUrl] } as any },
          ],
          ticket: {
            OR: [
              { userId: session.user.id },
              ...(adminTenantIds.length > 0 ? [{ tenantId: { in: adminTenantIds } }] : []),
            ],
          },
        },
        select: { id: true },
      })

      if (!matchingMessage) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
    }
  }

  // Read from object storage first, then local public/ fallback
  let buffer: Buffer | null = null
  let contentType = guessContentType(key)

  const fromStorage = await readFromStorage(key).catch(() => null)
  if (fromStorage?.buffer) {
    buffer = fromStorage.buffer
    if (fromStorage.contentType) contentType = fromStorage.contentType
  } else {
    const baseDir = path.resolve(process.cwd(), "public")
    const candidate = path.resolve(baseDir, key)
    if (candidate.startsWith(baseDir + path.sep)) {
      try {
        buffer = await fs.readFile(candidate)
      } catch {
        buffer = null
      }
    }
  }

  if (!buffer) {
    return NextResponse.json({ error: "Attachment not found" }, { status: 404 })
  }

  return buildMediaResponse(request, buffer, key, contentType, "private, max-age=3600")
}
