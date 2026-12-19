import sharp from "sharp"
import { getUploadPolicy } from "@/lib/upload-policy"
import { assertPublicUrl, safeFetch, SsrfError } from "@/lib/safe-url"
import {
  isAllowedMimeType,
  sniffMimeTypeFromBuffer,
  validateMagicBytes,
} from "@/lib/validations"

export type MediaImportErrorCode =
  | "SSRF_BLOCKED"
  | "FETCH_FAILED"
  | "INVALID_SIZE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "IMAGE_PROCESS_ERROR"

export class MediaImportError extends Error {
  readonly code: MediaImportErrorCode
  constructor(code: MediaImportErrorCode, message: string) {
    super(message)
    this.name = "MediaImportError"
    this.code = code
  }
}

export interface RemoteMediaOptions {
  /** Desired filename (extension normalized to match final MIME). */
  filename?: string
  /** Convert JPEG/PNG/AVIF rasters to optimized WebP (default true). */
  optimizeWebp?: boolean
  /** Maximum final buffer size in bytes (default 5 MB). */
  maxBytes?: number
  /** Allow non-image allowed documents like PDF (default false). */
  allowDocuments?: boolean
  /** Max raster width in pixels when optimizing (default 1920). */
  maxWidth?: number
  /** Injectable fetch for unit testing. */
  fetchImpl?: typeof fetch
  /** Injectable URL guard for unit testing. */
  assertUrlImpl?: typeof assertPublicUrl
}

export interface RemoteMediaResult {
  buffer: Buffer
  filename: string
  mimeType: string
  width: number | null
  height: number | null
  sourceUrl: string
}

const MAX_REDIRECTS = 3
const FETCH_TIMEOUT_MS = 12_000
const RAW_DOWNLOAD_LIMIT = 10 * 1024 * 1024 // 10 MB cap before WebP compression
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024

const RASTER_OPTIMIZABLE = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"])
const IMAGE_ONLY_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"])
const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/avif": ".avif",
  "application/pdf": ".pdf",
}

function sanitizeBasename(rawName: string | undefined, fallbackUrl: URL): string {
  const fromUrl = fallbackUrl.pathname.split("/").filter(Boolean).pop() ?? "imported-media"
  const candidate = (rawName?.trim() || fromUrl)
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
  if (!candidate || candidate === "." || candidate === "..") return "imported-media"
  return candidate
}

async function readResponseWithLimit(response: Response, limitBytes: number): Promise<Buffer> {
  const contentLength = Number(response.headers.get("content-length") ?? "0")
  if (Number.isFinite(contentLength) && contentLength > limitBytes) {
    throw new MediaImportError(
      "INVALID_SIZE",
      `Ukuran file remote (${Math.round(contentLength / 1024)} KB) melebihi batas unduhan ${Math.round(limitBytes / 1024 / 1024)} MB.`,
    )
  }
  if (!response.body) {
    const ab = await response.arrayBuffer()
    if (ab.byteLength > limitBytes) {
      throw new MediaImportError("INVALID_SIZE", "Ukuran file remote melebihi batas maksimum.")
    }
    return Buffer.from(ab)
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > limitBytes) {
          await reader.cancel().catch(() => {})
          throw new MediaImportError(
            "INVALID_SIZE",
            `Ukuran file remote melebihi batas unduhan ${Math.round(limitBytes / 1024 / 1024)} MB.`,
          )
        }
        chunks.push(value)
      }
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)))
}

/**
 * Fetches a public HTTPS media asset with per-hop SSRF validation, magic-byte
 * verification, SVG/HTML rejection, and optional Sharp WebP optimization.
 */
export async function fetchRemoteMediaSafely(
  rawUrl: string,
  options: RemoteMediaOptions = {},
): Promise<RemoteMediaResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const optimizeWebp = options.optimizeWebp ?? true
  const allowDocuments = options.allowDocuments ?? false
  const maxWidth = options.maxWidth ?? 1920
  const customFetch = options.fetchImpl
  const guardUrl = options.assertUrlImpl ?? assertPublicUrl

  let currentUrl = rawUrl.trim()
  let parsedUrl: URL
  let response: Response | null = null

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    try {
      parsedUrl = await guardUrl(currentUrl, { allowHttp: false })
    } catch (err) {
      const message = err instanceof SsrfError ? err.message : "URL ditolak oleh SSRF guard."
      throw new MediaImportError("SSRF_BLOCKED", message)
    }

    const requestInit: RequestInit = {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": "SaCMS-MediaImporter/1.0",
        Accept: allowDocuments
          ? "image/webp,image/avif,image/jpeg,image/png,image/gif,application/pdf;q=0.8"
          : "image/webp,image/avif,image/jpeg,image/png,image/gif;q=0.9",
      },
    }

    try {
      // Use DNS-pinned safeFetch in production unless a test injected fetchImpl/assertUrlImpl
      if (customFetch || options.assertUrlImpl) {
        response = await (customFetch ?? fetch)(parsedUrl.toString(), requestInit)
      } else {
        response = await safeFetch(parsedUrl.toString(), { ...requestInit, allowHttp: false })
      }
    } catch (err) {
      if (err instanceof SsrfError) {
        throw new MediaImportError("SSRF_BLOCKED", err.message)
      }
      const msg = err instanceof Error ? err.message : "Gagal menghubungi server remote."
      throw new MediaImportError("FETCH_FAILED", `Gagal mengunduh media dari URL: ${msg}`)
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location")
      await response.body?.cancel().catch(() => {})
      if (!location) {
        throw new MediaImportError("FETCH_FAILED", `Redirect HTTP ${response.status} tanpa header Location.`)
      }
      if (hop === MAX_REDIRECTS) {
        throw new MediaImportError("FETCH_FAILED", `Terlalu banyak redirect (maks ${MAX_REDIRECTS} hop).`)
      }
      try {
        currentUrl = new URL(location, parsedUrl).toString()
      } catch {
        throw new MediaImportError("FETCH_FAILED", `Header Location redirect tidak valid pada HTTP ${response.status}.`)
      }
      continue
    }

    break
  }

  if (!response || !response.ok) {
    await response?.body?.cancel().catch(() => {})
    throw new MediaImportError(
      "FETCH_FAILED",
      `Server remote mengembalikan HTTP ${response?.status ?? 0}.`,
    )
  }

  const downloadCap = Math.min(RAW_DOWNLOAD_LIMIT, Math.max(maxBytes * 2, 6 * 1024 * 1024))
  const rawBuffer = await readResponseWithLimit(response, downloadCap)
  if (!rawBuffer.length) {
    throw new MediaImportError("INVALID_SIZE", "File remote kosong (0 byte).")
  }

  // Block SVG & HTML payloads explicitly even before MIME checks.
  const headText = rawBuffer.subarray(0, 512).toString("utf8").trimStart().toLowerCase()
  if (
    headText.startsWith("<svg") ||
    headText.startsWith("<?xml") ||
    headText.startsWith("<!doctype html") ||
    headText.startsWith("<html")
  ) {
    throw new MediaImportError(
      "UNSUPPORTED_MEDIA_TYPE",
      "SVG, XML, dan HTML tidak diizinkan untuk impor media otomatis.",
    )
  }

  const sniffed = sniffMimeTypeFromBuffer(rawBuffer)
  if (!sniffed || !isAllowedMimeType(sniffed) || !validateMagicBytes(rawBuffer, sniffed)) {
    throw new MediaImportError(
      "UNSUPPORTED_MEDIA_TYPE",
      `Format file remote tidak didukung atau magic bytes tidak valid (${sniffed ?? "unknown"}).`,
    )
  }

  const policy = await getUploadPolicy()
  if (!policy.allowsMimeType(sniffed)) {
    throw new MediaImportError(
      "UNSUPPORTED_MEDIA_TYPE",
      `Format ${sniffed} tidak diizinkan di platform ini. Yang diizinkan: ${policy.extensions.join(", ")}.`,
    )
  }

  if (!allowDocuments && !IMAGE_ONLY_TYPES.has(sniffed)) {
    throw new MediaImportError(
      "UNSUPPORTED_MEDIA_TYPE",
      `Hanya gambar raster (JPEG, PNG, WebP, AVIF, GIF) yang diizinkan, diterima: ${sniffed}.`,
    )
  }

  let finalBuffer = rawBuffer
  let finalMime = sniffed
  let width: number | null = null
  let height: number | null = null

  if (RASTER_OPTIMIZABLE.has(sniffed)) {
    try {
      const meta = await sharp(rawBuffer, { limitInputPixels: 25_000_000 }).metadata()
      if (!meta.width || !meta.height) {
        throw new MediaImportError("IMAGE_PROCESS_ERROR", "Dimensi gambar tidak valid.")
      }
      width = meta.width
      height = meta.height

      const shouldOptimize =
        optimizeWebp || meta.width > maxWidth || rawBuffer.length > maxBytes || sniffed === "image/avif"
      if (shouldOptimize) {
        const firstPass = await sharp(rawBuffer, { limitInputPixels: 25_000_000 })
          .rotate()
          .resize({ width: maxWidth, withoutEnlargement: true })
          .webp({ quality: 84 })
          .toBuffer({ resolveWithObject: true })

        finalBuffer = firstPass.data
        finalMime = "image/webp"
        width = firstPass.info.width
        height = firstPass.info.height

        if (finalBuffer.length > maxBytes) {
          const secondPass = await sharp(rawBuffer, { limitInputPixels: 25_000_000 })
            .rotate()
            .resize({ width: Math.min(maxWidth, 1440), withoutEnlargement: true })
            .webp({ quality: 72 })
            .toBuffer({ resolveWithObject: true })
          finalBuffer = secondPass.data
          width = secondPass.info.width
          height = secondPass.info.height
        }
      }
    } catch (err) {
      if (err instanceof MediaImportError) throw err
      const msg = err instanceof Error ? err.message : "Gagal memproses gambar."
      throw new MediaImportError("IMAGE_PROCESS_ERROR", `Gagal memproses gambar dengan sharp: ${msg}`)
    }
  } else if (sniffed === "image/gif") {
    try {
      const meta = await sharp(rawBuffer, { limitInputPixels: 25_000_000 }).metadata()
      if (!meta.width || !meta.height) {
        throw new MediaImportError("IMAGE_PROCESS_ERROR", "Dimensi gambar GIF tidak valid.")
      }
      width = meta.width
      height = meta.height
    } catch (err) {
      if (err instanceof MediaImportError) throw err
      const msg = err instanceof Error ? err.message : "Gambar GIF tidak valid."
      throw new MediaImportError("IMAGE_PROCESS_ERROR", `Gagal memvalidasi gambar GIF: ${msg}`)
    }
  }

  if (finalBuffer.length > maxBytes) {
    throw new MediaImportError(
      "INVALID_SIZE",
      `Ukuran file akhir (${Math.round(finalBuffer.length / 1024)} KB) masih melebihi batas ${Math.round(maxBytes / 1024)} KB.`,
    )
  }

  const ext = MIME_TO_EXT[finalMime] ?? ".bin"
  const baseName = sanitizeBasename(options.filename, parsedUrl!)

  return {
    buffer: finalBuffer,
    filename: `${baseName}${ext}`,
    mimeType: finalMime,
    width,
    height,
    sourceUrl: parsedUrl!.toString(),
  }
}
