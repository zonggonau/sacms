import { sanitizeRichText, plainText } from "./sanitize"
import { jsonLdString } from "./links"
import { themeCss } from "./theme/settings"
import { brandCss } from "./theme/brand"

// Unstyled render helpers for CMS values. Styling is the template's job:
// pass className. These are the only places a template needs
// dangerouslySetInnerHTML for CMS data.

/** richText (HTML from the SaCMS editor), sanitized before it reaches the page. */
export function RichText({ html, className }: { html: unknown; className?: string }) {
  const clean = typeof html === "string" && html ? sanitizeRichText(html) : ""
  if (!clean) return null
  return <div className={className ?? "cms-rich-text"} dangerouslySetInnerHTML={{ __html: clean }} />
}

/** <script type="application/ld+json">, with "<" escaped so CMS text cannot close it. */
export function JsonLd({ data }: { data: unknown }) {
  if (!data) return null
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(data) }} />
}

/**
 * Brand colors and theme from site-settings as one <style> tag (`brandCss`,
 * then `themeCss`, so an explicit theme palette wins). Both validate every
 * value, so this is the one place a template needs raw style injection and it
 * does not have to write dangerouslySetInnerHTML itself. Load `themeCss(...).fonts`
 * separately if you want custom Google Fonts.
 */
export function ThemeStyle({ settings }: { settings: Record<string, unknown> | null | undefined }) {
  const data = settings ?? {}
  const css = brandCss(data) + themeCss(data).css
  if (!css) return null
  return <style dangerouslySetInnerHTML={{ __html: css }} />
}

/** True when a field has visible text (an HTML value like "<p></p>" does not). */
export function hasText(value: unknown): boolean {
  return plainText(value) !== ""
}
