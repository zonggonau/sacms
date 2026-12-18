import { describe, expect, it, vi } from "vitest"
import { getLandingData } from "@/lib/public-api"
import { resolveYearlyPrice } from "@/lib/billing/plan-price"

vi.mock("@/lib/database", () => ({
  db: { singleType: { findMany: vi.fn().mockRejectedValue(new Error("CMS content unavailable")) } },
}))

vi.mock("@/lib/pricing", () => ({
  getAccountPlans: vi.fn().mockResolvedValue([]),
  getAiCreditPacks: vi.fn().mockResolvedValue([
    { slug: "ai-500", name: "AI 500", credits: 500, price: 50_000, description: null },
  ]),
  getAddons: vi.fn().mockResolvedValue([]),
  getWorkspacePlans: vi.fn().mockResolvedValue([
    { slug: "pro", name: "Catalog Pro", price: 270_000, yearlyPrice: 1_560_000, features: [] },
  ]),
}))

describe("public pricing", () => {
  it("uses the checkout catalog when marketing content is unavailable", async () => {
    const data = await getLandingData()
    expect(data.pricingWorkspaces).toMatchObject([
      { plan_slug: "pro", name: "Catalog Pro", price: 270_000, yearly_price: 1_560_000 },
    ])
  })

  it("lists the AI credit packs, and no add-ons that checkout does not sell", async () => {
    const data = await getLandingData()
    expect(data.creditPacks).toEqual([{ name: "AI 500", credits: 500, price: 50_000, description: "" }])
    expect(data.addons).toEqual([])
  })

  it("uses the checkout fallback when the catalog annual price is missing or zero on paid plans", () => {
    expect(resolveYearlyPrice(249_000, 1_490_000)).toBe(1_490_000)
    expect(resolveYearlyPrice(249_000, null)).toBe(2_490_000)
    expect(resolveYearlyPrice(249_000, 0)).toBe(2_490_000)
    expect(resolveYearlyPrice(0, 0)).toBe(0)
  })
})
