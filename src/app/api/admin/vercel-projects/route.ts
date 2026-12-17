import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { getRedis } from "@/lib/redis"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import {
  listVercelProjectsDetailed,
  deleteVercelProject,
  isVercelConfigured,
  getProjectPrimaryDomain,
} from "@/lib/vercel-client"

const VERCEL_PROJECT_ID_RE = /^[a-zA-Z0-9_-]{3,128}$/
const DOMAIN_RESOLVE_CONCURRENCY = 5

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let index = 0
  async function runner() {
    while (index < items.length) {
      const current = index++
      results[current] = await worker(items[current])
    }
  }
  const runners = Array.from({ length: Math.min(limit, items.length) }, () => runner())
  await Promise.all(runners)
  return results
}

/**
 * Super-admin read of every Vercel project on the configured account/team,
 * cross-referenced against both `Tenant.vercelProjectId` AND
 * `WebsiteTemplate.demoVercelProjectId` so live catalog demo previews are
 * clearly separated from true orphaned projects.
 */
export const GET = withAdminAuth(async () => {
  const configured = await isVercelConfigured()
  if (!configured) {
    return NextResponse.json({
      configured: false,
      projects: [],
      total: 0,
      linkedTenantCount: 0,
      templateDemoCount: 0,
      orphanedCount: 0,
    })
  }

  let projects: Awaited<ReturnType<typeof listVercelProjectsDetailed>>
  try {
    projects = await listVercelProjectsDetailed()
  } catch (err) {
    console.error("[admin/vercel-projects] Failed to list Vercel projects:", err)
    return apiError("internal", {
      status: 502,
      message: "Gagal menghubungi Vercel API. Periksa validitas Vercel Access Token & Team ID.",
    })
  }

  const projectIds = projects.map((p) => p.id)

  const [tenants, demoTemplates] = await Promise.all([
    projectIds.length > 0
      ? db.tenant.findMany({
          where: { vercelProjectId: { in: projectIds } },
          select: { id: true, name: true, slug: true, vercelProjectId: true, vercelDeploymentUrl: true },
        })
      : Promise.resolve(
          [] as Array<{
            id: string
            name: string
            slug: string
            vercelProjectId: string | null
            vercelDeploymentUrl: string | null
          }>
        ),
    projectIds.length > 0
      ? db.websiteTemplate.findMany({
          where: { demoVercelProjectId: { in: projectIds }, deletedAt: null },
          select: { id: true, name: true, slug: true, demoVercelProjectId: true, demoUrl: true },
        })
      : Promise.resolve(
          [] as Array<{
            id: string
            name: string
            slug: string
            demoVercelProjectId: string | null
            demoUrl: string | null
          }>
        ),
  ])

  const tenantByProjectId = new Map(
    tenants.filter((t) => Boolean(t.vercelProjectId)).map((t) => [t.vercelProjectId as string, t] as const)
  )
  const templateByProjectId = new Map(
    demoTemplates
      .filter((wt) => Boolean(wt.demoVercelProjectId))
      .map((wt) => [wt.demoVercelProjectId as string, wt] as const)
  )

  const enriched = await mapWithConcurrency(projects, DOMAIN_RESOLVE_CONCURRENCY, async (p) => {
    const tenant = tenantByProjectId.get(p.id) || null
    const templateDemo = !tenant ? templateByProjectId.get(p.id) || null : null
    const ownership: "tenant" | "template_demo" | "orphan" = tenant
      ? "tenant"
      : templateDemo
      ? "template_demo"
      : "orphan"

    const resolvedUrl =
      tenant?.vercelDeploymentUrl ||
      templateDemo?.demoUrl ||
      (ownership === "orphan" ? await getProjectPrimaryDomain(p.id).catch(() => null) : null) ||
      p.url

    return {
      ...p,
      url: resolvedUrl,
      ownership,
      tenant: tenant ? { id: tenant.id, name: tenant.name, slug: tenant.slug } : null,
      templateDemo: templateDemo
        ? { id: templateDemo.id, name: templateDemo.name, slug: templateDemo.slug }
        : null,
    }
  })

  const linkedTenantCount = enriched.filter((p) => p.ownership === "tenant").length
  const templateDemoCount = enriched.filter((p) => p.ownership === "template_demo").length
  const orphanedCount = enriched.filter((p) => p.ownership === "orphan").length

  return NextResponse.json({
    configured: true,
    projects: enriched,
    total: enriched.length,
    linkedTenantCount,
    templateDemoCount,
    orphanedCount,
  })
})

export const DELETE = withAdminAuth(async (request, _context, { session }) => {
  const url = new URL(request.url)
  const id = (url.searchParams.get("id") || "").trim()
  const name = (url.searchParams.get("name") || "").trim()

  if (!id || !VERCEL_PROJECT_ID_RE.test(id)) {
    return apiError("validation", { message: "Project ID tidak valid" })
  }

  const result = await deleteVercelProject(id)
  if (!result.ok) {
    return apiError("validation", { message: result.error || "Gagal menghapus project di Vercel" })
  }

  const [tenant, demoTemplate] = await Promise.all([
    db.tenant.findFirst({
      where: { vercelProjectId: id },
      select: { id: true, slug: true, customDomain: true },
    }),
    db.websiteTemplate.findFirst({
      where: { demoVercelProjectId: id },
      select: { id: true, slug: true },
    }),
  ])

  if (tenant) {
    const cleanupTasks: Promise<unknown>[] = [
      db.tenant
        .update({
          where: { id: tenant.id },
          data: { vercelDeploymentUrl: null, vercelProjectId: null, customDomain: null },
        })
        .catch((err) => console.warn("Failed to clear tenant vercel fields after admin delete:", err)),
      db.setting
        .deleteMany({
          where: {
            key: {
              in: [`${tenant.id}_vercelDeploymentUrl`, `${tenant.id}_vercelProjectId`, `${tenant.id}_customDomain`],
            },
          },
        })
        .catch(() => null),
    ]

    if (tenant.customDomain) {
      const redis = getRedis()
      if (redis) {
        const normalized = tenant.customDomain.toLowerCase().trim()
        cleanupTasks.push(Promise.resolve(redis.del(`domain:${normalized}`)).catch(() => null))
      }
    }

    await Promise.all(cleanupTasks)
  }

  if (demoTemplate) {
    await db.websiteTemplate
      .update({
        where: { id: demoTemplate.id },
        data: { demoVercelProjectId: null, demoUrl: null, demoDeploymentId: null },
      })
      .catch((err) => console.warn("Failed to clear WebsiteTemplate demo fields:", err))
  }

  logAudit({
    userId: session.user.id,
    action: AuditAction.VERCEL_PROJECT_DELETED,
    entity: "VercelProject",
    entityId: id,
    tenantId: tenant?.id,
    data: {
      projectId: id,
      projectName: name,
      linkedTenantSlug: tenant?.slug ?? null,
      linkedTemplateSlug: demoTemplate?.slug ?? null,
    },
  })

  return NextResponse.json({ success: true })
})
