import { db, clearTenantDatabaseCooldown, evictOwnerMasterInfraCache } from "@/lib/database"
import { dropEnterpriseDb } from "@/lib/enterprise-db"
import { deleteTenantStorage } from "@/lib/r2"
import { getRedis } from "@/lib/redis"
import { invalidatePattern } from "@/lib/cache"
import { deleteVercelProject } from "@/lib/vercel-client"
import { decryptValueIfNeeded } from "@/lib/ssh-crypto"

type Workspace = {
  id: string
  slug: string
  name: string
  databaseUrl: string | null
  vercelProjectId?: string | null
  customDomain?: string | null
}

function isManagedWorkspaceDatabase(workspace: Workspace, rawDbUrl: string | null): boolean {
  if (!rawDbUrl || !process.env.DATABASE_URL) return false
  try {
    const dedicated = new URL(rawDbUrl)
    const shared = new URL(process.env.DATABASE_URL)
    const expectedName = "sacms_tenant_" + workspace.slug.replace(/[^a-z0-9]/gi, "_").toLowerCase()
    return (
      dedicated.hostname === shared.hostname &&
      (dedicated.port || "5432") === (shared.port || "5432") &&
      dedicated.username === shared.username &&
      dedicated.pathname === "/" + expectedName &&
      dedicated.pathname !== shared.pathname
    )
  } catch {
    return false
  }
}

/** Keep the workspace available for a retry until cleanup and ledger archival finish. */
export async function removeWorkspace(workspace: Workspace, removeGlobalSetting = false) {
  const claimed = await db.tenant.updateMany({ where: { id: workspace.id }, data: { status: "deleting" } })
  if (!claimed.count) return

  // Collect custom domains and Vercel project before DB deletion
  const [customDomains, tenantMeta] = await Promise.all([
    db.customDomain
      ?.findMany({
        where: { tenantId: workspace.id },
        select: { domain: true },
      })
      .catch(() => [] as Array<{ domain: string }>),
    db.tenant
      ?.findUnique({
        where: { id: workspace.id },
        select: { vercelProjectId: true, customDomain: true },
      })
      .catch(() => null),
  ])

  const rawDbUrl = workspace.databaseUrl ? decryptValueIfNeeded(workspace.databaseUrl) : null

  if (workspace.slug) await deleteTenantStorage(workspace)

  if (rawDbUrl && isManagedWorkspaceDatabase(workspace, rawDbUrl)) {
    // Decrypt candidate databaseUrls rather than comparing raw AES-GCM ciphertexts,
    // which have distinct random IVs even when two workspaces share the same DB URL.
    const otherTenants = await db.tenant.findMany({
      where: {
        databaseUrl: { not: null },
        id: { not: workspace.id },
      },
      select: { id: true, databaseUrl: true },
    })
    const normalizedTarget = rawDbUrl.trim()
    const otherConnection = otherTenants.find((t) => {
      if (!t.databaseUrl) return false
      try {
        return decryptValueIfNeeded(t.databaseUrl).trim() === normalizedTarget
      } catch {
        return false
      }
    })
    if (!otherConnection && !(await dropEnterpriseDb(rawDbUrl))) {
      throw new Error("Workspace database cleanup failed; retry workspace deletion.")
    }
  }

  // Best-effort cleanup of orphaned Vercel project
  const vercelProjectId = workspace.vercelProjectId ?? tenantMeta?.vercelProjectId
  if (vercelProjectId) {
    await deleteVercelProject(vercelProjectId).catch((err) => {
      console.warn(`[workspace-deletion] Failed to delete Vercel project ${vercelProjectId}:`, err)
    })
  }

  await db.$transaction(async (tx) => {
    await tx.subscription.updateMany({
      where: { tenantId: workspace.id },
      data: {
        tenantId: null,
        status: "archived",
        cancelAtPeriodEnd: true,
        tenantNameSnapshot: workspace.name,
        tenantSlugSnapshot: workspace.slug,
      },
    })
    await tx.customPlanOverride.deleteMany({ where: { tenantId: workspace.id } })
    await tx.licenseCache?.deleteMany({ where: { id: workspace.id } }).catch(() => {})
    if (removeGlobalSetting) {
      await tx.setting.deleteMany({
        where: { key: "globalTenantId", value: { in: [workspace.id, workspace.slug] } },
      })
    }
    await tx.tenant.deleteMany({ where: { id: workspace.id } })
  })

  // Evict in-memory pools & Redis domain routing + content/permission caches
  clearTenantDatabaseCooldown(rawDbUrl)
  evictOwnerMasterInfraCache(workspace.id)

  try {
    const redis = getRedis()
    const domainHosts = new Set<string>()
    for (const d of customDomains ?? []) {
      if (d?.domain) domainHosts.add(d.domain.toLowerCase())
    }
    const primaryDomain = workspace.customDomain ?? tenantMeta?.customDomain
    if (primaryDomain) domainHosts.add(primaryDomain.toLowerCase())

    if (redis && domainHosts.size > 0) {
      await Promise.all([...domainHosts].map((host) => redis.del(`domain:${host}`).catch(() => {})))
    }
    await Promise.all([
      invalidatePattern(`public_api*:${workspace.slug}:*`),
      invalidatePattern(`graphql:${workspace.id}:*`),
      invalidatePattern(`single:${workspace.id}:*`),
      invalidatePattern(`perm:${workspace.id}:*`),
    ])
  } catch {
    // Non-fatal cache cleanup
  }
}
