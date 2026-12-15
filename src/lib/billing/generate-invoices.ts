import { db } from "@/lib/database"
import { getDynamicWorkspacePrices, getDynamicAccountPrices, getSubscriptionCatalogPrice } from "@/lib/midtrans"
import { advanceBillingPeriod } from "./plan-price"
import { loadLegacyBillingTerms, resolveSubscriptionTerms } from "./subscription-terms"

export async function generateMonthlyInvoices() {
  const now = new Date()

  // 1. Finalize subscriptions scheduled to cancel at period end once their paid term has ended.
  await db.subscription
    .updateMany({
      where: {
        status: "active",
        cancelAtPeriodEnd: true,
        currentPeriodEnd: { lte: now },
      },
      data: { status: "cancelled" },
    })
    .catch((err) => console.error("[billing] Failed to finalize cancelAtPeriodEnd subscriptions:", err))

  // 2. Expire past_due subscriptions whose unpaid renewal is > 30 days overdue.
  const overdueCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  await db.subscription
    .updateMany({
      where: {
        status: "past_due",
        currentPeriodEnd: { lte: overdueCutoff },
      },
      data: { status: "expired" },
    })
    .catch((err) => console.error("[billing] Failed to expire overdue past_due subscriptions:", err))

  // 3. Get all active non-cancelling subscriptions whose period may need renewal invoicing.
  const activeSubscriptions = await db.subscription.findMany({
    where: {
      status: "active",
      tenantSlugSnapshot: null,
      OR: [{ userId: { not: null } }, { tenantId: { not: null } }],
      NOT: {
        cancelAtPeriodEnd: true,
      },
    },
  })

  const results = {
    processed: 0,
    skipped: 0,
    failed: 0,
    invoices: [] as Array<{
      subscriptionId: string
      tenantId: string | null
      amount: number
      status: string
      error?: string
    }>,
  }

  const [dynamicWorkspacePrices, dynamicAccountPrices, checkoutTerms] = await Promise.all([
    getDynamicWorkspacePrices({ includeInactive: true }),
    getDynamicAccountPrices({ includeInactive: true }),
    loadLegacyBillingTerms(activeSubscriptions),
  ])

  for (const subscription of activeSubscriptions) {
    try {
      if (!subscription.currentPeriodEnd) {
        results.skipped++
        results.invoices.push({
          subscriptionId: subscription.id,
          tenantId: subscription.tenantId,
          amount: 0,
          status: "skipped",
          error: "No billing period end date",
        })
        continue
      }

      const periodEnd = new Date(subscription.currentPeriodEnd)

      if (periodEnd > now) {
        results.skipped++
        results.invoices.push({
          subscriptionId: subscription.id,
          tenantId: subscription.tenantId,
          amount: 0,
          status: "skipped",
          error: "Billing period not yet ended",
        })
        continue
      }

      const daysOverdue = Math.floor(
        (now.getTime() - periodEnd.getTime()) / (1000 * 60 * 60 * 24),
      )

      if (daysOverdue > 30) {
        await db.subscription
          .updateMany({
            where: { id: subscription.id, status: "active", currentPeriodEnd: periodEnd },
            data: { status: "expired" },
          })
          .catch(() => {})
        results.skipped++
        results.invoices.push({
          subscriptionId: subscription.id,
          tenantId: subscription.tenantId,
          amount: 0,
          status: "skipped",
          error: "Billing overdue by more than 30 days (marked expired)",
        })
        continue
      }

      const catalog = getSubscriptionCatalogPrice(
        subscription.plan,
        !subscription.tenantId,
        dynamicWorkspacePrices,
        dynamicAccountPrices,
      )
      const { interval, amount } = resolveSubscriptionTerms(subscription, catalog, checkoutTerms)

      // Zero-priced subscriptions (free/comped) can safely roll their period forward with no invoice.
      if (amount === 0) {
        const newPeriodEnd = advanceBillingPeriod(periodEnd, interval)
        await db.subscription.updateMany({
          where: { id: subscription.id, status: "active", cancelAtPeriodEnd: false, currentPeriodEnd: periodEnd },
          data: {
            currentPeriodStart: periodEnd,
            currentPeriodEnd: newPeriodEnd,
            billingInterval: interval,
          },
        })
        results.skipped++
        results.invoices.push({
          subscriptionId: subscription.id,
          tenantId: subscription.tenantId,
          amount: 0,
          status: "skipped",
          error: "Zero-priced period extended",
        })
        continue
      }

      // Paid renewal: NEVER advance currentPeriodStart/End until payment actually settles!
      // Transition status atomically active -> past_due and emit one VAT-inclusive (PPN 11%) pending invoice.
      const vatAmount = Math.round(amount * 0.11)
      const totalInvoiceAmount = amount + vatAmount

      const invoiced = await db.$transaction(async (tx) => {
        const claimed = await tx.subscription.updateMany({
          where: { id: subscription.id, status: "active", cancelAtPeriodEnd: false, currentPeriodEnd: periodEnd },
          data: {
            status: "past_due",
            billingInterval: interval,
            recurringAmount: amount,
          },
        })
        if (claimed.count === 0) return false
        await tx.invoice.create({
          data: {
            subscriptionId: subscription.id,
            amount: totalInvoiceAmount,
            currency: "IDR",
            status: "pending",
            createdAt: now,
          },
        })
        return true
      })
      if (!invoiced) {
        results.skipped++
        continue
      }

      results.processed++
      results.invoices.push({
        subscriptionId: subscription.id,
        tenantId: subscription.tenantId,
        amount: totalInvoiceAmount,
        status: "created",
      })
    } catch (error) {
      console.error(`Error processing subscription ${subscription.id}:`, error)
      results.failed++
      results.invoices.push({
        subscriptionId: subscription.id,
        tenantId: subscription.tenantId,
        amount: 0,
        status: "failed",
        error: error instanceof Error ? error.message : "Unknown error",
      })
    }
  }

  return {
    success: true,
    results,
    message: `Processed ${results.processed} subscriptions, skipped ${results.skipped}, failed ${results.failed}`,
  }
}
