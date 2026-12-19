import { getPlatformSettings } from "@/lib/settings"

/** Every extension the media validator can verify by file signature. */
const EXTENSION_MIME_TYPES: Record<string, readonly string[]> = {
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".png": ["image/png"],
  ".gif": ["image/gif"],
  ".webp": ["image/webp"],
  ".svg": ["image/svg+xml"],
  ".avif": ["image/avif"],
  ".mp4": ["video/mp4"],
  ".webm": ["video/webm"],
  ".mov": ["video/quicktime"],
  ".pdf": ["application/pdf"],
  ".doc": ["application/msword"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ".zip": ["application/zip", "application/x-zip-compressed"],
}

export const SUPPORTED_UPLOAD_EXTENSIONS = Object.keys(EXTENSION_MIME_TYPES)

/**
 * Largest size an admin can allow per file. proxyClientMaxBodySize in
 * next.config.ts cuts off request bodies, so raise both together.
 */
export const MAX_CONFIGURABLE_FILE_SIZE_MB = 25
/** Total size of one multi-file upload; must stay below proxyClientMaxBodySize. */
export const MAX_UPLOAD_BATCH_BYTES = 30 * 1024 * 1024

const DEFAULT_FILE_SIZE_MB = 10

/** "JPG, .png" -> [".jpg", ".png"] */
export function parseExtensionList(raw: string): string[] {
  const list = raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .map((item) => (item.startsWith(".") ? item : `.${item}`))
  return [...new Set(list)]
}

/** Names the first problem with an admin-entered list, or null when it is fine. */
export function findExtensionListProblem(raw: string): string | null {
  const list = parseExtensionList(raw)
  if (list.length === 0) return "Isi minimal satu ekstensi file."
  const unsupported = list.filter((ext) => !(ext in EXTENSION_MIME_TYPES))
  return unsupported.length > 0
    ? `Ekstensi tidak didukung: ${unsupported.join(", ")}. Pilihan: ${SUPPORTED_UPLOAD_EXTENSIONS.join(", ")}`
    : null
}

export interface UploadPolicy {
  maxFileSizeMb: number
  maxBytes: number
  extensions: string[]
  /** Checks the verified MIME type, so renaming a file does not get around it. */
  allowsMimeType: (mimeType: string) => boolean
}

/** Upload limits from Pengaturan Platform > Storage & Infra. */
export async function getUploadPolicy(): Promise<UploadPolicy> {
  const settings = await getPlatformSettings()
  const size = Number(settings.mediaMaxFileSizeMb)
  const maxFileSizeMb =
    Number.isInteger(size) && size >= 1 ? Math.min(size, MAX_CONFIGURABLE_FILE_SIZE_MB) : DEFAULT_FILE_SIZE_MB
  const stored = parseExtensionList(settings.mediaAllowedExtensions ?? "").filter((ext) => ext in EXTENSION_MIME_TYPES)
  const extensions = stored.length > 0 ? stored : SUPPORTED_UPLOAD_EXTENSIONS
  const mimeTypes = new Set(extensions.flatMap((ext) => EXTENSION_MIME_TYPES[ext]))
  return {
    maxFileSizeMb,
    maxBytes: maxFileSizeMb * 1024 * 1024,
    extensions,
    allowsMimeType: (mimeType) => mimeTypes.has(mimeType),
  }
}
