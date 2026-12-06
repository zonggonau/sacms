import { NextResponse } from "next/server"
import { z } from "zod"
import { db } from "@/lib/database"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit } from "@/lib/audit-log"

const CancelBodySchema = z.object({
  cancelAtPeriodEnd: z.boolean().optional().default(true),
})

/** Resolve the workspace's owning account — see createTenantAction/
 *  api/tenants POST for why this is the same `freeWorkspaceUsed` lifetime
 *  flag, not derived from the tenant's current plan. */
async function getFreeWorkspaceUsedOwnerId(tenantId: string): Promise<string | null> {
  const owner = await db.tenantMember.findFirst({
    where: { tenantId, role: "owner" },
    select: { userId: true },
  })
  return owner?.userId ?? null
}

/** POST /api/tenant/[tenant]/subscription/cancel — cancel a paid subscription (admin/owner). */
export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const rl = await rateLimit(`tenant-sub-cancel:${access.tenantId}:${session.user.id}`, {
      limit: 5,
      windowSeconds: 60,
    })
    if (!rl.success) {
      return apiError("rate_limited", { message: "Terlalu banyak permintaan pembatalan. Coba lagi dalam 1 menit." })
    }

    const body = await readJson(request, CancelBodySchema)
    if (!body.ok) return body.response
    const { cancelAtPeriodEnd } = body.data

    const subscription = await db.subscription.findFirst({
      where: { tenantId: access.tenantId },
      orderBy: { createdAt: "desc" },
    })
    if (!subscription) return apiError("not_found", { message: "Subscription not found" })

    if (subscription.status === "canceled" || subscription.cancelAtPeriodEnd) {
      return apiError("validation", { message: "Subscription already cancelled" })
    }
    if (subscription.plan === "free") {
      return apiError("validation", { message: "Cannot cancel free plan" })
    }
    // A paid plan that's already billed and active has no self-service
    // cancellation at all — not just hidden in the UI, rejected here too.
    // Only "trialing" (not yet actually charged) can still be cancelled.
    if (subscription.status === "active") {
      return apiError("validation", {
        message: "Langganan berbayar yang sudah aktif tidak dapat dibatalkan sendiri. Hubungi dukungan pelanggan jika Anda ingin menutup workspace ini.",
      })
    }

    // One free WORKSPACE per account, ever (see User.freeWorkspaceUsed) —
    // applies here too, not just at creation: cancelling a paid plan
    // "downgrades to free" the same way a brand-new workspace would start
    // on free, so it must be blocked once the account has already used
    // its one allowance on some other workspace.
    const ownerId = await getFreeWorkspaceUsedOwnerId(access.tenantId)
    if (ownerId) {
      const owner = await db.user.findUnique({ where: { id: ownerId }, select: { freeWorkspaceUsed: true } })
      if (owner?.freeWorkspaceUsed) {
        return apiError("validation", {
          message: "Akun Anda sudah pernah menggunakan paket Workspace Gratis. Pilih paket berbayar lain, atau hubungi dukungan untuk menutup workspace ini.",
        })
      }
    }

    if (cancelAtPeriodEnd) {
      await db.subscription.update({ where: { id: subscription.id }, data: { cancelAtPeriodEnd: true } })
      logAudit({
        tenantId: access.tenantId,
        userId: session.user.id,
        action: "billing.subscription_cancel_scheduled",
        entity: "Subscription",
        entityId: subscription.id,
        data: { plan: subscription.plan, cancelAtPeriodEnd: true },
      })
      return NextResponse.json(
        {
          success: true,
          message: "Subscription will be cancelled at end of billing period",
          cancelAtPeriodEnd: true,
          currentPeriodEnd: subscription.currentPeriodEnd,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      )
    }

    const cancelled = await db.$transaction(async (tx) => {
      if (!ownerId) return false
      const claim = await tx.user.updateMany({
        where: { id: ownerId, freeWorkspaceUsed: false },
        data: { freeWorkspaceUsed: true },
      })
      if (claim.count === 0) return false

      // Roll back the claim if checkout or another cancellation changed the
      // subscription while this request was waiting on the account row.
      await tx.subscription.update({
        where: {
          id: subscription.id,
          status: subscription.status,
          plan: subscription.plan,
          cancelAtPeriodEnd: false,
        },
        data: { status: "canceled", cancelAtPeriodEnd: false, currentPeriodEnd: null, plan: "free" },
      })
      await tx.tenant.update({ where: { id: access.tenantId }, data: { plan: "free" } })
      return true
    })
    if (!cancelled) {
      return apiError("validation", { message: "Jatah Workspace Gratis pemilik workspace tidak tersedia." })
    }

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "billing.subscription_cancelled",
      entity: "Subscription",
      entityId: subscription.id,
      data: { previousPlan: subscription.plan, cancelAtPeriodEnd: false },
    })

    return NextResponse.json(
      {
        success: true,
        message: "Subscription cancelled immediately",
        cancelAtPeriodEnd: false,
        plan: "free",
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)

/** GET /api/tenant/[tenant]/subscription/cancel — cancellation options. */
export const GET = withStaffAuth(
  async (_request, _context, { access }) => {
    const subscription = await db.subscription.findFirst({
      where: { tenantId: access.tenantId },
      orderBy: { createdAt: "desc" },
    })
    if (!subscription) return apiError("not_found", { message: "Subscription not found" })

    return NextResponse.json(
      {
        plan: subscription.plan,
        status: subscription.status,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        currentPeriodEnd: subscription.currentPeriodEnd,
        canCancel: subscription.plan !== "free" && subscription.status !== "active",
        cancelOptions: {
          cancelAtPeriodEnd: {
            description: "Cancel at end of billing period",
            effectiveDate: subscription.currentPeriodEnd,
            willDowngrade: true,
          },
          cancelImmediately: {
            description: "Cancel immediately and downgrade to free plan",
            effectiveDate: new Date(),
            willDowngrade: true,
          },
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)
