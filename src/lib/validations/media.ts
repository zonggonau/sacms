import { z } from "zod/v4"

const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/avif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "application/zip",
  "application/x-zip-compressed",
  "application/octet-stream"
] as const

export const MIME_WHITELIST = new Set<string>(ALLOWED_MIME_TYPES)

export const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB

export const mediaUploadSchema = z.object({
  folderId: z.string().optional(),
  alt: z.string().max(500).optional(),
  caption: z.string().max(1000).optional(),
})

export const mediaUpdateSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  alt: z.string().max(500).optional(),
  caption: z.string().max(1000).optional(),
  folderId: z.string().nullable().optional(),
})

/**
 * Basic buffer signature (magic bytes) validation.
 * For more complex types, consider using the 'file-type' package.
 */
export function validateMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 4) return false

  const header = buffer.subarray(0, 32)
  const hex = header.toString("hex").toUpperCase()

  switch (mimeType) {
    case "image/jpeg":
      return hex.startsWith("FFD8FF")
    case "image/png":
      return hex.startsWith("89504E47")
    case "image/gif":
      return hex.startsWith("47494638")
    case "image/webp":
      // WebP: RIFF (bytes 0-3 = 52494646) + 4-byte size + WEBP (bytes 8-11 = 57454250)
      return buffer.length >= 12 && hex.startsWith("52494646") && hex.substring(16, 24) === "57454250"
    case "image/avif": {
      // AVIF: ISO BMFF box with `ftyp` at bytes 4-7 and brand `avif`, `avis`, or `mif1`
      if (buffer.length < 16 || hex.substring(8, 16) !== "66747970") return false
      const brandAscii = buffer.subarray(8, 24).toString("ascii")
      return brandAscii.includes("avif") || brandAscii.includes("avis") || brandAscii.includes("mif1")
    }
    case "video/mp4":
    case "video/quicktime": {
      // MP4/MOV: ISO BMFF box marker at bytes 4-7 (ftyp, moov, mdat, wide, free, skip)
      if (buffer.length < 8) return false
      const boxType = hex.substring(8, 16)
      return (
        boxType === "66747970" || // ftyp
        boxType === "6D6F6F76" || // moov
        boxType === "6D646174" || // mdat
        boxType === "77696465" || // wide
        boxType === "66726565" || // free
        boxType === "736B6970"    // skip
      )
    }
    case "video/webm":
      // WebM: EBML header 1A 45 DF A3
      return hex.startsWith("1A45DFA3")
    case "application/pdf":
      return hex.startsWith("25504446")
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/zip":
    case "application/x-zip-compressed":
      return hex.startsWith("504B")
    case "application/msword":
      return hex.startsWith("D0CF11E0") || hex.startsWith("504B")
    case "image/svg+xml":
      return looksLikeSvg(buffer)
    default:
      // No signature on file for this type (includes application/octet-stream)
      // — reject rather than blindly trust the client-supplied label. Every
      // other whitelisted type above has an explicit signature check; a
      // mimeType that reaches here either isn't really whitelisted or is
      // octet-stream, which sniffMimeTypeFromBuffer below exists to resolve
      // into a real type before validation, not to be accepted as-is.
      return false
  }
}

/**
 * Strict full-buffer SVG validation: scans the entire document (not just the
 * first 4 KB) and rejects script tags (including XML-namespaced scripts),
 * inline event handlers (including slash-delimited `<svg/onload=...>`),
 * XML character-entity obfuscation, javascript:/vbscript:/non-raster data:
 * URIs, external `<use>` references, foreignObject/iframe/embed/object,
 * SMIL animation tags, and DTD entities.
 */
function looksLikeSvg(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false
  const head = buffer.subarray(0, 1024).toString("utf8").replace(/^\uFEFF/, "").trimStart().toLowerCase()
  // Require the document to actually start with an SVG/XML prolog (reject HTML polyglots)
  if (!(head.startsWith("<svg") || head.startsWith("<?xml"))) return false
  const fullText = buffer.toString("utf8").toLowerCase()
  if (!fullText.includes("<svg")) return false
  // Strip ASCII control/whitespace chars via linear regex (avoids Array.from OOM on large SVGs)
  // eslint-disable-next-line no-control-regex
  const schemeNormalized = fullText.replace(/[\x00-\x20]+/g, "")
  if (fullText.includes("<![cdata[")) return false
  // Reject <?xml-stylesheet ...?> and any processing instruction other than <?xml ...?>
  if (/<\?(?!xml(?:\s|\?>))/i.test(fullText)) return false
  // Reject <script> and XML-namespaced <foo:script>
  if (/<(?:[a-z0-9_-]+:)?script[\s>/]/.test(fullText)) return false
  // Reject any inline event handler (`onload=`, `<svg/onload=`, `"onload=`, etc.)
  if (/[\s/"'>]on[a-z0-9_-]+\s*=/.test(fullText)) return false
  // Reject XML character entities and named colon/paren entities used for URI obfuscation
  if (/&#x?[0-9a-f]+;/.test(fullText) || /&(?:colon|newline|tab|lpar);/.test(fullText)) return false
  if (/(?:javascript|vbscript):/.test(schemeNormalized)) return false
  // Reject CSS exfiltration / external CSS url() fetches / legacy scriptable CSS constructs
  if (/@import|expression\s*\(|behavior\s*:|-moz-binding\s*:/.test(fullText)) return false
  if (/url\(\s*["']?(?!#)/i.test(schemeNormalized)) return false
  // Reject data: URIs unless explicitly a safe base64 raster image
  const dataUris = schemeNormalized.match(/data:[^"'\s)>]*/g)
  if (dataUris && dataUris.some((uri) => !/^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(uri))) {
    return false
  }
  if (
    /<(?:[a-z0-9_-]+:)?(?:foreignobject|iframe|embed|object|applet|animate|animatetransform|animatemotion|set|handler|base|meta|link|feimage|tref)[\s>/]/.test(
      fullText,
    )
  ) {
    return false
  }
  // Reject any external/non-fragment href or xlink:href anywhere in the SVG (cannot be bypassed by quoted `>` inside an earlier attribute)
  if (/(?:^|[\s/"'>])(?:[a-z0-9_-]+:)?href\s*=\s*["']?\s*(?!#)/i.test(fullText)) {
    return false
  }
  if (/<!(?:entity|doctype)/.test(fullText)) return false
  return true
}

/**
 * Best-effort content sniffing for when the client-supplied mimeType is
 * missing/generic (application/octet-stream) — used to resolve a real type
 * from the bytes themselves instead of trusting a label an attacker fully
 * controls. Returns null if nothing recognizable matched (caller should
 * reject the upload rather than falling back to octet-stream unchecked).
 */
export function sniffMimeTypeFromBuffer(buffer: Buffer): string | null {
  const candidates = ALLOWED_MIME_TYPES.filter((t) => t !== "application/octet-stream")
  for (const candidate of candidates) {
    if (validateMagicBytes(buffer, candidate)) return candidate
  }
  return null
}

/**
 * Validate file MIME type against whitelist
 */
export function isAllowedMimeType(mimeType: string): boolean {
  return MIME_WHITELIST.has(mimeType)
}

/**
 * Validate file size
 */
export function isAllowedFileSize(size: number): boolean {
  return size > 0 && size <= MAX_FILE_SIZE
}
