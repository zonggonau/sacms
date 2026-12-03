import "server-only"
import { db } from "@/lib/database"
import { isEnterpriseTenant } from "@/lib/license"

/**
 * Same "Locked" condition the dashboard's own SubscriptionGate uses
 * (src/app/(workspace)/dashboard/[tenant]/(dashboard)/layout.tsx).
 *
 * Explicit admin suspension (`status !== "active"`) ALWAYS locks the workspace
 * regardless of Enterprise license status; Enterprise licenses only bypass
 * subscription-period expiration.
 */
export async function isTenantLocked(tenantId: string): Promise<boolean> {
  const [subscription, tenant, owner] = await Promise.all([
    db.subscription.findFirst({
      where: { tenantId },
      orderBy: { currentPeriodEnd: "desc" },
    }),
    db.tenant.findUnique({ where: { id: tenantId }, select: { status: true } }),
    db.tenantMember.findFirst({ where: { tenantId, role: "owner" }, select: { userId: true } }),
  ])

  if (!tenant) return false

  if (tenant.status === "suspended" || tenant.status === "deleted" || tenant.status === "deleting") {
    return true
  }

  const enterprise = await isEnterpriseTenant(tenantId, owner?.userId)
  if (enterprise) return false

  return subscription?.currentPeriodEnd ? new Date() > subscription.currentPeriodEnd : false
}
