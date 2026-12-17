import { HEX_COLOR } from "../links"

// Turns site-settings → theme (the SaCMS "theme-settings" Component) into CSS.
// Every field is optional. An empty field emits nothing, so the starter's own
// look (globals.css + Tailwind classes) stays in place for it: "Field kosong
// mewarisi tampilan template", as the SaCMS schema describes it.
//
// The rules are written into a <style> tag, so every value is validated
// first: colors by a strict hex check, numbers clamped to a sane range,
// selects matched against fixed lists, font names limited to letters, digits
// and spaces. Nothing from the CMS reaches CSS as free text.
//
// The rules are unlayered on purpose: unlayered CSS beats Tailwind's
// @layer utilities, so a value set in the CMS wins over a class in the code.

type Data = Record<string, unknown>

const obj = (v: unknown): Data => (v && typeof v === "object" && !Array.isArray(v) ? (v as Data) : {})

function hex(v: unknown): string | null {
  return typeof v === "string" && HEX_COLOR.test(v.trim()) ? v.trim() : null
}

function num(v: unknown, min: number, max: number): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  if (!Number.isFinite(n)) return null
  return Math.min(max, Math.max(min, n))
}

function pick<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null
}

const FONT_NAME = /^[A-Za-z0-9 ]{1,60}$/

function fontName(v: unknown): string | null {
  const name = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : ""
  return FONT_NAME.test(name) ? name : null
}

// theme-palette field → shadcn token. Same names, snake_case → kebab-case.
const PALETTE_KEYS = [
  "background", "foreground", "primary", "primary_foreground", "secondary", "secondary_foreground",
  "muted", "muted_foreground", "accent", "accent_foreground", "card", "card_foreground",
  "popover", "popover_foreground", "border", "input", "ring", "destructive", "destructive_foreground",
  "success", "success_foreground", "warning", "warning_foreground", "info", "info_foreground",
] as const

function palette(value: unknown): string {
  const p = obj(value)
  const vars: string[] = []
  for (const key of PALETTE_KEYS) {
    const color = hex(p[key])
    if (color) vars.push(`--${key.replace(/_/g, "-")}:${color}`)
  }
  return vars.join(";")
}

const SIZE = ["sm", "md", "lg"] as const
type Size = (typeof SIZE)[number]

// Heading sizes per scale, in rem (they follow base_font_size). "md" matches
// the classes the section renderers use today (h1 text-4xl, h2 md:text-3xl).
const HEADING_SCALE: Record<Size, [string, string, string]> = {
  sm: ["1.875rem", "1.25rem", "1rem"],
  md: ["2.25rem", "1.875rem", "1.125rem"],
  lg: ["3rem", "2.25rem", "1.25rem"],
}
const TEXT_SIZE: Record<Size, string> = { sm: "0.875rem", md: "1rem", lg: "1.125rem" }
const TITLE_SIZE: Record<Size, string> = { sm: "1rem", md: "1.125rem", lg: "1.25rem" }
const CONTROL_HEIGHT: Record<Size, string> = { sm: "2rem", md: "2.25rem", lg: "2.75rem" }
const SHADOW = { none: "none", sm: "0 1px 2px 0 rgb(0 0 0 / 0.05)", md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)" }
const RATIO = { auto: "auto", square: "1 / 1", landscape: "4 / 3", wide: "16 / 9" }

const HEADINGS = "h1,h2,h3,h4,h5,h6"
// Bordered UI that border_style restyles (shadcn data-slot hooks).
const BORDERED = [
  '[data-slot="card"]', '[data-slot="input"]', '[data-slot="textarea"]', '[data-slot="native-select"]',
  '[data-slot="item"][data-variant="outline"]', '[data-slot="accordion-item"]', '[data-slot="alert"]',
  "header.border-b", "footer.border-t",
].join(",")
const px = (n: number) => `${n}px`

export interface ThemeOutput {
  /** Rules for the <style> tag. Empty when nothing is set. */
  css: string
  /** Google Fonts families to load (validated names). */
  fonts: string[]
  /** Default look for CMS buttons, from button_style.variant / .size
   * (passed to <Button> as props, so sizes stay those of the design system). */
  button: { variant: "default" | "outline" | "ghost" | null; size: "sm" | "default" | "lg" | null }
}

export function readTheme(settings: Data): Data {
  return obj(settings.theme)
}

export function themeCss(settings: Data): ThemeOutput {
  const t = readTheme(settings)
  const rules: string[] = []
  const fonts: string[] = []
  const rule = (selector: string, decls: (string | null)[]) => {
    const body = decls.filter(Boolean).join(";")
    if (body) rules.push(`${selector}{${body}}`)
  }

  // Colors. Light applies by default; dark when data-theme="dark" or the
  // device is dark and the site is not forced light (same as globals.css).
  // `html:root` is one step more specific than globals.css, see lib/theme.ts.
  const light = palette(t.light_palette)
  const dark = palette(t.dark_palette)
  if (light) rules.push(`html:root{${light}}`)
  if (dark) {
    rules.push(`html:root[data-theme="dark"]{${dark}}`)
    rules.push(`@media (prefers-color-scheme: dark){html:root:not([data-theme="light"]){${dark}}}`)
  }

  // Global type and shape.
  const radius = num(t.radius, 0, 48)
  const baseSize = num(t.base_font_size, 12, 24)
  rule("html:root", [radius !== null ? `--radius:${px(radius)}` : null, baseSize !== null ? `font-size:${px(baseSize)}` : null])

  const body = fontName(t.font_family)
  const heading = fontName(t.heading_font_family)
  for (const f of [body, heading]) if (f && f !== "Inter" && !fonts.includes(f)) fonts.push(f)
  const stack = (f: string) => (f === "Inter" ? "var(--font-inter)" : `"${f}"`) + ",ui-sans-serif,system-ui,sans-serif"
  if (body) rule("html body", [`font-family:${stack(body)}`])
  if (heading) rule(HEADINGS, [`font-family:${stack(heading)}`])

  const maxWidth = num(t.content_max_width, 480, 1920)
  if (maxWidth !== null) rule(".site-container", [`max-width:${px(maxWidth)}`])

  // starter-typography
  const typo = obj(t.typography)
  const scale = pick(typo.heading_scale, SIZE)
  if (scale) {
    const [h1, h2, h3] = HEADING_SCALE[scale]
    rule("h1", [`font-size:${h1}`])
    rule("h2", [`font-size:${h2}`])
    rule("h3", [`font-size:${h3}`])
  }
  const weight = pick(typo.heading_weight, ["500", "600", "700", "800"] as const)
  if (weight) rule(HEADINGS, [`font-weight:${weight}`])
  const lineHeight = num(typo.body_line_height, 1, 2.5)
  if (lineHeight !== null) rule("body p,body li,body dd,body summary", [`line-height:${lineHeight}`])
  const small = num(typo.small_font_size, 10, 18)
  if (small !== null) rule("small,.text-sm,.text-xs", [`font-size:${px(small)}`])
  const bodyWeight = pick(typo.body_weight, ["300", "400", "500", "600"] as const)
  if (bodyWeight) rule("html body", [`font-weight:${bodyWeight}`])
  const headingLine = num(typo.heading_line_height, 0.9, 2)
  const headingTracking = num(typo.heading_letter_spacing, -0.1, 0.3)
  rule(HEADINGS, [
    headingLine !== null ? `line-height:${headingLine}` : null,
    headingTracking !== null ? `letter-spacing:${headingTracking}em` : null,
  ])
  // Mobile heading scale: below md, after the desktop rules so it wins there.
  const mobileScale = pick(typo.mobile_heading_scale, SIZE)
  if (mobileScale) {
    const [h1, h2, h3] = HEADING_SCALE[mobileScale]
    rules.push(`@media (max-width: 767px){h1{font-size:${h1}}h2{font-size:${h2}}h3{font-size:${h3}}}`)
  }

  // starter-layout
  const layout = obj(t.layout)
  const mobileGutter = num(layout.mobile_gutter, 0, 64)
  const desktopGutter = num(layout.desktop_gutter, 0, 128)
  if (mobileGutter !== null) rule(".site-container", [`padding-inline:${px(mobileGutter)}`])
  if (desktopGutter !== null) rules.push(`@media (min-width: 768px){.site-container{padding-inline:${px(desktopGutter)}}}`)
  const sectionSpacing = num(layout.section_spacing, 0, 256)
  if (sectionSpacing !== null) rule(".page-sections", [`gap:${px(sectionSpacing)}`])
  const blockGap = num(layout.block_gap, 0, 96)
  if (blockGap !== null) rule(".cms-block", [`gap:${px(blockGap)}`])
  const readingWidth = num(layout.reading_max_width, 40, 120)
  if (readingWidth !== null) rule(".cms-reading", [`max-width:${readingWidth}ch`])
  const colGap = num(layout.grid_column_gap, 0, 96)
  const rowGap = num(layout.grid_row_gap, 0, 128)
  rule(".cms-grid", [colGap !== null ? `column-gap:${px(colGap)}` : null, rowGap !== null ? `row-gap:${px(rowGap)}` : null])

  // starter-border-style (theme → border_style): line width and style on
  // bordered UI, and the keyboard focus indicator. Emitted before the card and
  // input styles, so their own border_width still wins.
  const border = obj(t.border_style)
  const borderWidth = num(border.width, 0, 8)
  const borderKind = pick(border.style, ["solid", "dashed", "dotted"] as const)
  rule(BORDERED, [
    borderWidth !== null ? `border-width:${px(borderWidth)}` : null,
    borderKind ? `border-style:${borderKind}` : null,
  ])
  const ringWidth = num(border.focus_ring_width, 0, 8)
  const ringOffset = num(border.focus_ring_offset, 0, 8)
  if (ringWidth !== null || ringOffset !== null) {
    rule(":focus-visible", [
      `outline:${px(ringWidth ?? 2)} solid var(--ring)`,
      `outline-offset:${px(ringOffset ?? 2)}`,
    ])
  }

  // starter-button-style
  const btn = obj(t.button_style)
  const btnRadius = num(btn.radius, 0, 9999) // 999 = pill
  const btnWeight = pick(btn.font_weight, ["400", "500", "600", "700"] as const)
  const btnSize = pick(btn.size, SIZE)
  const btnMinHeight = num(btn.min_height, 24, 80)
  const btnPadding = num(btn.padding_inline, 4, 64)
  const btnBorder = num(btn.border_width, 0, 8)
  rule('[data-slot="button"]', [
    btnRadius !== null ? `border-radius:${px(btnRadius)}` : null,
    btnWeight ? `font-weight:${btnWeight}` : null,
    btnMinHeight !== null ? `min-height:${px(btnMinHeight)}` : null,
    btnPadding !== null ? `padding-inline:${px(btnPadding)}` : null,
    btnBorder !== null ? `border-width:${px(btnBorder)};border-style:solid` : null,
  ])
  const variant = pick(btn.variant, ["solid", "outline", "ghost"] as const)

  // starter-card-style
  const card = obj(t.card_style)
  const cardVariant = pick(card.variant, ["solid", "outline", "elevated"] as const)
  const cardRadius = num(card.radius, 0, 48)
  const cardPadding = num(card.padding, 0, 64)
  const cardBorder = num(card.border_width, 0, 8)
  const cardShadow = pick(card.shadow, ["none", "sm", "md"] as const)
  // Variant and shadow skip cards whose block sets its own card_variant
  // (data-card-variant, see components/sacms/blocks/shared.tsx).
  rule('[data-slot="card"]:not([data-card-variant])', [
    cardVariant === "solid" ? "border-color:transparent;background:var(--muted)" : null,
    cardVariant === "outline" ? "background:transparent;box-shadow:none" : null,
    cardVariant === "elevated" ? `border-color:transparent;box-shadow:${SHADOW.md}` : null,
    cardShadow ? `box-shadow:${SHADOW[cardShadow]}` : null,
  ])
  rule('[data-slot="card"]', [
    cardRadius !== null ? `border-radius:${px(cardRadius)}` : null,
    cardPadding !== null ? `padding-block:${px(cardPadding)}` : null,
    cardBorder !== null ? `border-width:${px(cardBorder)}` : null,
  ])
  if (cardPadding !== null) rule('[data-slot="card"]>*', [`padding-inline:${px(cardPadding)}`])
  const titleSize = pick(card.title_size, SIZE)
  if (titleSize) rule('[data-slot="card-title"]', [`font-size:${TITLE_SIZE[titleSize]}`])
  const descSize = pick(card.description_size, SIZE)
  if (descSize) rule('[data-slot="card-description"]', [`font-size:${TEXT_SIZE[descSize]}`])
  const ratio = pick(card.image_ratio, ["auto", "square", "landscape", "wide"] as const)
  if (ratio) rule('[data-slot="card"] img', [`aspect-ratio:${RATIO[ratio]}`, "object-fit:cover", "width:100%"])

  // starter-input-style
  const input = obj(t.input_style)
  const inRadius = num(input.radius, 0, 48)
  const inBorder = num(input.border_width, 0, 8)
  const inSize = pick(input.size, SIZE)
  rule('[data-slot="input"]', [
    inRadius !== null ? `border-radius:${px(inRadius)}` : null,
    inBorder !== null ? `border-width:${px(inBorder)}` : null,
    inSize ? `height:${CONTROL_HEIGHT[inSize]}` : null,
  ])

  // starter-media-style
  const media = obj(t.media_style)
  const mediaRadius = num(media.radius, 0, 64)
  const fit = pick(media.fit, ["cover", "contain"] as const)
  rule('[data-slot="media"]', [
    mediaRadius !== null ? `border-radius:${px(mediaRadius)}` : null,
    fit ? `object-fit:${fit}` : null,
  ])

  // starter-motion: "none" turns off transitions and animations.
  if (pick(obj(t.motion).preset, ["none", "subtle"] as const) === "none") {
    rule("*,::before,::after", ["transition:none!important", "animation:none!important"])
  }

  return {
    css: rules.join(""),
    fonts,
    button: {
      variant: variant === "solid" ? "default" : variant,
      size: btnSize === "sm" ? "sm" : btnSize === "lg" ? "lg" : btnSize === "md" ? "default" : null,
    },
  }
}

/** Google Fonts stylesheet URL for the validated family names. */
export function googleFontsHref(fonts: string[]): string | null {
  if (fonts.length === 0) return null
  const families = fonts.map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}:wght@400;500;600;700;800`)
  return `https://fonts.googleapis.com/css2?${families.join("&")}&display=swap`
}
