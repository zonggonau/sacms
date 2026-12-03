"use server"

import { db } from "@/lib/database"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"

/**
 * Whether this workspace is covered by an Enterprise License — either its
 * own tenant-level license, or (the common case for the per-workspace
 * storage-allocation feature) the caller's account-level license. Used by
 * the subscriptions page to hide the workspace-plan picker tab (an
 * enterprise workspace isn't on a Free/Pro/Business tier, it's covered by
 * the account's license) while keeping Storage/Add-ons/AI-Credits visible.
 * Previously this always returned false unconditionally — a real bug that
 * meant the plan picker never actually hid for any enterprise workspace.
 */
export async function checkEnterpriseModeAction(tenantSlugOrId: string): Promise<boolean> {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id || !tenantSlugOrId) return false

    const tenant = await db.tenant.findFirst({
      where: { OR: [{ id: tenantSlugOrId }, { slug: tenantSlugOrId }] },
      select: { id: true },
    })
    if (!tenant) return false

    const { isEnterpriseTenant } = await import("@/lib/license")
    return await isEnterpriseTenant(tenant.id, session.user.id)
  } catch (err) {
    return false
  }
}

export async function getAccountPricingAction(planId: string) {
  try {
    const { getAccountPlan, getAiCreditPack } = await import("@/lib/pricing")

    // Check DB AiCreditPack first (supports both ai_pack_* and custom admin slugs)
    const dbPack = await getAiCreditPack(planId)
    if (dbPack) {
      if (!dbPack.isActive) return null
      return {
        id: dbPack.slug,
        name: dbPack.name,
        priceAmount: dbPack.price,
        yearlyPrice: dbPack.price,
        credits: dbPack.credits,
        isAiCredit: true,
        badge: dbPack.badge || undefined,
        description: dbPack.description || "",
        features: Array.isArray(dbPack.features) ? dbPack.features : [],
      }
    }

    if (planId.startsWith("ai_pack_")) {
      const { AI_CREDIT_PACKS } = await import("@/lib/constants/tenant-limits")
      const pack = AI_CREDIT_PACKS.find(p => p.id === planId)
      if (pack) {
        return {
          id: pack.id,
          name: pack.name,
          priceAmount: pack.price_idr,
          yearlyPrice: pack.price_idr,
          credits: pack.credits,
          isAiCredit: true,
          badge: pack.badge,
          description: pack.description,
          features: pack.features
        }
      }
    }

    const plan = await getAccountPlan(planId)
    if (plan?.isActive) {
      const { resolveYearlyPrice } = await import("@/lib/billing/plan-price")
      return {
        id: plan.slug,
        name: plan.name,
        description: plan.description || "",
        priceAmount: plan.price,
        yearlyPrice: resolveYearlyPrice(plan.price, plan.yearlyPrice),
        workspaces: plan.maxWorkspaces,
        features: Array.isArray(plan.features) ? plan.features : [],
      }
    }
    return null
  } catch (error) {
    console.error("Error fetching account pricing:", error)
    return null
  }
}

export async function getTransactionHistoryAction(page: number = 1, limit: number = 50) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) return { transactions: [], total: 0, page, totalPages: 1 }

    // Fetch user memberships to also get tenant subscriptions — only for
    // tenants this user can actually manage billing for. Without the role
    // filter, any invited member/editor/viewer of a workspace would see
    // that workspace's full payment history (order IDs, amounts, plan) on
    // their own personal billing page, which only the owner/admin should see.
    const memberships = await db.tenantMember.findMany({
      where: { userId: session.user.id, role: { in: ["owner", "admin"] } },
      select: { tenantId: true }
    })
    const tenantIds = memberships.map(m => m.tenantId).filter(Boolean) as string[]

    const subscriptions = await db.subscription.findMany({
      where: {
        OR: [
          { userId: session.user.id },
          ...(tenantIds.length > 0 ? [{ tenantId: { in: tenantIds } }] : [])
        ]
      },
      select: { id: true }
    })
    
    const subIds = subscriptions.map(s => s.id)

    const where = {
      OR: [
        ...(subIds.length > 0 ? [{ subscriptionId: { in: subIds } }] : []),
        { subscription: { userId: session.user.id } },
        ...(tenantIds.length > 0 ? [{ subscription: { tenantId: { in: tenantIds } } }] : [])
      ]
    }

    const skip = (page - 1) * limit

    // Unpaid orders past the payment window are expired before they are listed.
    await expireStalePendingPayments(where)

    const [transactions, total] = await Promise.all([
      db.paymentTransaction.findMany({
        where,
        include: {
          subscription: {
            select: {
              plan: true,
              status: true,
              tenantId: true,
              tenant: {
                select: {
                  name: true,
                  slug: true
                }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      db.paymentTransaction.count({ where }),
    ])

    // Each transaction is enriched with the real purchased item (addon id,
    // or the plan slug being bought) and its display name, resolved from
    // rawResponse rather than Subscription.plan — see resolvePurchaseLabel
    // for why: an addon/top-up never touches that field, and a plan's
    // CURRENT value can drift from what a given historical order actually
    // bought. Without this, every transaction on one subscription row
    // showed that subscription's current plan, and "Bayar Sekarang" on a
    // pending addon had no real id to resume checkout at.
    const { resolvePurchaseLabel } = await import("@/lib/billing/purchase-label")
    const enrichedTransactions = await Promise.all(
      transactions.map(async (t) => {
        const { purchasedId, purchasedLabel } = await resolvePurchaseLabel({
          orderId: t.orderId,
          rawResponse: t.rawResponse,
          fallbackPlanSlug: t.subscription?.plan || "unknown",
        })
        const raw = t.rawResponse as { redirectUrl?: unknown } | null
        return {
          ...t,
          purchasedId,
          purchasedLabel,
          // Midtrans payment page, for pending template orders (see the purchase route).
          payUrl: t.status === "pending" && typeof raw?.redirectUrl === "string" ? raw.redirectUrl : null,
          expiresAt: t.status === "pending" ? paymentDeadline(t.createdAt) : null,
        }
      })
    )

    return { transactions: enrichedTransactions, total, page, totalPages: Math.ceil(total / limit) }
  } catch (error) {
    console.error("Error fetching transactions:", error)
    return { transactions: [], total: 0, page, totalPages: 1 }
  }
}

import { getPaymentProvider } from "@/lib/payment"
import { expireStalePendingPayments } from "@/lib/billing/payment-expiry"
import { paymentDeadline } from "@/lib/billing/payment-window"
import { applyPaymentOutcome, isPaymentAwaitingFulfillment, paymentStatusForCheckout } from "@/lib/billing/payment-success"

export async function checkTransactionStatusAction(orderId: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) return { success: false, error: "Unauthorized" }

    const transaction = await db.paymentTransaction.findUnique({
      where: { orderId },
      include: { subscription: true }
    })

    if (!transaction || !transaction.subscription) {
      return { success: false, error: "Transaction not found" }
    }

    // Authorize by CURRENT standing, not by who happened to run the
    // original checkout: subscription.userId is set once at creation time
    // and goes stale after an ownership transfer or member offboarding.
    // A personal account-level subscription (tenantId null) has no
    // membership concept, so it stays creator-only.
    const sub = transaction.subscription
    const authorized = sub.tenantId === null
      ? sub.userId === session.user.id
      : session.user.role === "super_admin" ||
        (await db.tenantMember.findFirst({
          where: { tenantId: sub.tenantId, userId: session.user.id, role: { in: ["owner", "admin"] } },
          select: { id: true },
        })) !== null

    if (!authorized) {
      return { success: false, error: "Transaction not found" }
    }

    if (transaction.status === "success") {
      if (isPaymentAwaitingFulfillment(transaction)) {
        await applyPaymentOutcome(orderId, "success")
      }
      const payment = await db.paymentTransaction.findUniqueOrThrow({ where: { id: transaction.id } })
      return { success: true, status: paymentStatusForCheckout(payment) }
    }

    const provider = getPaymentProvider()
    const result = await provider.getTransactionStatus(orderId)

    if (result.status !== transaction.status) {
      if (result.status === "success") {
        await applyPaymentOutcome(orderId, "success", {
          paymentType: result.paymentType,
          transactionId: result.transactionId,
        })
      } else if (result.status === "failed" || result.status === "expired" || result.status === "cancelled") {
        await applyPaymentOutcome(orderId, "failed", {
          paymentType: result.paymentType,
          transactionId: result.transactionId,
        })
      } else {
        // Still pending on the provider's side — just mirror the raw status,
        // no fulfillment side effects yet.
        await db.paymentTransaction.updateMany({
          // A cancelled or expired order must not flip back to pending just because the gateway still shows pending.
          where: { id: transaction.id, status: { notIn: ["success", "failed", "cancelled", "expired"] } },
          data: { status: result.status, paymentType: result.paymentType, transactionId: result.transactionId },
        })
      }
    }

    const payment = await db.paymentTransaction.findUniqueOrThrow({ where: { id: transaction.id } })
    return { success: true, status: paymentStatusForCheckout(payment) }
  } catch (error: any) {
    console.error("Error checking transaction status:", error)
    return { success: false, error: error.message || "Failed to check status" }
  }
}
