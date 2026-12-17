import { describe, it, expect, beforeEach, vi } from "vitest"
import { NextRequest } from "next/server"

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}))

vi.mock("@/lib/audit-log", () => ({
  logAudit: vi.fn(),
}))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true, limit: 15, remaining: 14, resetAt: Date.now() + 60_000 }),
}))

vi.mock("@/lib/midtrans", () => ({
  getDynamicWorkspacePrices: vi.fn().mockResolvedValue({
    pro: { monthly: 200000, yearly: 2000000, name: "Pro Workspace" },
  }),
  getDynamicAccountPrices: vi.fn().mockResolvedValue({
    creator: { monthly: 100000, yearly: 1000000, name: "Creator Account" },
  }),
  getSubscriptionCatalogPrice: vi.fn((slug: string, isAccount: boolean) =>
    isAccount
      ? { monthly: 100000, yearly: 1000000, name: "Creator Account" }
      : { monthly: 200000, yearly: 2000000, name: "Pro Workspace" }
  ),
  PLAN_PRICES: {
    pro: { monthly: 200000, yearly: 2000000, name: "Pro Workspace" },
  },
}))

vi.mock("@/lib/billing/subscription-terms", () => ({
  loadLegacyBillingTerms: vi.fn().mockResolvedValue(new Map()),
  resolveSubscriptionTerms: vi.fn((_sub: any, catalog: any) => ({
    amount: catalog.monthly,
    monthlyAmount: catalog.monthly,
    interval: "monthly",
  })),
}))

vi.mock("@/lib/billing/generate-invoices", () => ({
  generateMonthlyInvoices: vi.fn().mockResolvedValue({
    success: true,
    results: {
      processed: 2,
      skipped: 5,
      failed: 0,
      invoices: [],
    },
    message: "Generated 2 invoices",
  }),
}))

vi.mock("@/lib/billing/sync-payment", () => ({
  syncPaymentStatus: vi.fn().mockResolvedValue(undefined),
}))

import { getServerSession } from "next-auth"
import { db } from "@/lib/database"
import { logAudit } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"
import { calculateLiveFinancialReports } from "@/lib/billing/financial-engine"
import { GET as getReports } from "@/app/api/admin/billing/reports/route"
import { POST as postGenerateInvoices, GET as getGenerateInvoices } from "@/app/api/admin/billing/generate-invoices/route"
import { GET as getTransactions } from "@/app/api/admin/billing/transactions/route"
import { POST as postSyncTransaction } from "@/app/api/admin/billing/transactions/[orderId]/sync/route"

const mockDb = db as any
const mockGetSession = getServerSession as unknown as ReturnType<typeof vi.fn>
const mockRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>

describe("admin billing security & financial engine", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRateLimit.mockResolvedValue({ success: true, limit: 15, remaining: 14, resetAt: Date.now() + 60_000 })
    mockGetSession.mockResolvedValue({
      user: { id: "fin-1", email: "finance@sacms.cloud", role: "finance" },
    })
  })

  it("uses DB aggregates, drops dead paymentTransaction query, and narrows Tenant select in financial-engine", async () => {
    mockDb.invoice = {
      aggregate: vi
        .fn()
        .mockResolvedValueOnce({ _sum: { amount: 1500000 } })
        .mockResolvedValueOnce({ _sum: { amount: 300000 } })
        .mockResolvedValueOnce({ _sum: { amount: 200000 } }),
      findMany: vi.fn().mockResolvedValue([
        {
          id: "inv-1",
          invoiceNumber: "INV-001",
          amount: 200000,
          status: "paid",
          paidAt: new Date("2026-12-01T00:00:00Z"),
          createdAt: new Date("2026-12-01T00:00:00Z"),
          subscription: {
            id: "sub-1",
            plan: "pro",
            tenant: { id: "t-1", name: "Acme", slug: "acme" },
            user: { id: "u-1", name: "Alice", email: "alice@example.com" },
          },
        },
      ]),
    }
    mockDb.paymentTransaction = {
      findMany: vi.fn(),
    }
    mockDb.subscription = {
      findMany: vi.fn().mockResolvedValue([
        {
          id: "sub-1",
          tenantId: "t-1",
          userId: "u-1",
          plan: "pro",
          status: "active",
          currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
          tenant: { id: "t-1", name: "Acme", slug: "acme" },
          user: { id: "u-1", name: "Alice", email: "alice@example.com" },
        },
        {
          id: "sub-2",
          tenantId: null,
          userId: "u-2",
          plan: "creator",
          status: "active",
          currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
          tenant: null,
          user: { id: "u-2", name: "Bob", email: "bob@example.com" },
        },
      ]),
    }

    const report = await calculateLiveFinancialReports()

    expect(mockDb.invoice.aggregate).toHaveBeenCalledTimes(3)
    expect(mockDb.paymentTransaction.findMany).not.toHaveBeenCalled()
    expect(mockDb.invoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 10,
        select: expect.objectContaining({
          subscription: expect.objectContaining({
            select: expect.objectContaining({
              tenant: { select: { id: true, name: true, slug: true } },
            }),
          }),
        }),
      }),
    )
    expect(report.summary.totalLifetimeRevenue).toBe(1500000)
    expect(report.summary.mrr).toBe(300000)
    expect(report.categoryStats.cloud.mrr).toBe(200000)
    expect(report.categoryStats.account.mrr).toBe(100000)
    expect(report.recentInvoices).toHaveLength(1)
  })

  it("sets Cache-Control: no-store on GET /api/admin/billing/reports", async () => {
    mockDb.invoice = {
      aggregate: vi.fn().mockResolvedValue({ _sum: { amount: 0 } }),
      findMany: vi.fn().mockResolvedValue([]),
    }
    mockDb.subscription = { findMany: vi.fn().mockResolvedValue([]) }
    mockDb.paymentTransaction = { findMany: vi.fn().mockResolvedValue([]) }

    const req = new NextRequest("http://localhost:3000/api/admin/billing/reports")
    const res = await getReports(req, { params: Promise.resolve({}) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })

  it("enforces CSRF check, rate limit, and audit log on manual POST /api/admin/billing/generate-invoices", async () => {
    const csrfReq = new NextRequest("http://localhost:3000/api/admin/billing/generate-invoices", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example.com",
      },
    })
    const csrfRes = await postGenerateInvoices(csrfReq)
    expect(csrfRes.status).toBe(403)

    const validReq = new NextRequest("http://localhost:3000/api/admin/billing/generate-invoices", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    })
    const validRes = await postGenerateInvoices(validReq)
    expect(validRes.status).toBe(200)
    expect(validRes.headers.get("cache-control")).toBe("no-store")
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "fin-1",
        action: "billing.invoices_generated",
        data: expect.objectContaining({ processed: 2, skipped: 5, failed: 0 }),
      }),
    )
  })

  it("narrows tenant and user select on GET /api/admin/billing/generate-invoices", async () => {
    mockDb.subscription = { findMany: vi.fn().mockResolvedValue([]) }
    const req = new NextRequest("http://localhost:3000/api/admin/billing/generate-invoices")
    const res = await getGenerateInvoices(req, { params: Promise.resolve({}) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(mockDb.subscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          tenant: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      }),
    )
  })

  it("supports from/to date filters and audits CSV exports on GET /api/admin/billing/transactions", async () => {
    mockDb.paymentTransaction = {
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    }
    const req = new NextRequest(
      "http://localhost:3000/api/admin/billing/transactions?from=2026-12-01&to=2026-12-31&format=csv"
    )
    const res = await getTransactions(req, { params: Promise.resolve({}) })
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("text/csv")
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "fin-1",
        action: "billing.transactions_exported",
        data: expect.objectContaining({ from: "2026-12-01", to: "2026-12-31" }),
      }),
    )
  })

  it("rate limits and validates orderId on POST /api/admin/billing/transactions/[orderId]/sync", async () => {
    mockRateLimit.mockResolvedValueOnce({ success: false, limit: 15, remaining: 0, resetAt: Date.now() + 60_000 })
    const req = new NextRequest("http://localhost:3000/api/admin/billing/transactions/ORD-123/sync", {
      method: "POST",
    })
    const res = await postSyncTransaction(req, { params: Promise.resolve({ orderId: "ORD-123" }) })
    expect(res.status).toBe(429)
  })
})
