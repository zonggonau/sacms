import { redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"
import { isPlatformStaff } from "@/lib/platform-roles"
import { isTenantPlanPaid } from "@/lib/infrastructure/hosting-plan"
import { publicOrigin } from "@/lib/mcp/oauth/protocol"
import { MCPDashboardClient } from "./mcp-client"

function extractScopes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((s): s is string => typeof s === "string" && s !== "mcp")
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed.filter((s): s is string => typeof s === "string" && s !== "mcp")
    } catch {
      return []
    }
  }
  return []
}

export default async function MCPPage({ params }: { params: Promise<{ tenant: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect("/auth/login")

  const { tenant: tenantSlug } = await params
  const access = await getTenantAccess(session, tenantSlug)
  if (!access) redirect("/dashboard")

  if (access.role !== "owner" && access.role !== "admin" && !isPlatformStaff(session.user.role)) {
    redirect(`/dashboard/${encodeURIComponent(access.tenant.slug || access.tenant.id)}/cms`)
  }

  const tenantSummary = access.tenant

  const [tenant, activeSubscription, mcpTokens] = await Promise.all([
    db.tenant.findUnique({
      where: { id: tenantSummary.id },
      select: { id: true, name: true, slug: true, plan: true, status: true, hostingStatus: true },
    }),
    db.subscription.findFirst({
      where: { tenantId: tenantSummary.id, status: { in: ["active", "paid", "trialing"] } },
      orderBy: { createdAt: "desc" },
    }),
    db.apiToken.findMany({
      where: { tenantId: tenantSummary.id, type: "mcp" },
      select: { id: true, name: true, permissions: true, createdAt: true, lastUsedAt: true, expiresAt: true },
      orderBy: { createdAt: "desc" },
    }),
  ])

  const tokenIds = mcpTokens.map((t) => t.id)
  const oauthRows = tokenIds.length > 0
    ? await db.oAuthToken.findMany({
        where: { accessTokenId: { in: tokenIds } },
        select: { accessTokenId: true },
      })
    : []
  const oauthSet = new Set(oauthRows.map((r) => r.accessTokenId))

  const currentStatus = tenant?.status ?? "active"
  const currentHostingStatus = tenant?.hostingStatus ?? null
  const currentPlan = tenant?.plan ?? tenantSummary.plan

  // Match real Workspace MCP server auth (src/lib/mcp/workspace/context.ts):
  // - hasActiveMcpAccess: general MCP good-standing (true for Free tier too; abandoned checkouts don't lock out)
  // - isHostingPlanPaid: gates Sandbox Preview & Cloud Hosting writes (false for Free tier)
  const hasActiveMcpAccess = (currentStatus === "active" && !!activeSubscription) || currentHostingStatus === "active"
  const isHostingPlanPaid = isTenantPlanPaid(currentPlan) || currentHostingStatus === "active"

  return (
    <MCPDashboardClient
      tenantSlug={tenant?.slug || tenantSlug}
      tenantId={tenantSummary.id}
      initialOrigin={publicOrigin()}
      plan={currentPlan}
      isPaid={hasActiveMcpAccess}
      isHostingPlanPaid={isHostingPlanPaid}
      subscriptionStatus={activeSubscription?.status || "inactive"}
      mcpTokens={mcpTokens.map((t) => ({
        id: t.id,
        name: t.name,
        permissions: extractScopes(t.permissions),
        isOAuth: oauthSet.has(t.id),
        createdAt: t.createdAt.toISOString(),
        lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
        expiresAt: t.expiresAt?.toISOString() ?? null,
      }))}
    />
  )
}
