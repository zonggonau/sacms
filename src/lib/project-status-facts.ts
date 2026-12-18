// Reads the facts project-status.ts derives status from. Each loader is read-only; the derivation
// itself lives in project-status.ts so it stays testable without a database.
import { db, getTenantDb } from "@/lib/database"
import { loadWorkspaceFacts } from "@/lib/workspace-next-step-facts"
import { demoSingleTypeReport, mainSingleTypeReport } from "@/lib/mcp/main-single-types"
import type { GlobalProjectFacts, WorkspaceProjectFacts } from "@/lib/project-status"

const LIVE_PREVIEW_STATUSES = ["ready", "starting", "editing"]

export async function loadWorkspaceProjectFacts(tenantId: string, tenantSlug: string): Promise<WorkspaceProjectFacts> {
  const [base, tenant, run, source, preview, homepageEmpty] = await Promise.all([
    loadWorkspaceFacts(tenantId, tenantSlug),
    db.tenant.findUnique({ where: { id: tenantId }, select: { sourceWebsiteTemplateId: true, schemaFinalizedAt: true } }).catch(() => null),
    db.mcpBuildRun.findFirst({ where: { tenantId }, orderBy: { createdAt: "desc" }, select: { id: true, stage: true, lastError: true } }).catch(() => null),
    db.mcpDeploymentSource.findFirst({ where: { tenantId }, select: { id: true } }).catch(() => null),
    db.mcpPreviewSession.findUnique({ where: { scope_targetId: { scope: "workspace", targetId: tenantId } } }).catch(() => null),
    Promise.resolve()
      .then(async () => (await mainSingleTypeReport(await getTenantDb(tenantSlug), tenantId, undefined, true)).unfilled.includes("homepage"))
      .catch(() => false),
  ])
  const now = Date.now()
  return {
    ...base,
    schemaFinalized: Boolean(tenant?.schemaFinalizedAt),
    appliedTemplateId: tenant?.sourceWebsiteTemplateId ?? null,
    hasDeploymentSource: Boolean(source),
    run,
    homepageEmpty,
    preview: preview
      ? {
          active: preview.expiresAt.getTime() > now && LIVE_PREVIEW_STATUSES.includes(preview.status),
          expired: preview.expiresAt.getTime() <= now,
          dirty: preview.dirty,
        }
      : null,
  }
}

export async function loadGlobalProjectFacts(websiteTemplateId: string): Promise<GlobalProjectFacts> {
  // Narrow select omits the multi-MB `files` JSONB blob; fileCount & hasPackageJson
  // are computed directly inside PostgreSQL via jsonb_array_length/EXISTS below.
  const template = await db.websiteTemplate.findFirst({
    where: { deletedAt: null, OR: [{ id: websiteTemplateId }, { slug: websiteTemplateId }] },
    select: {
      id: true,
      slug: true,
      published: true,
      description: true,
      sourceVersion: true,
      demoUrl: true,
      demoSourceVersion: true,
      schemaTemplate: { select: { id: true, schema: true, demoTenantId: true } },
    },
  })
  if (!template) {
    return { template: null, schemaCounts: { contentTypes: 0, singleTypes: 0, components: 0 }, fileCount: 0, hasPackageJson: false, preview: null, pendingApproval: null }
  }

  const schema = (template.schemaTemplate.schema ?? {}) as { contentTypes?: unknown; singleTypes?: unknown; components?: unknown }
  const demoTenantId = template.schemaTemplate.demoTenantId
  const [fileStats, preview, approval, homepageEmpty] = await Promise.all([
    typeof db.$queryRaw === "function"
      ? db.$queryRaw<Array<{ fileCount: number | bigint; hasPackageJson: boolean }>>`
          SELECT
            CASE WHEN jsonb_typeof(files) = 'array' THEN jsonb_array_length(files) ELSE 0 END AS "fileCount",
            CASE WHEN jsonb_typeof(files) = 'array' THEN EXISTS (
              SELECT 1 FROM jsonb_array_elements(files) AS elem WHERE elem->>'path' = 'package.json'
            ) ELSE false END AS "hasPackageJson"
          FROM website_templates
          WHERE id = ${template.id}
        `.catch(() => null)
      : Promise.resolve(null),
    db.mcpPreviewSession.findUnique({ where: { scope_targetId: { scope: "global", targetId: template.id } } }).catch(() => null),
    db.mcpApprovalRequest
      .findFirst({
        where: { action: "publish_website_template", targetId: template.id, status: { in: ["pending", "processing"] } },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true },
      })
      .catch(() => null),
    Promise.resolve()
      .then(async () => Boolean(demoTenantId) && (await demoSingleTypeReport(db, demoTenantId!)).unfilled.includes("homepage"))
      .catch(() => false),
  ])
  const rawStats = Array.isArray(fileStats) ? fileStats[0] : null
  const fileCount = rawStats ? Number(rawStats.fileCount ?? 0) : 0
  const hasPackageJson = Boolean(rawStats?.hasPackageJson)
  const now = Date.now()
  return {
    template: {
      id: template.id,
      slug: template.slug,
      published: template.published,
      description: template.description?.trim() || null,
      sourceVersion: template.sourceVersion.toISOString(),
      demoUrl: template.demoUrl,
      demoSourceVersion: template.demoSourceVersion ? template.demoSourceVersion.toISOString() : null,
    },
    schemaCounts: {
      contentTypes: Array.isArray(schema.contentTypes) ? schema.contentTypes.length : 0,
      singleTypes: Array.isArray(schema.singleTypes) ? schema.singleTypes.length : 0,
      components: Array.isArray(schema.components) ? schema.components.length : 0,
    },
    fileCount,
    hasPackageJson,
    preview: preview
      ? {
          active: preview.expiresAt.getTime() > now && LIVE_PREVIEW_STATUSES.includes(preview.status),
          expired: preview.expiresAt.getTime() <= now,
          dirty: preview.dirty,
          sourceVersion: preview.sourceVersion,
        }
      : null,
    pendingApproval: approval,
    schemaTemplateId: template.schemaTemplate.id,
    homepageEmpty,
  }
}
