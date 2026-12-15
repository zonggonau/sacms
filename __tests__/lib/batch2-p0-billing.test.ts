import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { createHash } from "crypto"

vi.mock("server-only", () => ({}))

const mockDb = vi.hoisted(() => ({
  subscription: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
  },
  invoice: {
    create: vi.fn(),
    updateMany: vi.fn(),
  },
  paymentTransaction: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
    update: vi.fn(),
  },
  tenant: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  tenantMember: {
    findFirst: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  customPlanOverride: {
    findUnique: vi.fn(),
  },
  storageAddon: {
    aggregate: vi.fn(),
    deleteMany: vi.fn(),
  },
  websiteTemplate: {
    findUnique: vi.fn(),
  },
  websiteTemplatePurchase: {
    findUnique: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
  media: {
    aggregate: vi.fn(),
  },
  addon: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    findFirst: vi.fn(),
  },
  workspacePlan: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  accountPlan: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  $transaction: vi.fn(),
}))

const mockSettings = vi.hoisted(() => ({
  getResolvedMidtransConfig: vi.fn().mockResolvedValue({
    isProduction: false,
    serverKey: "test-server-key",
    clientKey: "test-client-key",
  }),
  getPlatformSettings: vi.fn().mockResolvedValue(null),
  getGlobalWorkspaceId: vi.fn().mockResolvedValue("global-ws"),
}))

const mockIsEnterpriseTenant = vi.hoisted(() => vi.fn().mockResolvedValue(false))
const mockValidateLicense = vi.hoisted(() => vi.fn().mockResolvedValue({ valid: false }))

vi.mock("@/lib/database", () => ({
  db: mockDb,
  getTenantDb: vi.fn().mockResolvedValue(mockDb),
  getOwnerMasterInfra: vi.fn().mockResolvedValue({ storageConfig: null, databaseUrl: null }),
}))
vi.mock("@/lib/settings", () => mockSettings)
vi.mock("@/lib/license", () => ({
  INSTANCE_LICENSE_ID: "globalId",
  isEnterpriseTenant: mockIsEnterpriseTenant,
  validateLicense: mockValidateLicense,
}))
vi.mock("@/lib/webhooks", () => ({ triggerWebhooks: vi.fn().mockResolvedValue(undefined) }))
vi.mock("@/lib/audit-log", () => ({
  AuditAction: { SETTINGS_UPDATED: "settings_updated" },
  logAudit: vi.fn(),
}))

import { generateMonthlyInvoices } from "@/lib/billing/generate-invoices"
import { calculateProratedAmount } from "@/lib/midtrans"
import { applyPaymentOutcome } from "@/lib/billing/payment-success"
import { MidtransProvider } from "@/lib/payment/midtrans"
import { findMatchingTld, getDomainPrice, checkDomainAvailability } from "@/lib/vercel-registrar"
import { isTenantLocked } from "@/lib/tenant-lock"
import { isFeatureEnabled } from "@/lib/tenant-plan"
import { cleanPrice } from "@/lib/plan-pricing"
import { reserveUserAiCredits, enforceUserAiCredits, getStorageQuota } from "@/lib/plan-enforcement"

describe("Batch 2 P0/P1 Billing, Payments & Plan Quota Hardening", () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv }
    mockIsEnterpriseTenant.mockResolvedValue(false)
    mockValidateLicense.mockResolvedValue({ valid: false })
    mockDb.workspacePlan.findMany.mockResolvedValue([])
    mockDb.accountPlan.findMany.mockResolvedValue([])
    mockDb.workspacePlan.findUnique.mockResolvedValue(null)
    mockDb.accountPlan.findUnique.mockResolvedValue(null)
    mockDb.paymentTransaction.findMany.mockResolvedValue([])
    mockDb.subscription.updateMany.mockResolvedValue({ count: 1 })
    mockDb.invoice.create.mockResolvedValue({ id: "inv_1" })
    mockDb.invoice.updateMany.mockResolvedValue({ count: 1 })
    mockDb.websiteTemplatePurchase.deleteMany.mockResolvedValue({ count: 1 })
    mockDb.storageAddon.deleteMany.mockResolvedValue({ count: 1 })
    mockDb.storageAddon.aggregate.mockResolvedValue({ _sum: { bytes: null } })
    mockDb.customPlanOverride.findUnique.mockResolvedValue(null)
    mockDb.media.aggregate.mockResolvedValue({ _sum: { size: 0, variantBytes: 0 } })
    mockDb.tenantMember.findFirst.mockResolvedValue(null)
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    vi.unstubAllGlobals()
  })

  describe("P0-14: unpaid renewal never advances period & includes 11% VAT; unpaid period gives 0 proration credit", () => {
    it("transitions expired paid subscription to past_due without advancing currentPeriodEnd and bills 11% VAT", async () => {
      const ended = new Date(Date.now() - 2 * 86_400_000)
      mockDb.subscription.findMany.mockResolvedValue([
        {
          id: "sub_paid_1",
          tenantId: "t1",
          userId: "u1",
          plan: "pro",
          status: "active",
          cancelAtPeriodEnd: false,
          billingInterval: "month",
          recurringAmount: 200_000,
          currentPeriodStart: new Date(ended.getTime() - 30 * 86_400_000),
          currentPeriodEnd: ended,
        },
      ])
      const txUpdateMany = vi.fn().mockResolvedValue({ count: 1 })
      const txInvoiceCreate = vi.fn().mockResolvedValue({ id: "inv_vat" })
      mockDb.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          subscription: { updateMany: txUpdateMany },
          invoice: { create: txInvoiceCreate },
        }),
      )

      const res = await generateMonthlyInvoices()
      expect(res.results.processed).toBe(1)
      expect(txUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "past_due",
          }),
        }),
      )
      // Must NOT advance currentPeriodStart or currentPeriodEnd before payment settles
      const updateData = txUpdateMany.mock.calls[0]?.[0]?.data as Record<string, unknown>
      expect(updateData).not.toHaveProperty("currentPeriodStart")
      expect(updateData).not.toHaveProperty("currentPeriodEnd")
      // 200_000 + 11% VAT = 222_000
      expect(txInvoiceCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ amount: 222_000, status: "pending" }),
        }),
      )
    })

    it("grants zero proration credit for past_due, unpaid, expired, or free periods", async () => {
      const start = new Date(Date.now() - 5 * 86_400_000)
      const end = new Date(Date.now() + 25 * 86_400_000)

      const pastDue = await calculateProratedAmount("pro", "enterprise", start, end, false, {
        subscriptionStatus: "past_due",
      })
      expect(pastDue.credit).toBe(0)
      expect(pastDue.amountDue).toBe(pastDue.fullPrice)

      const unpaid = await calculateProratedAmount("pro", "enterprise", start, end, false, {
        hasPaidCurrentPeriod: false,
      })
      expect(unpaid.credit).toBe(0)

      const expired = await calculateProratedAmount(
        "pro",
        "enterprise",
        new Date(Date.now() - 40 * 86_400_000),
        new Date(Date.now() - 2 * 86_400_000),
        false,
      )
      expect(expired.credit).toBe(0)
    })
  })

  describe("P0-15 & P0-16: fail-closed amount/currency check, fraud status, and refund/chargeback handling", () => {
    it("rejects transition to success when grossAmount is missing, mismatched, or currency is non-IDR", async () => {
      mockDb.paymentTransaction.findUnique.mockResolvedValue({
        id: "pt_1",
        orderId: "SUB-999",
        status: "pending",
        fulfillmentStatus: null,
        amount: 249_000,
        subscriptionId: "sub_1",
        rawResponse: {},
        subscription: { id: "sub_1", tenantId: "t1", plan: "free", status: "active" },
      })

      const missingAmount = await applyPaymentOutcome("SUB-999", "success", {})
      expect(missingAmount.applied).toBe(false)

      const mismatchAmount = await applyPaymentOutcome("SUB-999", "success", {
        grossAmount: 1000,
        currency: "IDR",
      })
      expect(mismatchAmount.applied).toBe(false)

      const badCurrency = await applyPaymentOutcome("SUB-999", "success", {
        grossAmount: 249_000,
        currency: "USD",
      })
      expect(badCurrency.applied).toBe(false)

      expect(mockDb.paymentTransaction.updateMany).not.toHaveBeenCalled()
    })

    it("maps Midtrans capture fail-closed (only accept->success) and splits refund/chargeback statuses", async () => {
      const provider = new MidtransProvider()
      const sign = (orderId: string, statusCode: string, gross: string) =>
        createHash("sha512").update(`${orderId}${statusCode}${gross}test-server-key`).digest("hex")

      const captureMissingFraud = await provider.verifyWebhook({
        headers: {},
        body: {
          order_id: "SUB-1",
          status_code: "200",
          gross_amount: "249000.00",
          currency: "IDR",
          transaction_status: "capture",
          transaction_time: "2026-12-15 10:00:00",
          signature_key: sign("SUB-1", "200", "249000.00"),
        },
      })
      expect(captureMissingFraud.valid).toBe(true)
      expect(captureMissingFraud.status).toBe("pending")
      expect(captureMissingFraud.transactionTime?.toISOString()).toBe("2026-12-15T03:00:00.000Z")

      const chargeback = await provider.verifyWebhook({
        headers: {},
        body: {
          order_id: "SUB-1",
          status_code: "200",
          gross_amount: "249000.00",
          currency: "IDR",
          transaction_status: "chargeback",
          signature_key: sign("SUB-1", "200", "249000.00"),
        },
      })
      expect(chargeback.status).toBe("chargeback")

      const refund = await provider.verifyWebhook({
        headers: {},
        body: {
          order_id: "TPL-1",
          status_code: "200",
          gross_amount: "150000.00",
          currency: "IDR",
          transaction_status: "refund",
          signature_key: sign("TPL-1", "200", "150000.00"),
        },
      })
      expect(refund.status).toBe("refunded")
    })

    it("processes chargeback on an already-success payment, revokes template purchase & flags needs_review", async () => {
      mockDb.paymentTransaction.findUnique.mockResolvedValue({
        id: "pt_tpl",
        orderId: "TPL-777",
        status: "success",
        fulfillmentStatus: "completed",
        amount: 150_000,
        invoiceId: "inv_777",
        subscriptionId: null,
        rawResponse: { tenantId: "t1", websiteTemplateId: "wt_1" },
        subscription: null,
      })
      const txDeleteTpl = vi.fn().mockResolvedValue({ count: 1 })
      const txUpdatePayment = vi.fn().mockResolvedValue({ count: 1 })
      const txUpdateInvoice = vi.fn().mockResolvedValue({ count: 1 })
      mockDb.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          paymentTransaction: { updateMany: txUpdatePayment },
          invoice: { updateMany: txUpdateInvoice },
          websiteTemplatePurchase: { deleteMany: txDeleteTpl },
          subscription: { updateMany: vi.fn() },
          tenant: { update: vi.fn() },
          storageAddon: { deleteMany: vi.fn() },
        }),
      )

      const res = await applyPaymentOutcome("TPL-777", "chargeback", { rawProviderPayload: { transaction_status: "chargeback" } })
      expect(res).toEqual({ applied: true, status: "chargeback" })
      expect(txUpdatePayment).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "chargeback", fulfillmentStatus: "needs_review" }),
        }),
      )
      expect(txDeleteTpl).toHaveBeenCalledWith({ where: { orderId: "TPL-777" } })
      expect(txUpdateInvoice).toHaveBeenCalledWith({ where: { id: "inv_777" }, data: { status: "refunded" } })
    })
  })

  describe("P0-17: Vercel Registrar TLD ordering, no silent $14 fallback & production credential guard", () => {
    it("matches multi-label Indonesian TLDs (.co.id, .my.id) before .id", () => {
      expect(findMatchingTld("bisnis.co.id")?.tld).toBe("co.id")
      expect(findMatchingTld("toko.my.id")?.tld).toBe("my.id")
      expect(findMatchingTld("papua.id")?.tld).toBe("id")
    })

    it("throws on Vercel Registrar API failure or missing price instead of silently billing $14", async () => {
      process.env.VERCEL_ACCESS_TOKEN = "live-vercel-token"
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429 }),
        ),
      )

      await expect(getDomainPrice("premium.ai")).rejects.toThrow(/Gagal mengambil harga resmi/i)

      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValueOnce(
          new Response(JSON.stringify({ period: 1 }), { status: 200 }),
        ),
      )
      await expect(getDomainPrice("premium.ai")).rejects.toThrow(/Harga registrar tidak valid/i)
    })

    it("fails closed in production when VERCEL_ACCESS_TOKEN is unset", async () => {
      ;(process.env as Record<string, string | undefined>).NODE_ENV = "production"
      delete process.env.VERCEL_ACCESS_TOKEN
      delete process.env.VERCEL_API_TOKEN

      await expect(checkDomainAvailability("example.com")).rejects.toThrow(/No credential configured/i)
      await expect(getDomainPrice("example.com")).rejects.toThrow(/No credential configured/i)
    })
  })

  describe("P0-18: tenant-lock NULLS FIRST & tenant-plan AI add-on matching", () => {
    it("uses nulls: 'last' ordering and locks past_due or non-active tenants", async () => {
      mockDb.tenant.findUnique.mockResolvedValue({ status: "active" })
      mockDb.subscription.findFirst.mockResolvedValue({
        status: "past_due",
        currentPeriodEnd: new Date(Date.now() - 86_400_000),
      })

      expect(await isTenantLocked("t1")).toBe(true)
      expect(mockDb.subscription.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: "t1", status: { in: ["active", "trialing", "past_due"] } },
          orderBy: [{ currentPeriodEnd: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        }),
      )

      mockDb.tenant.findUnique.mockResolvedValue({ status: "archived" })
      mockDb.subscription.findFirst.mockResolvedValue(null)
      expect(await isTenantLocked("t2")).toBe(true)
    })

    it("does not match email/domain/maintenance addons as ENABLE_AI", async () => {
      mockDb.subscription.findFirst.mockResolvedValue(null)
      mockDb.subscription.findMany.mockResolvedValue([
        { plan: "custom-email-addon", currentPeriodEnd: null },
        { plan: "domain-pro", currentPeriodEnd: null },
        { plan: "maintenance-pack", currentPeriodEnd: null },
      ])
      mockDb.addon.findMany.mockResolvedValue([
        { slug: "custom-email-addon", name: "Email SMTP Relay" },
        { slug: "domain-pro", name: "Domain Protection" },
        { slug: "maintenance-pack", name: "Maintenance Support" },
      ])
      mockDb.tenant.findUnique.mockResolvedValue({ plan: "free", status: "active" })

      expect(await isFeatureEnabled("t1", "ENABLE_AI")).toBe(false)
    })
  })

  describe("Plan enforcement & pricing integrity", () => {
    it("parses cleanPrice accurately without 100x decimal inflation or negative-to-positive coercion", () => {
      expect(cleanPrice("100000.00")).toBe(100_000)
      expect(cleanPrice("Rp 100.000")).toBe(100_000)
      expect(cleanPrice("Rp 1.250.000,00")).toBe(1_250_000)
      expect(cleanPrice("-50000")).toBe(0)
      expect(cleanPrice(-50000)).toBe(0)
    })

    it("rejects non-positive AI credit costs and computes accurate remaining balance", async () => {
      expect((await enforceUserAiCredits("u1", 0)).allowed).toBe(false)
      expect((await enforceUserAiCredits("u1", -10)).allowed).toBe(false)
      expect((await reserveUserAiCredits("u1", -5)).allowed).toBe(false)
      expect(mockDb.user.updateMany).not.toHaveBeenCalled()

      mockDb.user.findUnique.mockResolvedValue({
        role: "user",
        plan: "free",
        aiCreditsUsed: 3,
        aiCreditsExtra: 0,
      })
      mockDb.user.updateMany.mockResolvedValue({ count: 1 })
      const reserved = await reserveUserAiCredits("u1", 2)
      expect(reserved.allowed).toBe(true)
      // Free plan = 10, used 3 + 2 = 5 -> remaining MUST be 5 (not 10 - 2 = 8)
      expect(reserved.remaining).toBe(5)
    })

    it("keeps storage metered when storageConfig is an empty object {}", async () => {
      mockDb.tenant.findUnique.mockResolvedValue({ plan: "free", storageConfig: {} })
      const quota = await getStorageQuota("t1")
      expect(quota.limitBytes).not.toBeNull()
    })
  })
})
