import { z } from "zod/v4"
import crypto from "crypto"

export { isSupportImageAttachment, extractSupportAttachmentLabel } from "./support-attachments-client"

function stripControlChars(input: string): string {
  let out = ""
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    if (code > 0x1f && code !== 0x7f) out += input[i]
  }
  return out
}

export function uploaderTagForUser(userId: string): string {
  return `u${crypto.createHash("sha256").update(userId).digest("hex").slice(0, 10)}`
}

/**
 * Strict allow-list for support chat attachment URLs:
 * - Internal authenticated support attachment proxy: `/api/support/attachments?key=upload/global/...`
 * - Legacy local/shared paths: `/upload/global/...`
 * - Configured S3/R2 public URL prefix (if `S3_PUBLIC_URL` or `R2_PUBLIC_URL` is set)
 * Strictly blocks `javascript:`, `data:`, `vbscript:`, path traversal (`..`), and arbitrary external hosts.
 */
export function isAllowedSupportAttachmentUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false
  const cleaned = stripControlChars(raw).trim()
  if (!cleaned || cleaned.length > 500) return false
  if (cleaned.includes("..")) return false

  if (cleaned.startsWith("/api/support/attachments?")) {
    try {
      const parsed = new URL(cleaned, "http://localhost")
      const key = parsed.searchParams.get("key") || ""
      return key.startsWith("upload/global/") && !key.includes("..") && !key.includes("\\")
    } catch {
      return false
    }
  }

  if (cleaned.startsWith("/upload/global/")) {
    return !cleaned.includes("\\")
  }

  const allowedPublicBases = [
    process.env.S3_PUBLIC_URL,
    process.env.R2_PUBLIC_URL,
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().replace(/\/+$/, ""))

  for (const base of allowedPublicBases) {
    if (cleaned.startsWith(`${base}/upload/global/`)) {
      return true
    }
  }

  return false
}

export const supportAttachmentsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(500)
      .refine(isAllowedSupportAttachmentUrl, {
        message: "URL lampiran tidak valid atau tidak berasal dari penyimpanan support resmi.",
      }),
  )
  .max(5, "Maksimal 5 lampiran per pesan.")
  .optional()
