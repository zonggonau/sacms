import { describe, it, expect, beforeEach, vi } from "vitest"
import { NextRequest } from "next/server"

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}))

vi.mock("@/lib/audit-log", () => ({
  logAudit: vi.fn(),
}))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true, limit: 10, remaining: 9, resetAt: Date.now() + 60_000 }),
}))

vi.mock("@/lib/billing/payment-expiry", () => ({
  expireStalePendingPayments: vi.fn().mockResolvedValue(0),
}))

vi.mock("@/lib/billing/purchase-label", () => ({
  resolvePurchaseLabel: vi.fn().mockResolvedValue({
    purchasedId: "starter",
    purchasedLabel: "Akun Standar",
  }),
}))

import { getServerSession } from "next-auth"
import { db } from "@/lib/database"
import { logAudit } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"
import { PUT as putUserPlan } from "@/app/api/auth/user/plan/route"
import { POST as postCheckout } from "@/app/api/billing/checkout/route"
import { getTransactionHistoryAction, checkTransactionStatusAction } from "@/actions/billing"

const mockDb = db as any
const mockGetSession = getServerSession as unknown as ReturnType<typeof vi.fn>
const mockRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>

describe("dashboard & billing security hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRateLimit.mockResolvedValue({ success: true, limit: 10, remaining: 9, resetAt: Date.now() + 60_000 })
    mockGetSession.mockResolvedValue({
      user: { id: "user-1", email: "owner@example.com", name: "Owner", role: "user" },
    })
  })

  it("blocks cross-origin CSRF, rate limits, validates Zod, and audits PUT /api/auth/user/plan", async () => {
    const csrfReq = new NextRequest("http://localhost:3000/api/auth/user/plan", {
      method: "PUT",
      headers: { host: "localhost:3000", origin: "https://evil.example.com" },
      body: JSON.stringify({ plan: "free" }),
    })
    expect((await putUserPlan(csrfReq)).status).toBe(403)

    mockRateLimit.mockResolvedValueOnce({ success: false, limit: 10, remaining: 0, resetAt: Date.now() + 60_000 })
    const rlReq = new NextRequest("http://localhost:3000/api/auth/user/plan", {
      method: "PUT",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      body: JSON.stringify({ plan: "free" }),
    })
    expect((await putUserPlan(rlReq)).status).toBe(429)

    const badReq = new NextRequest("http://localhost:3000/api/auth/user/plan", {
      method: "PUT",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      body: JSON.stringify({ plan: 12345 }),
    })
    expect((await putUserPlan(badReq)).status).toBe(400)

    mockDb.user = {
      findUnique: vi.fn().mockResolvedValue({ plan: "free", role: "user" }),
      update: vi.fn().mockResolvedValue({ plan: "free" }),
    }
    const okReq = new NextRequest("http://localhost:3000/api/auth/user/plan", {
      method: "PUT",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      body: JSON.stringify({ plan: "free" }),
    })
    const okRes = await putUserPlan(okReq)
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get("cache-control")).toBe("no-store")
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        action: "billing.user_plan_updated",
      }),
    )
  })

  it("blocks cross-origin CSRF and rate limits POST /api/billing/checkout", async () => {
    const csrfReq = new NextRequest("http://localhost:3000/api/billing/checkout", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "https://evil.example.com" },
      body: JSON.stringify({ planId: "starter", type: "account", interval: "year" }),
    })
    expect((await postCheckout(csrfReq)).status).toBe(403)

    mockRateLimit.mockResolvedValueOnce({ success: false, limit: 10, remaining: 0, resetAt: Date.now() + 60_000 })
    const rlReq = new NextRequest("http://localhost:3000/api/billing/checkout", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      body: JSON.stringify({ planId: "starter", type: "account", interval: "year" }),
    })
    expect((await postCheckout(rlReq)).status).toBe(429)
  })

  it("clamps pagination, redacts rawResponse, and sanitizes payUrl in getTransactionHistoryAction", async () => {
    mockDb.tenantMember = { findMany: vi.fn().mockResolvedValue([]) }
    mockDb.subscription = { findMany: vi.fn().mockResolvedValue([{ id: "sub-1" }]) }
    mockDb.paymentTransaction = {
      count: vi.fn().mockResolvedValue(2),
      findMany: vi.fn().mockResolvedValue([
        {
          id: "tx-1",
          orderId: "ACC-001",
          amount: 390000,
          status: "pending",
          createdAt: new Date("2026-12-01T00:00:00Z"),
          rawResponse: {
            redirectUrl: "javascript:alert(1)",
            secretGatewayMeta: "internal-only",
            type: "ai_credits",
          },
          subscription: { plan: "starter", status: "pending", tenantId: null, tenant: null },
        },
        {
          id: "tx-2",
          orderId: "ACC-002",
          amount: 390000,
          status: "pending",
          createdAt: new Date("2026-12-01T00:00:00Z"),
          rawResponse: {
            redirectUrl: "https://app.midtrans.com/snap/v2/vtweb/abc",
          },
          subscription: { plan: "starter", status: "pending", tenantId: null, tenant: null },
        },
      ]),
    }

    const res = await getTransactionHistoryAction(-5, 99999)

    expect(mockDb.paymentTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 100 }),
    )
    expect(res.page).toBe(1)
    expect(res.transactions).toHaveLength(2)
    expect("rawResponse" in res.transactions[0]).toBe(false)
    expect(res.transactions[0].payUrl).toBeNull()
    expect(res.transactions[0].isAiCreditOrder).toBe(true)
    expect(res.transactions[1].payUrl).toBe("https://app.midtrans.com/snap/v2/vtweb/abc")
  })

  it("validates orderId and enforces rate limit in checkTransactionStatusAction", async () => {
    expect(await checkTransactionStatusAction("   ")).toEqual({
      success: false,
      error: "Order ID tidak valid",
    })

    mockRateLimit.mockResolvedValueOnce({ success: false, limit: 15, remaining: 0, resetAt: Date.now() + 60_000 })
    const rlRes = await checkTransactionStatusAction("ACC-001")
    expect(rlRes.success).toBe(false)
    expect(rlRes.error).toContain("Terlalu banyak")
  })
})
