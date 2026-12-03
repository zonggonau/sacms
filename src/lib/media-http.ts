import { NextRequest, NextResponse } from "next/server"
import path from "path"

export const MEDIA_CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".zip": "application/zip",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
}

const SANDBOXED_EXTENSIONS = new Set([".svg", ".html", ".htm", ".xhtml", ".xml"])
const ATTACHMENT_EXTENSIONS = new Set([".svg", ".html", ".htm", ".xhtml", ".xml", ".zip", ".doc", ".docx"])

export function resolveMediaContentType(keyOrPath: string, storedContentType?: string): string {
  const ext = path.extname(keyOrPath).toLowerCase()
  return storedContentType || MEDIA_CONTENT_TYPES[ext] || "application/octet-stream"
}

export function buildHardenedMediaHeaders(
  keyOrPath: string,
  contentType: string,
  cacheControl: string,
): Record<string, string> {
  const ext = path.extname(keyOrPath).toLowerCase()
  const ctLower = contentType.toLowerCase()
  const isSandboxed =
    SANDBOXED_EXTENSIONS.has(ext) ||
    ctLower.includes("svg") ||
    ctLower.includes("html") ||
    ctLower.includes("xml")
  const forceAttachment =
    ATTACHMENT_EXTENSIONS.has(ext) ||
    ctLower.includes("svg") ||
    ctLower.includes("html") ||
    ctLower.includes("zip") ||
    ctLower.includes("msword") ||
    ctLower.includes("wordprocessingml")

  const safeFilename = path.basename(keyOrPath).replace(/[^a-zA-Z0-9._-]/g, "_") || "file"

  return {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Cache-Control": cacheControl,
    ...(isSandboxed ? { "Content-Security-Policy": "default-src 'none'; sandbox" } : {}),
    ...(forceAttachment ? { "Content-Disposition": `attachment; filename="${safeFilename}"` } : {}),
  }
}

/**
 * Builds a hardened media response with optional HTTP Range (206 Partial Content)
 * support so <video> / <audio> seeking works cleanly across all media endpoints.
 */
export function buildMediaResponse(
  request: NextRequest,
  buffer: Buffer,
  keyOrPath: string,
  storedContentType: string | undefined,
  cacheControl: string,
): NextResponse {
  const contentType = resolveMediaContentType(keyOrPath, storedContentType)
  const baseHeaders = buildHardenedMediaHeaders(keyOrPath, contentType, cacheControl)
  const total = buffer.byteLength
  const rangeHeader = request.headers.get("range")

  if (rangeHeader && rangeHeader.startsWith("bytes=") && total > 0) {
    const spec = rangeHeader.slice("bytes=".length).split(",")[0]?.trim() || ""
    const [rawStart, rawEnd] = spec.split("-")
    let start: number
    let end: number

    if (rawStart === "" && rawEnd !== "") {
      const suffix = parseInt(rawEnd, 10)
      if (!Number.isFinite(suffix) || suffix <= 0) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${total}` },
        })
      }
      start = Math.max(0, total - suffix)
      end = total - 1
    } else {
      start = parseInt(rawStart, 10)
      end = rawEnd ? parseInt(rawEnd, 10) : total - 1
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${total}` },
        })
      }
      end = Math.min(end, total - 1)
    }

    const slice = buffer.subarray(start, end + 1)
    return new NextResponse(new Uint8Array(slice), {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Content-Length": String(slice.byteLength),
      },
    })
  }

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      ...baseHeaders,
      "Content-Length": String(total),
    },
  })
}
