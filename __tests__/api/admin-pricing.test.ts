import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"
import {
  accountPlanSchema,
  workspacePlanSchema,
  aiCreditPackSchema,
  addonSchema,
} from "@/lib/validations/pricing"
import { resolveYearlyPrice } from "@/lib/billing/plan-price"

const {
  mockAccountPlanFindUnique,
  mockAccountPlanUpdate,
  mockTransaction,
} = vi.hoisted(() => ({
  mockAccountPlanFindUnique: vi.fn(),
  mockAccountPlanUpdate: vi.fn(),
  mockTransaction: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/pricing", () => ({
  invalidatePricingCache: vi.fn(),
  toFeaturesJson: (f: unknown) => f,
}))
vi.mock("@/lib/billing/pricing-audit", () => ({
  recordPricingChange: vi.fn().mockResolvedValue(undefined),
  isPricingRecordUsed: vi.fn().mockResolvedValue(false),
}))
vi.mock("@/lib/database", () => ({
  db: {
    accountPlan: {
      findUnique: mockAccountPlanFindUnique,
      update: mockAccountPlanUpdate,
    },
    $transaction: mockTransaction,
  },
}))

import { PATCH as patchAccountPlan } from "@/app/api/admin/pricing/account-plans/[id]/route"

describe("Pricing validation schemas (non-coercing financial integrity)", () => {
  it("rejects null, empty strings, booleans, floats, and INT4 overflows", () => {
    expect(
      accountPlanSchema.safeParse({
        slug: "pro",
        name: "Pro",
        price: null,
        maxWorkspaces: 3,
      }).success,
    ).toBe(false)

    expect(
      accountPlanSchema.safeParse({
        slug: "pro",
        name: "Pro",
        price: "",
        maxWorkspaces: 3,
      }).success,
    ).toBe(false)

    expect(
      accountPlanSchema.safeParse({
        slug: "pro",
        name: "Pro",
        price: true,
        maxWorkspaces: 3,
      }).success,
    ).toBe(false)

    expect(
      workspacePlanSchema.safeParse({
        slug: "business",
        name: "Business",
        price: 249000.5,
        maxContentTypes: 10,
        maxContentEntries: 1000,
        maxTeamMembers: 5,
        maxStorageMb: 1024,
        maxApiCalls: 100000,
      }).success,
    ).toBe(false)

    expect(
      aiCreditPackSchema.safeParse({
        slug: "pack_big",
        name: "Big Pack",
        credits: 2_147_483_648,
        priceUsd: 10,
        price: 150000,
      }).success,
    ).toBe(false)

    expect(
      addonSchema.safeParse({
        slug: "storage_bad",
        name: "Bad Storage",
        amountUnits: 12.5,
      }).success,
    ).toBe(false)
  })

  it("rejects yearlyPrice = 0 for paid plans and rejects unsafe ctaHref schemes", () => {
    const zeroYearly = accountPlanSchema.safeParse({
      slug: "pro",
      name: "Pro",
      price: 249000,
      yearlyPrice: 0,
      maxWorkspaces: 5,
    })
    expect(zeroYearly.success).toBe(false)

    const xssHref = accountPlanSchema.safeParse({
      slug: "pro",
      name: "Pro",
      price: 249000,
      maxWorkspaces: 5,
      ctaHref: "javascript:alert(1)",
    })
    expect(xssHref.success).toBe(false)

    const validPlan = accountPlanSchema.safeParse({
      slug: "pro",
      name: "Pro",
      price: 249000,
      yearlyPrice: null,
      maxWorkspaces: 5,
      ctaHref: "/register",
    })
    expect(validPlan.success).toBe(true)
  })

  it("resolveYearlyPrice falls back to 10x monthly when yearlyPrice is 0 or null on paid plans", () => {
    expect(resolveYearlyPrice(249000, 0)).toBe(2490000)
    expect(resolveYearlyPrice(249000, null)).toBe(2490000)
    expect(resolveYearlyPrice(249000, 1990000)).toBe(1990000)
    expect(resolveYearlyPrice(0, 0)).toBe(0)
  })
})

describe("PATCH /api/admin/pricing/account-plans/[id] RBAC & guards", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("forbids employee role from editing pricing (403)", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "emp-1", role: "employee" } })
    const req = new NextRequest("http://localhost/api/admin/pricing/account-plans/plan-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price: 99000 }),
    })
    const res = await patchAccountPlan(req, { params: Promise.resolve({ id: "plan-1" }) })
    expect(res.status).toBe(403)
  })

  it("blocks deactivating the default free plan with 400", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "fin-1", role: "finance" } })
    const freePlan = {
      id: "plan-free",
      slug: "free",
      name: "Free",
      price: 0,
      yearlyPrice: null,
      maxWorkspaces: 1,
      isActive: true,
    }
    mockTransaction.mockImplementationOnce(async (fn: any) =>
      fn({
        accountPlan: {
          findUnique: mockAccountPlanFindUnique.mockResolvedValueOnce(freePlan),
          update: mockAccountPlanUpdate,
        },
      }),
    )

    const req = new NextRequest("http://localhost/api/admin/pricing/account-plans/plan-free", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    })
    const res = await patchAccountPlan(req, { params: Promise.resolve({ id: "plan-free" }) })
    expect(res.status).toBe(400)
    expect(mockAccountPlanUpdate).not.toHaveBeenCalled()
  })

  it("allows finance role to update paid plan inside Serializable transaction", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "fin-1", role: "finance" } })
    const existing = {
      id: "plan-pro",
      slug: "pro",
      name: "Pro",
      price: 150000,
      yearlyPrice: 1500000,
      maxWorkspaces: 3,
      isActive: true,
    }
    const updated = { ...existing, price: 199000 }
    mockTransaction.mockImplementationOnce(async (fn: any) =>
      fn({
        accountPlan: {
          findUnique: mockAccountPlanFindUnique.mockResolvedValueOnce(existing),
          update: mockAccountPlanUpdate.mockResolvedValueOnce(updated),
        },
      }),
    )

    const req = new NextRequest("http://localhost/api/admin/pricing/account-plans/plan-pro", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price: 199000 }),
    })
    const res = await patchAccountPlan(req, { params: Promise.resolve({ id: "plan-pro" }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.plan.price).toBe(199000)
  })
})
