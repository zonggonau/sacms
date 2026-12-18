import { describe, expect, it } from "vitest"
import { rankCatalog } from "@/lib/mcp/global/catalog-match"
import { appendSchemaParts, coreSchemaOutline, outlineSchema } from "@/lib/mcp/global/schema-parts"
import { auditWebsiteQuality } from "@/lib/infrastructure/website-quality-audit"

describe("rankCatalog", () => {
  const items = [
    { name: "Tata Naskah Dinas", slug: "tata-naskah-dinas", description: "Template surat instansi" },
    { name: "Warung Mie", slug: "warung-mie", description: "Menu dan reservasi" },
  ]

  it("puts the related template first and drops unrelated ones", () => {
    expect(rankCatalog(items, "website warung mie ayam").map((i) => i.slug)).toEqual(["warung-mie"])
  })

  it("returns nothing when no meaningful word matches", () => {
    expect(rankCatalog(items, "buatkan website klinik gigi")).toEqual([])
  })
})

describe("appendSchemaParts", () => {
  const current = { contentTypes: [{ name: "Menu", slug: "menu", fields: [{ name: "Nama", slug: "nama", type: "text" }] }] }
  const field = { name: "Harga", slug: "harga", type: "number" }

  it("adds a field and a model while keeping what is stored", () => {
    const { schema, issues } = appendSchemaParts(current, {
      contentTypes: [{ name: "Promo", slug: "promo", fields: [] }],
      fields: [{ kind: "contentTypes", model: "menu", field }],
    })
    expect(issues).toEqual([])
    expect(outlineSchema(schema).contentTypes).toEqual([
      { slug: "menu", fields: ["nama:text", "harga:number"], publicAccess: "public" },
      { slug: "promo", fields: [], publicAccess: "public" },
    ])
    expect(current.contentTypes[0].fields).toHaveLength(1)
  })

  it("reports duplicates and unknown models", () => {
    const { issues } = appendSchemaParts(current, {
      contentTypes: [{ name: "Menu", slug: "menu", fields: [] }],
      fields: [
        { kind: "contentTypes", model: "menu", field: { ...field, slug: "nama" } },
        { kind: "singleTypes", model: "menu", field },
      ],
    })
    expect(issues).toHaveLength(3)
  })
})

describe("audit sanitizer check", () => {
  const render = 'export default function A({ html }) { return <div dangerouslySetInnerHTML={{ __html: html }} /> }'
  const blocked = (files: { path: string; content: string }[]) =>
    auditWebsiteQuality({ files }).blockers.some((b) => b.includes("dangerouslySetInnerHTML"))

  it("accepts a sanitizer in an importing page or an imported helper", () => {
    expect(blocked([
      { path: "src/components/rich.tsx", content: render },
      { path: "src/app/page.tsx", content: 'import Rich from "@/components/rich"\nimport { sanitizeHtml } from "@/lib/x"' },
    ])).toBe(false)
    expect(blocked([
      { path: "components/rich.tsx", content: 'import { clean } from "../lib/clean"\n' + render },
      { path: "lib/clean.ts", content: 'import DOMPurify from "isomorphic-dompurify"' },
    ])).toBe(false)
  })

  it("still blocks when the sanitizer is unrelated", () => {
    expect(blocked([
      { path: "components/rich.tsx", content: render },
      { path: "lib/clean.ts", content: "export const sanitize = 1" },
    ])).toBe(true)
  })
})

describe("coreSchemaOutline", () => {
  const ref = (slug: string, componentSlug: string) => ({ slug, type: "component", options: { componentSlug } })

  it("returns the used components, nested ones included, and only names the rest", () => {
    const result = coreSchemaOutline(
      [{ slug: "app-settings", fields: [ref("identity", "app-identity")] }],
      [
        { slug: "app-identity", fields: [ref("logo", "brand-logo")] },
        { slug: "brand-logo", fields: [{ slug: "image", type: "media" }] },
        { slug: "pricing-table", fields: [] },
      ],
    )
    expect(result.singleTypes).toEqual([{ slug: "app-settings", fields: ["identity:component(app-identity)"] }])
    expect(result.components.map((c) => c.slug)).toEqual(["app-identity", "brand-logo"])
    expect(result.otherComponents).toEqual(["pricing-table"])
  })
})

it("names the selectable section blocks without expanding them", () => {
  const result = coreSchemaOutline(
    [{ slug: "homepage", fields: [{ slug: "sections", type: "repeater", options: { allowedComponents: ["hero-section"] } }] }],
    [{ slug: "hero-section", fields: [{ slug: "title", type: "text" }] }, { slug: "cta-banner", fields: [] }],
  )
  expect(result.singleTypes[0].fields).toEqual(["sections:repeater(hero-section)"])
  expect(result.components).toEqual([])
  expect(result.otherComponents).toEqual(["cta-banner"])
})
