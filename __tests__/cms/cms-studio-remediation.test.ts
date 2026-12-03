import { describe, it, expect } from "vitest"
import { validateMagicBytes } from "@/lib/validations/media"
import { generateStorageKey } from "@/lib/r2"
import {
  redactPasswordFields,
  hashPasswordFieldsRecursive,
  type ComponentFieldMap,
} from "@/lib/content/password-redaction"
import { isSafeHref, safeHrefOrUndefined } from "@/lib/safe-href"
import {
  extractBrandVoiceFromSettings,
  formatBrandVoicePrompt,
  DEFAULT_BRAND_VOICE,
} from "@/lib/content/brand-voice"
import { analyzeSEO } from "@/lib/seo-analyzer"
import { sanitizeCsvCell } from "@/components/cms/content-entries-manager"

describe("CMS Studio Remediation — Security & Functional Regressions", () => {
  describe("SVG XSS & Magic Bytes Hardening", () => {
    it("blocks slash-delimited, namespaced, entity-encoded, external <use>, and non-raster data: SVG payloads", () => {
      const payloads = [
        `<svg/onload=alert(1)></svg>`,
        `<svg xmlns="http://www.w3.org/2000/svg"><x:script>alert(1)</x:script></svg>`,
        `<svg xmlns="http://www.w3.org/2000/svg"><a href="&#106;avascript:alert(1)">x</a></svg>`,
        `<svg xmlns="http://www.w3.org/2000/svg"><use href="https://evil.example/x.svg#p"/></svg>`,
        `<svg xmlns="http://www.w3.org/2000/svg"><image href="data:text/html,<script>alert(1)</script>"/></svg>`,
        `<svg xmlns="http://www.w3.org/2000/svg"><meta http-equiv="refresh" content="0;url=https://evil.test"/></svg>`,
      ]
      for (const payload of payloads) {
        const res = validateMagicBytes(Buffer.from(payload, "utf-8"), "image/svg+xml")
        expect(res, `Expected SVG payload to be rejected: ${payload}`).toBe(false)
      }
    })

    it("accepts clean SVG artwork", () => {
      const cleanSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#10b981"/></svg>`
      const res = validateMagicBytes(Buffer.from(cleanSvg, "utf-8"), "image/svg+xml")
      expect(res).toBe(true)
    })

    it("rejects arbitrary bytes claiming to be video/mp4 or image/avif", () => {
      const fake = Buffer.from("<html><script>alert(1)</script></html>", "utf-8")
      expect(validateMagicBytes(fake, "video/mp4")).toBe(false)
      expect(validateMagicBytes(fake, "image/avif")).toBe(false)
    })

    it("accepts valid AVIF ftyp header", () => {
      const avif = Buffer.from([0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00])
      expect(validateMagicBytes(avif, "image/avif")).toBe(true)
    })
  })

  describe("Storage Key Sanitization & Uniqueness", () => {
    it("strips path traversal from tenantSlug and extension and adds unique random suffix", () => {
      const k1 = generateStorageKey("../../etc", "photo.php/../../evil.png", "image/png")
      const k2 = generateStorageKey("../../etc", "photo.php/../../evil.png", "image/png")
      expect(k1).not.toContain("..")
      expect(k1.endsWith(".png")).toBe(true)
      expect(k1).not.toBe(k2)
    })
  })

  describe("Recursive Password Redaction & Hashing", () => {
    const compMap: ComponentFieldMap = new Map([
      [
        "credentials",
        [
          { slug: "username", type: "text" },
          { slug: "secret", type: "password" },
        ],
      ],
    ])
    const schema = [
      { slug: "title", type: "text" },
      { slug: "api_pin", type: "password" },
      { slug: "auth", type: "component", options: { componentSlug: "credentials" } },
      { slug: "sections", type: "dynamicZone" },
    ]

    it("redacts password fields at root, component, and dynamicZone levels", () => {
      const raw = {
        title: "Doc",
        api_pin: "$2a$12$abcdef",
        auth: { username: "admin", secret: "$2a$12$nested" },
        sections: [{ __component: "credentials", username: "dz", secret: "$2a$12$dz" }],
      }
      const redacted = redactPasswordFields(raw, schema, compMap) as any
      expect(redacted.title).toBe("Doc")
      expect(redacted.api_pin).toBeUndefined()
      expect(redacted.auth.username).toBe("admin")
      expect(redacted.auth.secret).toBeUndefined()
      expect(redacted.sections[0].username).toBe("dz")
      expect(redacted.sections[0].secret).toBeUndefined()
    })

    it("hashes plaintext passwords recursively and preserves existing hash when omitted", async () => {
      const hashed = await hashPasswordFieldsRecursive(
        {
          title: "Doc",
          api_pin: "plain-root-pass",
          auth: { username: "admin", secret: "plain-nested-pass" },
        },
        null,
        schema,
        compMap,
      )
      expect(String(hashed.api_pin)).toMatch(/^\$2[aby]\$12\$/)
      expect(String((hashed.auth as any).secret)).toMatch(/^\$2[aby]\$12\$/)

      const preserved = await hashPasswordFieldsRecursive(
        {
          title: "Updated",
          api_pin: "",
          auth: { username: "admin" },
        },
        hashed,
        schema,
        compMap,
      )
      expect(preserved.api_pin).toBe(hashed.api_pin)
      expect((preserved.auth as any).secret).toBe((hashed.auth as any).secret)
    })
  })

  describe("Safe Href & CSV Formula Injection Guards", () => {
    it("blocks javascript:, vbscript:, data:text/html, and protocol-relative URLs", () => {
      expect(isSafeHref("javascript:alert(1)")).toBe(false)
      expect(isSafeHref("  \u0000JavaScript:alert(1)")).toBe(false)
      expect(isSafeHref("data:text/html,<script>alert(1)</script>")).toBe(false)
      expect(isSafeHref("vbscript:msgbox(1)")).toBe(false)
      expect(isSafeHref("//evil.example/x")).toBe(false)
      expect(safeHrefOrUndefined("javascript:void(0)")).toBeUndefined()
    })

    it("allows safe https, relative paths, anchors, and opt-in mailto", () => {
      expect(isSafeHref("https://sacms.cloud/docs")).toBe(true)
      expect(isSafeHref("/upload/demo/hero.png")).toBe(true)
      expect(isSafeHref("#pricing")).toBe(true)
      expect(isSafeHref("mailto:hi@sacms.cloud")).toBe(false)
      expect(isSafeHref("mailto:hi@sacms.cloud", { allowMailtoTel: true })).toBe(true)
    })

    it("neutralizes spreadsheet formula prefixes in CSV cells", () => {
      expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0")
      expect(sanitizeCsvCell("+1+1")).toBe("'+1+1")
      expect(sanitizeCsvCell("-10")).toBe("'-10")
      expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)")
      expect(sanitizeCsvCell("\t=1")).toBe("'\t=1")
      expect(sanitizeCsvCell("Normal Title")).toBe("Normal Title")
    })
  })

  describe("Brand Voice & Dynamic SEO/AEO Analyzer", () => {
    it("extracts valid Brand Voice and formats prompt instruction cleanly", () => {
      expect(extractBrandVoiceFromSettings(null)).toEqual(DEFAULT_BRAND_VOICE)
      const voice = extractBrandVoiceFromSettings({
        brandVoice: {
          brandName: "SaCMS",
          tone: "technical",
          language: "id",
          audience: "Engineering teams",
          guidelines: "Use active voice",
          forbiddenTerms: ["murahan"],
        },
      })
      const prompt = formatBrandVoicePrompt(voice)
      expect(prompt).toContain("Brand: SaCMS")
      expect(prompt).toContain("technical")
      expect(prompt).toContain("Bahasa Indonesia")
      expect(prompt).toContain("murahan")
    })

    it("analyzes arbitrary schema fields dynamically and detects H2/H3 AEO headings", () => {
      const fields = [
        { slug: "headline", type: "text" },
        { slug: "permalink", type: "slug" },
        { slug: "lead", type: "textarea" },
        { slug: "article_body", type: "richText" },
        { slug: "hero", type: "media" },
      ]
      const body = "<h2>Pengantar</h2>" + "<p>" + "konten informatif ".repeat(110) + "</p>"
      const report = analyzeSEO(
        {
          headline: "Panduan Lengkap Headless CMS Modern untuk Tim",
          permalink: "panduan-headless-cms-modern",
          lead: "Pelajari arsitektur Headless CMS multi-tenant, optimasi SEO/AEO, dan alur publikasi AI-native untuk website modern Anda.",
          article_body: body,
          hero: { url: "/upload/demo/hero.jpg" },
        },
        fields,
      )
      expect(report.score).toBeGreaterThanOrEqual(85)
      expect(report.wordCount).toBeGreaterThan(200)
      expect(report.results.some((r) => r.label.includes("AEO") && r.status === "good")).toBe(true)
    })
  })
})
