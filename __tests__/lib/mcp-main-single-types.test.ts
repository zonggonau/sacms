import { describe, expect, it, vi } from "vitest"
import { isUnfilled, unfilledMainSingleTypes } from "@/lib/mcp/main-single-types"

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
