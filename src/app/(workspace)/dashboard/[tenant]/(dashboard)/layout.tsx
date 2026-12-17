import { TenantSidebar } from "@/components/dashboard/tenant-sidebar"
import { Metadata } from "next"
import { db } from "@/lib/database"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { redirect } from "next/navigation"
import { getTenantAccess } from "@/lib/tenant-access"
import { isEnterpriseTenant } from "@/lib/license"
import { isPlatformStaff } from "@/lib/platform-roles"
import { SubscriptionGate } from "./subscription-gate"
import { DashboardLayoutShell } from "@/components/dashboard/dashboard-layout-shell"
import { TrialBanner } from "@/components/dashboard/trial-banner"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenant: string }>
}): Promise<Metadata> {
  const resolvedParams = await params
  
  try {
    const tenant = await db.tenant.findFirst({
      where: {
        OR: [{ id: resolvedParams.tenant }, { slug: resolvedParams.tenant }]
      },
      select: { name: true }
    })
    
    const tenantName = tenant?.name || "Workspace"
    return {
      title: {
        template: `%s | ${tenantName} — SaCMS`,
        default: `${tenantName} — SaCMS`,
      },
    }
  } catch (error) {
    return {
      title: "Workspace — SaCMS",
    }
  }
}


export default async function TenantDashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ tenant: string }>
}) {
  const resolvedParams = await params
  
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    redirect("/auth/login")
  }

  if (resolvedParams.tenant === "account") {
    return (
      <div className="flex h-screen overflow-hidden bg-muted/20">
        <TenantSidebar tenantSlug="account" session={session} />
        <div className="flex-1 overflow-y-auto flex flex-col bg-background text-foreground relative pt-14 md:pt-0">
          {children}
        </div>
      </div>
    )
  }

  const access = await getTenantAccess(session, resolvedParams.tenant)
  
  if (!access) {
    const fallbackMembership = await db.tenantMember.findFirst({
      where: { userId: session.user.id },
      include: { tenant: true }
    })
    
    if (fallbackMembership) {
      redirect(`/dashboard/${fallbackMembership.tenant.slug || fallbackMembership.tenant.id}`)
    }
    redirect("/dashboard")
  }

  // Only owners, admins, and super_admins can access the management dashboard.
  // Editors, authors, contributors, viewers, and subscribers must go to the CMS content studio.
  const isManagementAdmin = access.role === "owner" || access.role === "admin" || isPlatformStaff(session.user.role)
  if (!isManagementAdmin) {
    redirect(`/dashboard/${access.tenant.slug || access.tenant.id}/cms`)
  }

  // Check trial / subscription expiration and suspension status
  const [subscription, tenantData] = await Promise.all([
    db.subscription.findFirst({
      where: { tenantId: access.tenantId },
      orderBy: { currentPeriodEnd: "desc" }
    }),
    db.tenant.findUnique({
      where: { id: access.tenantId },
      select: { status: true, databaseUrl: true, plan: true }
    }),
  ])

  // Explicit admin suspension always locks the workspace; Enterprise only bypasses subscription expiry
  const enterprise = await isEnterpriseTenant(access.tenantId, session.user.id)
  const isSuspended = tenantData?.status === "suspended"
  const isExpired = isSuspended || (!enterprise && (
    subscription?.currentPeriodEnd ? new Date() > subscription.currentPeriodEnd : false
  ));
  const lockReason = isSuspended
    ? "suspended"
    : subscription?.status === "trialing" || tenantData?.plan === "trial" || tenantData?.plan === "free"
      ? "trial_expired"
      : "subscription_expired"

  const hasDedicatedInfra = Boolean(
    tenantData?.databaseUrl ||
    tenantData?.plan?.toLowerCase().includes("enterprise") ||
    enterprise
  )
  
  const trialEndsAt =
    !enterprise && !isExpired && subscription?.status === "trialing" ? subscription.currentPeriodEnd : null

  return (
    <DashboardLayoutShell
      sidebar={
        <TenantSidebar 
          tenantSlug={resolvedParams.tenant} 
          isEnterpriseMode={enterprise} 
          isExpired={isExpired}
          hasDedicatedInfra={hasDedicatedInfra}
          session={session} 
        />
      }
      subscriptionGate={
        <>
          {trialEndsAt && (
            <TrialBanner
              endsAt={trialEndsAt.toISOString()}
              initialNow={Date.now()}
              upgradeHref={`/dashboard/${access.tenant.slug || access.tenantId}/subscriptions`}
            />
          )}
          <SubscriptionGate isExpired={isExpired} lockReason={lockReason} tenantId={access.tenantId}>
            {children}
          </SubscriptionGate>
        </>
      }
    />
  )
}
