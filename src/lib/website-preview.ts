/**
 * Address of the screenshot on a Website Template card, for a plain <img>.
 * Not an <iframe>: every demo's frame-ancestors/X-Frame-Options header blocks
 * framing. The server takes the screenshot and stores it, see
 * lib/infrastructure/template-preview.ts. `version` skips the browser cache
 * right after an admin asked for a new one.
 */
export function getWebsitePreviewUrl(templateId: string, version?: number): string {
  return `/api/public/templates/${templateId}/preview${version ? `?v=${version}` : ""}`
}

/**
 * A deterministic per-template gradient tile, shown underneath a template
 * preview image as its loading/error fallback (and as the only visual
 * when a template has no demoUrl yet) — same spirit as vercel.com/templates'
 * own fallback art for a template with no screenshot.
 */
const CARD_GRADIENTS = [
  "from-violet-500/20 via-fuchsia-500/10 to-transparent",
  "from-sky-500/20 via-cyan-500/10 to-transparent",
  "from-amber-500/20 via-orange-500/10 to-transparent",
  "from-emerald-500/20 via-teal-500/10 to-transparent",
  "from-rose-500/20 via-pink-500/10 to-transparent",
  "from-indigo-500/20 via-blue-500/10 to-transparent",
]
export function gradientFor(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return CARD_GRADIENTS[hash % CARD_GRADIENTS.length]
}
