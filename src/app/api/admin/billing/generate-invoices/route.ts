import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/database"
import { getDynamicWorkspacePrices, getDynamicAccountPrices, getSubscriptionCatalogPrice } from "@/lib/midtrans"
import { loadLegacyBillingTerms, resolveSubscriptionTerms } from "@/lib/billing/subscription-terms"
import { secureEquals } from "@/lib/secure-compare"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { generateMonthlyInvoices } from "@/lib/billing/generate-invoices"
import { logAudit } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"

const postWithAdminAuth = withAdminAuth(
  async (_request, _context, { session }) => {
    const rl = await rateLimit(`billing-generate-invoices:${session.user.id}`, {
      limit: 5,
      windowSeconds: 60,
    })
    if (!rl.success) {
      return apiError("rate_limited", {
        message: "Terlalu banyak permintaan siklus tagihan. Coba lagi dalam 1 menit.",
      })
    }

    const result = await generateMonthlyInvoices()
    logAudit({
      userId: session.user.id,
      action: "billing.invoices_generated",
      entity: "Invoice",
      data: {
        source: "admin_manual",
        processed: result.results.processed,
        skipped: result.results.skipped,
        failed: result.results.failed,
      },
    })
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    })
  },
  { allowRoles: ["finance"] },
)

/**
 * POST /api/admin/billing/generate-invoices
 * Generate monthly invoices for active subscriptions.
 *
 * Two legitimate callers, two auth paths:
 * - The production cron (docker/cron/crontab) sends `Authorization: Bearer <CRON_SECRET>`.
 * - The admin UI's "Jalankan Siklus Tagihan" button uses `withAdminAuth` (CSRF check +
 *   super_admin/finance RBAC + rate limit + audit log).
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<Record<string, string>> } = { params: Promise.resolve({}) },
) {
  try {
    const authHeader = request.headers.get("authorization")
    const cronSecret = process.env.CRON_SECRET
    const isCronCall = !!cronSecret && secureEquals(authHeader, `Bearer ${cronSecret}`)

    if (isCronCall) {
      return NextResponse.json(await generateMonthlyInvoices(), {
        headers: { "Cache-Control": "no-store" },
      })
    }

    return await postWithAdminAuth(request, context)
  } catch (error) {
    console.error("Error generating invoices:", error)
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    )
  }
}

/**
 * GET /api/admin/billing/generate-invoices
 * Preview what invoices will be generated.
 */
export const GET = withAdminAuth(async () => {
  const activeSubscriptions = await db.subscription.findMany({
    where: {
      status: "active",
      tenantSlugSnapshot: null,
      OR: [{ userId: { not: null } }, { tenantId: { not: null } }],
      NOT: {
        cancelAtPeriodEnd: true,
      },
    },
    include: {
      tenant: { select: { id: true, name: true, slug: true } },
      user: { select: { id: true, name: true, email: true } },
    },
  })

  const now = new Date()

  const [dynamicWorkspacePrices, dynamicAccountPrices, checkoutTerms] = await Promise.all([
    getDynamicWorkspacePrices({ includeInactive: true }),
    getDynamicAccountPrices({ includeInactive: true }),
    loadLegacyBillingTerms(activeSubscriptions),
  ])

  const preview = activeSubscriptions.map((sub) => {
    const isAccountPlan = !sub.tenantId
    const catalog = getSubscriptionCatalogPrice(sub.plan, isAccountPlan, dynamicWorkspacePrices, dynamicAccountPrices)
    const { amount, interval } = resolveSubscriptionTerms(sub, catalog, checkoutTerms)

    return {
      subscriptionId: sub.id,
      tenantName: sub.tenant?.name || "Account Plan",
      tenantSlug: sub.tenant?.slug || "account-plan",
      plan: sub.plan,
      currentPeriodEnd: sub.currentPeriodEnd,
      planPrice: amount,
      interval,
      needsBilling:
        amount > 0 && !!sub.currentPeriodEnd && sub.currentPeriodEnd <= now &&
        now.getTime() - sub.currentPeriodEnd.getTime() < 31 * 86_400_000,
      daysOverdue:
        sub.currentPeriodEnd
          ? Math.floor(
              (now.getTime() - new Date(sub.currentPeriodEnd).getTime()) /
                (1000 * 60 * 60 * 24)
            )
          : 0,
    }
  })

  const totalPendingInvoices = preview.filter((p) => p.needsBilling).length
  const totalRevenue = preview
    .filter((p) => p.needsBilling)
    .reduce((sum, p) => sum + p.planPrice, 0)

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
    }).format(price)
  }

  return NextResponse.json(
    {
      totalActiveSubscriptions: activeSubscriptions.length,
      totalPendingInvoices,
      totalRevenue,
      totalRevenueFormatted: formatPrice(totalRevenue),
      preview,
      timestamp: now.toISOString(),
    },
    {
      headers: { "Cache-Control": "no-store" },
    }
  )
}, { allowRoles: ["finance"] })
