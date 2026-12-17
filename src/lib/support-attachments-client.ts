const IMAGE_EXT_RE = /\.(jpg|jpeg|png|gif|webp|avif)$/i

export function isSupportImageAttachment(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, "http://localhost")
    const keyParam = parsed.searchParams.get("key")
    const candidate = keyParam || parsed.pathname
    return IMAGE_EXT_RE.test(candidate)
  } catch {
    return IMAGE_EXT_RE.test(rawUrl.split("?")[0] || "")
  }
}

export function extractSupportAttachmentLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, "http://localhost")
    const keyParam = parsed.searchParams.get("key")
    const target = keyParam || parsed.pathname
    return decodeURIComponent(target.split("/").pop() || "Lampiran")
  } catch {
    return rawUrl.split("/").pop() || "Lampiran"
  }
}
