import { describe, expect, it, vi } from "vitest"
import { isUnfilled, requiredSingleTypes, unfilledMainSingleTypes } from "@/lib/mcp/main-single-types"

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
