/**
 * Client-safe URL scheme guard for user-entered href / src values.
 * Blocks `javascript:`, `vbscript:`, `data:` (and any control-char obfuscation)
 * while permitting relative paths (`/…`, `#…`) and `https:` / `http:` / `mailto:` / `tel:`.
 */
function stripControlChars(input: string): string {
  let out = ""
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    if (code > 0x1f && code !== 0x7f) out += input[i]
  }
  return out
}

export function isSafeHref(raw: unknown, opts: { allowMailtoTel?: boolean } = {}): boolean {
  if (typeof raw !== "string") return false
  const cleaned = stripControlChars(raw).trim()
  if (!cleaned) return false
  if (cleaned.startsWith("/") && !cleaned.startsWith("//") && !cleaned.startsWith("/\\") && !cleaned.includes("\\")) {
    return true
  }
  if (cleaned.startsWith("#")) return true
  try {
    const parsed = new URL(cleaned)
    const proto = parsed.protocol.toLowerCase()
    if (proto === "https:" || proto === "http:") return true
    if (opts.allowMailtoTel && (proto === "mailto:" || proto === "tel:")) return true
    return false
  } catch {
    return false
  }
}

export function safeHrefOrUndefined(raw: unknown, opts?: { allowMailtoTel?: boolean }): string | undefined {
  if (!isSafeHref(raw, opts)) return undefined
  return stripControlChars(String(raw)).trim()
}
