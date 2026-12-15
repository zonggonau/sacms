import { db, type Prisma } from "@/lib/database"
import { fulfillAddonOrder, mergeProviderResponse } from "./addon-fulfillment"
import { triggerWebhooks } from "@/lib/webhooks"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { advanceBillingPeriod } from "./plan-price"
import { AI_CREDIT_PACKS } from "@/lib/constants/tenant-limits"
import { WEBSITE_TEMPLATE_ORDER_PREFIX } from "./website-template-access"

import { PLAN_HIERARCHY } from "@/lib/plan-enforcement"

export type PaymentOutcome = "success" | "failed" | "refunded" | "chargeback"

export interface ApplyPaymentOutcomeOptions {
  rawProviderPayload?: unknown
  paymentType?: string | null
  paymentMethod?: string | null
  transactionId?: string | null
  transactionTime?: Date | null
  fraudStatus?: string | null
  grossAmount?: number | null
  currency?: string | null
}

export interface ApplyPaymentOutcomeResult {
  applied: boolean
  alreadyProcessed?: boolean
  status?: PaymentOutcome
}

type PaymentRow = Prisma.PaymentTransactionGetPayload<{ include: { subscription: true } }>
type PaymentForDisplay = { status: string; fulfillmentStatus?: string | null }

const DOMAIN_REVIEW_TIMEOUT_MS = 5 * 60_000

export function isPaymentAwaitingFulfillment(payment: PaymentForDisplay): boolean {
  return payment.status === "success" && ["pending", "processing", "registered"].includes(payment.fulfillmentStatus ?? "")
}

/** Existing polling clients continue polling until purchased benefits are active. */
export function paymentStatusForCheckout(payment: PaymentForDisplay): string {
  if (payment.status === "success" && payment.fulfillmentStatus === "needs_review") return "needs_review"
  return isPaymentAwaitingFulfillment(payment) ? "pending" : payment.status
}

function rawCheckout(payment: PaymentRow): Record<string, any> {
  const value = payment.rawResponse
  return value && typeof value === "object" && !Array.isArray(value) ? value : {}
}

function providerMetadata(payment: PaymentRow, opts: ApplyPaymentOutcomeOptions): Prisma.PaymentTransactionUpdateManyMutationInput {
  return {
    paymentType: opts.paymentType,
    paymentMethod: opts.paymentMethod,
    transactionId: opts.transactionId,
    transactionTime: opts.transactionTime,
    fraudStatus: opts.fraudStatus,
    ...(opts.rawProviderPayload !== undefined
      ? { rawResponse: mergeProviderResponse(payment.rawResponse, opts.rawProviderPayload) as Prisma.InputJsonValue }
      : {}),
  }
}

function notifyPayment(payment: PaymentRow, outcome: PaymentOutcome, plan?: string) {
  const { orderId, subscription } = payment
  const tenantId = subscription?.tenantId ?? rawCheckout(payment).tenantId
  const webhookEvent =
    outcome === "success"
      ? "payment.completed"
      : outcome === "refunded"
        ? "payment.refunded"
        : outcome === "chargeback"
          ? "payment.chargeback"
          : "payment.failed"
  if (tenantId) {
    triggerWebhooks(tenantId, webhookEvent, {
      orderId,
      amount: payment.amount,
      ...(outcome === "success" ? { plan } : { reason: outcome }),
    }).catch(() => {})
  }
  logAudit({
    tenantId: tenantId || undefined,
    userId: subscription?.userId ?? undefined,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "PaymentTransaction",
    entityId: payment.id,
    data: { orderId, newStatus: outcome, ...(plan && { plan }) },
  })
}

/**
 * Record the provider outcome independently of fulfillment. Local grants,
 * invoices, and their completion marker commit in one database transaction,
 * so a retry after partial failure can safely pick up a confirmed payment.
 */
export async function applyPaymentOutcome(
  orderId: string,
  outcome: PaymentOutcome,
  opts: ApplyPaymentOutcomeOptions = {},
): Promise<ApplyPaymentOutcomeResult> {
  const existing = await db.paymentTransaction.findUnique({ where: { orderId }, include: { subscription: true } })
  if (!existing) return { applied: false }

  if (outcome === "failed") {
    const applied = await db.$transaction(async (tx) => {
      const claimed = await tx.paymentTransaction.updateMany({
        where: { id: existing.id, status: { notIn: ["success", "failed"] } },
        data: { ...providerMetadata(existing, opts), status: "failed" },
      })
      if (!claimed.count) return false
      // An unsuccessful checkout has no bearing on an already-paid plan.
      if (existing.subscriptionId) {
        await tx.invoice.create({
          data: {
            subscriptionId: existing.subscriptionId,
            amount: existing.amount,
            currency: "IDR",
            status: "failed",
          },
        })
      }
      return true
    })
    if (applied) notifyPayment(existing, "failed")
    return applied ? { applied, status: "failed" } : { applied, alreadyProcessed: true }
  }

  if (outcome === "refunded" || outcome === "chargeback") {
    if (existing.status === outcome) {
      return { applied: false, alreadyProcessed: true, status: outcome }
    }
    const raw = rawCheckout(existing)
    const applied = await db.$transaction(async (tx) => {
      const claimed = await tx.paymentTransaction.updateMany({
        where: { id: existing.id, status: { not: outcome } },
        data: {
          ...providerMetadata(existing, opts),
          status: outcome,
          fulfillmentStatus: "needs_review",
        },
      })
      if (!claimed.count) return false

      if (existing.invoiceId) {
        await tx.invoice
          .updateMany?.({ where: { id: existing.invoiceId }, data: { status: "refunded" } })
          .catch(() => {})
      }

      // Revoke or freeze reversible entitlements immediately so refunded/chargebacked
      // customers do not retain unpaid access while finance reconciles.
      if (orderId.startsWith(WEBSITE_TEMPLATE_ORDER_PREFIX)) {
        await tx.websiteTemplatePurchase?.deleteMany?.({ where: { orderId } }).catch(() => {})
      } else if (existing.subscriptionId && (orderId.startsWith("SUB") || orderId.startsWith("ACC"))) {
        const nextSubStatus = outcome === "chargeback" ? "suspended" : "cancelled"
        await tx.subscription.updateMany({
          where: { id: existing.subscriptionId, status: { not: "archived" } },
          data: { status: nextSubStatus },
        })
        if (orderId.startsWith("SUB") && existing.subscription?.tenantId) {
          await tx.tenant
            .update({
              where: { id: existing.subscription.tenantId },
              data: { hostingStatus: "suspended" },
            })
            .catch(() => {})
        }
      } else if (orderId.startsWith("ADD") && existing.subscription?.tenantId) {
        await tx.storageAddon?.deleteMany?.({ where: { orderId } }).catch(() => {})
      }

      return true
    })

    if (applied) {
      console.warn(
        `[payment] ${outcome.toUpperCase()} recorded for order ${orderId} (amount=${existing.amount}, tenant=${existing.subscription?.tenantId ?? raw.tenantId ?? "n/a"}) — flagged needs_review.`,
      )
      notifyPayment(existing, outcome)
    }
    return applied ? { applied: true, status: outcome } : { applied: false, alreadyProcessed: true, status: outcome }
  }

  if (existing.status === "failed" || existing.status === "refunded" || existing.status === "chargeback") {
    return { applied: false, alreadyProcessed: true, status: existing.status as PaymentOutcome }
  }

  // Fail-closed amount & currency verification whenever transitioning a payment into "success".
  // Already-"success" rows undergoing fulfillment retry (retryPendingPaymentFulfillments) were
  // already verified when they first entered "success".
  if (existing.status !== "success") {
    if (typeof opts.grossAmount !== "number" || !Number.isFinite(opts.grossAmount)) {
      console.error(`[payment] Rejecting payment ${orderId}: missing gross_amount from payment provider`)
      return { applied: false }
    }
    if (Math.abs(opts.grossAmount - existing.amount) > 1) {
      console.error(
        `[payment] Rejecting payment ${orderId}: gross_amount mismatch (provider=${opts.grossAmount}, expected=${existing.amount})`,
      )
      return { applied: false }
    }
    if (!opts.currency || opts.currency.toUpperCase() !== "IDR") {
      console.error(`[payment] Rejecting payment ${orderId}: missing or unexpected currency ${opts.currency ?? "(empty)"}`)
      return { applied: false }
    }
  }

  let confirmed: PaymentRow | null = existing
  if (existing.status !== "success") {
    await db.paymentTransaction.updateMany({
      where: { id: existing.id, status: { notIn: ["success", "failed"] } },
      data: { ...providerMetadata(existing, opts), status: "success", fulfillmentStatus: "pending" },
    })
    confirmed = await db.paymentTransaction.findUnique({ where: { id: existing.id }, include: { subscription: true } })
  }
  if (!confirmed || confirmed.status !== "success") {
    return { applied: false, alreadyProcessed: true }
  }
  // Null denotes a terminal payment from before fulfillment tracking.
  if (!isPaymentAwaitingFulfillment(confirmed)) {
    return { applied: false, alreadyProcessed: true, status: "success" }
  }

  const isDomain = orderId.startsWith("DOM-")
  if (isDomain && !(await registerPaidDomain(confirmed))) {
    return { applied: false, alreadyProcessed: true, status: "success" }
  }

  const fulfillment = await db.$transaction(async (tx) => {
    const claimed = await tx.paymentTransaction.updateMany({
      where: {
        id: confirmed.id,
        status: "success",
        fulfillmentStatus: isDomain ? "registered" : "pending",
      },
      data: { fulfillmentStatus: "completed" },
    })
    if (!claimed.count) return null

    const domain = isDomain ? await attachRegisteredDomain(tx, confirmed) : undefined
    const plan = isDomain ? undefined : await grantLocalBenefits(tx, confirmed)
    const isTemplate = orderId.startsWith(WEBSITE_TEMPLATE_ORDER_PREFIX)
    const requiresReview = !isDomain && (!!confirmed.subscriptionId || isTemplate) && !plan
    let invoiceId = confirmed.invoiceId
    if (invoiceId) {
      await tx.invoice.update({ where: { id: invoiceId }, data: { status: "paid", paidAt: new Date() } })
    } else if (confirmed.subscriptionId) {
      const invoice = await tx.invoice.create({
        data: {
          subscriptionId: confirmed.subscriptionId,
          amount: confirmed.amount,
          currency: "IDR",
          status: "paid",
          paidAt: new Date(),
          midtransInvoiceId: orderId,
        },
      })
      invoiceId = invoice.id
    }
    if (invoiceId && invoiceId !== confirmed.invoiceId) {
      await tx.paymentTransaction.update({ where: { id: confirmed.id }, data: { invoiceId } })
    }
    if (requiresReview) {
      await tx.paymentTransaction.update({ where: { id: confirmed.id }, data: { fulfillmentStatus: "needs_review" } })
    }
    return { plan, domain, requiresReview }
  })
  if (!fulfillment) return { applied: false, alreadyProcessed: true, status: "success" }

  if (fulfillment.domain) {
    const { name, slug } = fulfillment.domain
    const { getRedis } = await import("@/lib/redis")
    await getRedis()?.set(`domain:${name}`, slug).catch((error) => console.warn("[payment] Domain cache update failed:", error))
  }
  if (!fulfillment.requiresReview) notifyPayment(confirmed, "success", fulfillment.plan)
  return { applied: true, status: "success" }
}

/**
 * Records the paid, permanent right for the workspace to apply the template.
 * Returns undefined (payment flagged needs_review) when it already owned it,
 * e.g. paid twice from two tabs, or the template was deleted before payment.
 */
async function grantWebsiteTemplate(tx: Prisma.TransactionClient, payment: PaymentRow) {
  const raw = rawCheckout(payment)
  const tenantId = typeof raw.tenantId === "string" ? raw.tenantId : null
  const websiteTemplateId = typeof raw.websiteTemplateId === "string" ? raw.websiteTemplateId : null
  if (!tenantId || !websiteTemplateId) return
  const [tenant, template, owned] = await Promise.all([
    tx.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }),
    tx.websiteTemplate.findUnique({ where: { id: websiteTemplateId }, select: { id: true, deletedAt: true } }),
    tx.websiteTemplatePurchase.findUnique({ where: { tenantId_websiteTemplateId: { tenantId, websiteTemplateId } }, select: { id: true } }),
  ])
  if (!tenant || !template || template.deletedAt || owned) return
  await tx.websiteTemplatePurchase.create({ data: { tenantId, websiteTemplateId, orderId: payment.orderId, amount: payment.amount } })
  return "website-template"
}

function planRank(planSlug: string): number {
  const idx = (PLAN_HIERARCHY as readonly string[]).indexOf(String(planSlug || "").toLowerCase())
  return idx === -1 ? -1 : idx
}

async function grantLocalBenefits(tx: Prisma.TransactionClient, payment: PaymentRow) {
  const { orderId, subscription: sub } = payment
  if (orderId.startsWith(WEBSITE_TEMPLATE_ORDER_PREFIX)) return grantWebsiteTemplate(tx, payment)
  if (!sub || sub.status === "archived") return
  const raw = rawCheckout(payment)
  if (orderId.startsWith("SUB") || orderId.startsWith("ACC")) {
    const isWorkspace = orderId.startsWith("SUB")
    const plan = typeof raw.intendedPlan === "string" ? raw.intendedPlan : sub.plan
    const interval = raw.intendedInterval === "year" ? "year" : "month"
    const recurringAmount = typeof raw.intendedRecurringAmount === "number" &&
      Number.isFinite(raw.intendedRecurringAmount) && raw.intendedRecurringAmount >= 0
      ? raw.intendedRecurringAmount : null
    const now = new Date()

    // Guard against a stale late-paid checkout downgrading a newer active higher tier.
    const currentRank = planRank(sub.plan)
    const nextRank = planRank(plan)
    const activePeriodValid = sub.status === "active" && !!sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > now
    const subUpdatedAfterCheckout =
      !!sub.updatedAt && !!payment.createdAt && new Date(sub.updatedAt).getTime() > new Date(payment.createdAt).getTime()
    if (activePeriodValid && subUpdatedAfterCheckout && currentRank >= 0 && nextRank >= 0 && nextRank < currentRank) {
      console.warn(
        `[payment] Refusing late checkout ${orderId} downgrade from active '${sub.plan}' to '${plan}' — flagging needs_review.`,
      )
      return undefined
    }

    const periodStart =
      sub.status === "past_due" && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > new Date(now.getTime() - 31 * 86_400_000)
        ? new Date(sub.currentPeriodEnd)
        : now
    const periodEnd = advanceBillingPeriod(periodStart, interval)
    const updated = await tx.subscription.updateMany({
      where: {
        id: sub.id,
        status: { not: "archived" },
        ...(isWorkspace
          ? { tenant: { status: { not: "deleting" } } }
          : { userId: { not: null }, tenantId: null, tenantSlugSnapshot: null }),
      },
      data: {
        status: "active",
        plan,
        billingInterval: interval,
        recurringAmount,
        cancelAtPeriodEnd: false,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      },
    })
    if (!updated.count) return
    if (isWorkspace && sub.tenantId) {
      const existingTenant = await tx.tenant.findUnique({
        where: { id: sub.tenantId },
        select: { hostingExpiresAt: true },
      })
      // Never shorten an existing longer annual hosting expiry on a shorter monthly renewal.
      const effectiveHostingExpiry =
        existingTenant?.hostingExpiresAt && existingTenant.hostingExpiresAt > periodEnd
          ? existingTenant.hostingExpiresAt
          : periodEnd
      await tx.tenant.update({
        where: { id: sub.tenantId },
        data: { plan, hostingStatus: "active", hostingExpiresAt: effectiveHostingExpiry },
      })
    } else if (!isWorkspace && sub.userId) {
      await tx.user.update({ where: { id: sub.userId }, data: { plan } })
    }
    return plan
  }

  if (orderId.startsWith("AIC")) {
    if (!sub.userId) return
    const credits = Number(raw.credits || 0) || AI_CREDIT_PACKS.find((pack) => pack.id === raw.addonId)?.credits || 0
    if (credits <= 0) return undefined
    await tx.user.update({ where: { id: sub.userId }, data: { aiCreditsExtra: { increment: credits } } })
    await tx.aiQuotaLedger.create({
      data: { userId: sub.userId, action: "topup_credits", credits, tokens: credits * 1000, model: "topup_pack" },
    })
    return sub.plan
  }

  if (!orderId.startsWith("ADD")) return sub.plan
  if (!sub.tenantId) return
  const tenantId = sub.tenantId
  const addonId = raw.addonId
  if (addonId === "topup_ai_500k" || addonId === "topup_ai_2m") {
    await tx.tenant.update({
      where: { id: tenantId },
      data: { aiCreditsExtra: { increment: addonId === "topup_ai_2m" ? 2_000_000 : 500_000 } },
    })
    return sub.plan
  } else if (await fulfillAddonOrder({ tenantId, orderId, raw, client: tx })) {
    return sub.plan
  } else if (addonId === "topup_api_500k") {
    await tx.tenant.update({ where: { id: tenantId }, data: { apiCallsExtra: { increment: 500_000 } } })
    return sub.plan
  } else if (addonId === "hosting_annual_1yr" || addonId === "hosting_bundle_domain_1yr") {
    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    await tx.tenant.update({ where: { id: tenantId }, data: { hostingStatus: "active", hostingExpiresAt: expiresAt } })
    for (const [name, value] of [["hostingStatus", "active"], ["hostingExpiresAt", expiresAt.toISOString()]]) {
      const key = `${tenantId}_${name}`
      await tx.setting.upsert({ where: { key }, update: { value }, create: { tenantId, key, value } })
    }
    return sub.plan
  }
  // Unrecognized/unimplemented custom add-on — flag needs_review instead of silently completing!
  console.warn(`[payment] Unhandled add-on '${String(addonId)}' on order ${orderId} — flagging needs_review.`)
  return undefined
}

/**
 * Registrar purchases are an external side effect. A committed claim prevents
 * retries from submitting them twice. Ambiguous outcomes need reconciliation
 * with the registrar, whereas a recorded registration can finish locally.
 */
async function registerPaidDomain(payment: PaymentRow): Promise<boolean> {
  if (payment.fulfillmentStatus === "registered") return true
  if (payment.fulfillmentStatus === "processing") {
    const staleBefore = new Date(Date.now() - DOMAIN_REVIEW_TIMEOUT_MS)
    await db.paymentTransaction.updateMany({
      where: { id: payment.id, fulfillmentStatus: "processing", updatedAt: { lte: staleBefore } },
      data: { fulfillmentStatus: "needs_review" },
    })
    return false
  }

  const claimed = await db.paymentTransaction.updateMany({
    where: { id: payment.id, fulfillmentStatus: "pending" },
    data: { fulfillmentStatus: "processing" },
  })
  if (!claimed.count) return false

  const raw = rawCheckout(payment)
  let registered = false
  try {
    if (!raw.tenantId || !raw.domainName) throw new Error("Missing domain checkout details")
    const workspace = await db.tenant.findFirst({
      where: { id: raw.tenantId, status: { not: "deleting" } },
      select: { id: true },
    })
    if (!workspace) throw new Error("Workspace no longer available for domain registration")
    const { purchaseDomain } = await import("@/lib/vercel-registrar")
    const result = await purchaseDomain(raw.domainName, {
      expectedPrice: raw.expectedPriceUsd || 14,
      years: raw.periodYears || 1,
      autoRenew: false,
      contactInformation: raw.contactInformation || {
        firstName: "Tenant",
        lastName: "Owner",
        address1: "Jakarta",
        city: "Jakarta",
        state: "DKI Jakarta",
        postalCode: "10000",
        country: "ID",
        phone: "+62.812000000",
        email: "domain@sacms.local",
      },
    })
    registered = result.success
  } catch (error) {
    console.error("[payment] Registrar request did not complete:", error)
  }

  await db.paymentTransaction.updateMany({
    where: { id: payment.id, fulfillmentStatus: { in: ["processing", "needs_review"] } },
    data: { fulfillmentStatus: registered ? "registered" : "needs_review" },
  })
  if (!registered) console.warn(`[payment] Domain order ${payment.orderId} needs registrar reconciliation.`)
  return registered
}

async function attachRegisteredDomain(tx: Prisma.TransactionClient, payment: PaymentRow) {
  const { tenantId, domainName } = rawCheckout(payment)
  const currentCount = await tx.customDomain.count({ where: { tenantId } })
  const domain = await tx.customDomain.upsert({
    where: { domain: domainName },
    create: { tenantId, domain: domainName, status: "verified", verifiedAt: new Date(), isPrimary: currentCount === 0 },
    update: {},
  })
  if (domain.tenantId !== tenantId) throw new Error("Domain belongs to another workspace")
  if (domain.status !== "verified") {
    await tx.customDomain.update({ where: { id: domain.id }, data: { status: "verified", verifiedAt: new Date() } })
  }
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { slug: true } })
  return { name: domainName, slug: tenant.slug }
}

export async function retryPendingPaymentFulfillments() {
  const jobs = await db.paymentTransaction.findMany({
    where: {
      status: "success",
      OR: [
        { fulfillmentStatus: { in: ["pending", "registered"] } },
        { fulfillmentStatus: "processing", updatedAt: { lte: new Date(Date.now() - DOMAIN_REVIEW_TIMEOUT_MS) } },
      ],
    },
    select: { orderId: true },
    orderBy: { updatedAt: "asc" },
    take: 25,
  })
  let completed = 0
  let failed = 0
  for (const { orderId } of jobs) {
    try {
      const result = await applyPaymentOutcome(orderId, "success")
      if (result.applied) completed++
    } catch (error) {
      failed++
      console.error(`[payment] Fulfillment retry failed for ${orderId}:`, error)
      await db.paymentTransaction.updateMany({
        where: { orderId, fulfillmentStatus: { in: ["pending", "registered"] } },
        data: { updatedAt: new Date() },
      }).catch(() => {})
    }
  }
  return { scanned: jobs.length, completed, failed }
}
