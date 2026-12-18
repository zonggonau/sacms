import { describe, expect, it, vi } from "vitest"
import { auditWebsiteQuality } from "@/lib/infrastructure/website-quality-audit"
import {
  duplicatedSingleType,
  isUnfilled,
  mainSingleTypeReport,
  requiredSingleTypes,
  singleTypeAuditInput,
  singleTypeFillState,
  unfilledMainSingleTypes,
} from "@/lib/mcp/main-single-types"

describe("isUnfilled", () => {
  it("ignores what SaCMS fills in by itself on site-settings", () => {
    expect(isUnfilled("site-settings", { "brand-name": "Toko", tagline: "", "primary-color-light": "#1D4ED8" })).toBe(true)
    expect(isUnfilled("site-settings", { "brand-name": "Toko", tagline: "Kopi Nabire" })).toBe(false)
  })

  it("treats empty nested values as unfilled", () => {
    expect(isUnfilled("homepage", { hero: { title: "" }, sections: [] })).toBe(true)
    expect(isUnfilled("homepage", { hero: { title: "Selamat datang" } })).toBe(false)
  })
})

describe("unfilledMainSingleTypes", () => {
  it("lists only the models without real data", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { slug: "site-settings", tenants: [{ data: { tagline: "Kopi Nabire" } }] },
      { slug: "homepage", tenants: [] },
    ])
    expect(await unfilledMainSingleTypes({ singleType: { findMany } }, "t1")).toEqual(["homepage"])
  })
})

describe("demo workspaces", () => {
  const schemaFields = [{ slug: "title", name: "Judul", type: "text", required: false }]
  const sampleData = () => ({ title: "Contoh Judul" })
  const run = (entry: { data: unknown; draftData?: unknown }) =>
    unfilledMainSingleTypes(
      { singleType: { findMany: vi.fn().mockResolvedValue([{ slug: "homepage", schemaFields, tenants: [entry] }]) } },
      "demo",
      sampleData,
    )

  it("does not count seeded placeholder content as filled", async () => {
    expect(await run({ data: { title: "Contoh Judul" } })).toEqual(["homepage"])
  })

  it("counts real content, saved as draft or published", async () => {
    expect(await run({ data: { title: "Warung Mie Nabire" } })).toEqual([])
    expect(await run({ data: { title: "Contoh Judul" }, draftData: { title: "Warung Mie Nabire" } })).toEqual([])
  })
})

it("requires app settings only for a project with a mobile app", () => {
  const unfilled = ["homepage", "app-settings"]
  expect(requiredSingleTypes(unfilled, "website profil warung mie")).toEqual(["homepage"])
  expect(requiredSingleTypes(unfilled, "aplikasi web kasir")).toEqual(["homepage"])
  expect(requiredSingleTypes(unfilled, "situs dan aplikasi Android untuk gereja")).toEqual(unfilled)
})

describe("homepage", () => {
  const fields = [
    { slug: "hero-section", name: "Hero", type: "component", required: true },
    { slug: "menu-heading", name: "Judul Menu", type: "component", required: false },
    { slug: "seo", name: "SEO", type: "seo", required: false },
  ]
  const hero = { title: "Warung Mie Nabire" }

  it("is not filled by an SEO title, or while a required section is empty", () => {
    expect(singleTypeFillState("homepage", fields, [{ seo: { meta_title: "Warung" } }]).unfilled).toBe(true)
    expect(singleTypeFillState("homepage", fields, [{ "menu-heading": { title: "Menu" } }]).unfilled).toBe(true)
  })

  it("is filled once the required section has data, and names what is still empty", () => {
    expect(singleTypeFillState("homepage", fields, [{ "hero-section": hero }])).toEqual({ unfilled: false, emptyFields: ["menu-heading"] })
  })

  it("does not wait for a required relation", () => {
    const withRelation = [...fields, { slug: "menus", name: "Menu", type: "relation", required: true }]
    expect(singleTypeFillState("homepage", withRelation, [{ "hero-section": hero }]).unfilled).toBe(false)
  })

  it("ignores a draft when only published content counts", async () => {
    const report = (tenant: object) =>
      mainSingleTypeReport(
        { singleType: { findMany: vi.fn().mockResolvedValue([{ slug: "homepage", schemaFields: fields, tenants: [tenant] }]) } },
        "demo",
        undefined,
        true,
      )
    const drafted = await report({ data: {}, draftData: { "hero-section": hero }, publishedAt: null })
    expect(singleTypeAuditInput(drafted).homepage?.unfilled).toBe(true)
    const live = await report({ data: { "hero-section": hero }, publishedAt: new Date() })
    expect(singleTypeAuditInput(live).homepage).toEqual({ unfilled: false, emptyFields: ["menu-heading"] })
  })
})

it("finds the default Single Type a new one would duplicate", () => {
  expect(duplicatedSingleType("beranda", ["homepage"])).toBe("homepage")
  expect(duplicatedSingleType("beranda", ["about"])).toBeNull()
  expect(duplicatedSingleType("kontak", ["homepage"])).toBeNull()
})

it("blocks the quality audit on an empty homepage and only warns about leftover fields", () => {
  const files = [{ path: "index.html", content: "<h1>Warung</h1>" }]
  const empty = auditWebsiteQuality({ files, homepage: { unfilled: true, emptyFields: ["hero-section"] } })
  expect(empty.passed).toBe(false)
  expect(empty.blockers.join()).toContain("hero-section")
  expect(auditWebsiteQuality({ files, homepage: { unfilled: false, emptyFields: ["menu-heading"] } }).blockers.join()).not.toContain("Beranda")
  expect(auditWebsiteQuality({ files }).checks.some((check) => check.name === "homepage_content")).toBe(false)
})
