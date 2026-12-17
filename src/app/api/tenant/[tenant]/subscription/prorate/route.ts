import { NextResponse } from "next/server"
import { z } from "zod"
import { db } from "@/lib/database"
import { calculateProratedAmount } from "@/lib/midtrans"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"

const ProrateBodySchema = z.object({
  newPlan: z.string().trim().min(1).max(60),
  interval: z.enum(["month", "year"]).optional().default("month"),
})

/** GET /api/tenant/[tenant]/subscription/prorate — current subscription + active addons. */
export const GET = withStaffAuth(
  async (_request, _context, { access }) => {
    const [tenant, subscription] = await Promise.all([
      db.tenant.findUnique({ where: { id: access.tenantId }, select: { plan: true } }),
      db.subscription.findFirst({ where: { tenantId: access.tenantId }, orderBy: { createdAt: "desc" } }),
    ])

    const planSubscription = tenant
      ? await db.subscription.findFirst({
          where: { tenantId: access.tenantId, plan: tenant.plan },
          orderBy: { createdAt: "desc" },
        })
      : subscription

    const addonTransactions = await db.paymentTransaction.findMany({
      where: {
        orderId: { startsWith: "ADD-" },
        status: "success",
        subscription: { tenantId: access.tenantId },
      },
      select: { rawResponse: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    })
    const activeAddons = Array.from(
      new Set(addonTransactions.map((t) => (t.rawResponse as { addonId?: string } | null)?.addonId).filter(Boolean)),
    )

    return NextResponse.json(
      {
        subscription: planSubscription || { plan: "free", status: "active", currentPeriodEnd: null },
        activeAddons,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)

/** POST /api/tenant/[tenant]/subscription/prorate — prorated cost for an upgrade. */
export const POST = withStaffAuth(
  async (request, _context, { access }) => {
    const body = await readJson(request, ProrateBodySchema)
    if (!body.ok) return body.response
    const { newPlan, interval } = body.data

    const { getWorkspacePlans } = await import("@/lib/pricing")
    const validSlugs = (await getWorkspacePlans({ includeInactive: true })).map((p) => p.slug)
    if (!validSlugs.includes(newPlan)) {
      return apiError("validation", { message: "Invalid plan" })
    }

    const subscription = await db.subscription.findFirst({
      where: { tenantId: access.tenantId, plan: access.tenant.plan, status: { not: "archived" } },
      orderBy: { createdAt: "desc" },
    })
    if (!subscription) return apiError("not_found", { message: "No active subscription found" })

    const proration = await calculateProratedAmount(
      subscription.plan,
      newPlan,
      subscription.status === "active" ? subscription.currentPeriodStart : null,
      subscription.status === "active" ? subscription.currentPeriodEnd : null,
      false,
      {
        currentBillingInterval: subscription.billingInterval,
        currentRecurringAmount: subscription.recurringAmount,
        newInterval: interval,
      },
    )

    const formatPrice = (price: number) =>
      new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(price)

    const { getDynamicWorkspacePrices } = await import("@/lib/midtrans")
    const dynamicPrices = await getDynamicWorkspacePrices()

    return NextResponse.json(
      {
        currentPlan: subscription.plan,
        newPlan,
        canUpgrade: proration.amountDue > 0,
        fullPrice: proration.fullPrice,
        fullPriceFormatted: formatPrice(proration.fullPrice),
        proratedPrice: proration.proratedPrice,
        proratedPriceFormatted: formatPrice(proration.proratedPrice),
        daysRemaining: proration.daysRemaining,
        totalDays: proration.totalDays,
        percentageUsed: Math.round(proration.percentageUsed * 100),
        credit: proration.credit,
        creditFormatted: formatPrice(proration.credit),
        amountDue: proration.amountDue,
        amountDueFormatted: formatPrice(proration.amountDue),
        currentPeriodStart: subscription.currentPeriodStart,
        currentPeriodEnd: subscription.currentPeriodEnd,
        isUpgrade: (dynamicPrices[newPlan]?.monthly || 0) > (dynamicPrices[subscription.plan]?.monthly || 0),
        isDowngrade: proration.isDowngrade,
        isActive: subscription.status === "active",
        message:
          proration.amountDue === 0
            ? "No payment required - credit covers the upgrade"
            : proration.amountDue < proration.fullPrice
              ? `You'll only pay ${formatPrice(proration.amountDue)} (credit applied: ${formatPrice(proration.credit)})`
              : `Upgrade to ${newPlan} for ${formatPrice(proration.fullPrice)}`,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)
