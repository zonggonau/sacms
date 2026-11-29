// Reads the facts project-status.ts derives status from. Each loader is read-only; the derivation
// itself lives in project-status.ts so it stays testable without a database.
import { db } from "@/lib/database"
import { loadWorkspaceFacts } from "@/lib/workspace-next-step-facts"
import { readStarterLock, templateLockKey, workspaceLockKey } from "@/lib/infrastructure/starter-template"
import type { GlobalProjectFacts, WorkspaceProjectFacts } from "@/lib/project-status"

const LIVE_PREVIEW_STATUSES = ["ready", "starting", "editing"]

export async function loadWorkspaceProjectFacts(tenantId: string, tenantSlug: string): Promise<WorkspaceProjectFacts> {
  const [base, tenant, run, source, preview, starterLock] = await Promise.all([
    loadWorkspaceFacts(tenantId, tenantSlug),
    db.tenant.findUnique({ where: { id: tenantId }, select: { sourceWebsiteTemplateId: true, schemaFinalizedAt: true } }).catch(() => null),
    db.mcpBuildRun.findFirst({ where: { tenantId }, orderBy: { createdAt: "desc" }, select: { id: true, stage: true, lastError: true } }).catch(() => null),
    db.mcpDeploymentSource.findFirst({ where: { tenantId }, select: { id: true } }).catch(() => null),
    db.mcpPreviewSession.findUnique({ where: { scope_targetId: { scope: "workspace", targetId: tenantId } } }).catch(() => null),
    readStarterLock(workspaceLockKey(tenantId)).catch(() => null),
  ])
  const now = Date.now()
  return {
    ...base,
    schemaFinalized: Boolean(tenant?.schemaFinalizedAt),
    appliedTemplateId: tenant?.sourceWebsiteTemplateId ?? null,
    hasStarterLock: Boolean(starterLock),
    hasDeploymentSource: Boolean(source),
    run,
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
  const template = await db.websiteTemplate.findFirst({
    where: { deletedAt: null, OR: [{ id: websiteTemplateId }, { slug: websiteTemplateId }] },
    include: { schemaTemplate: { select: { schema: true } } },
  })
  if (!template) {
    return { template: null, schemaCounts: { contentTypes: 0, singleTypes: 0, components: 0 }, fileCount: 0, hasPackageJson: false, hasStarterLock: false, preview: null, pendingApproval: null }
  }

  const schema = (template.schemaTemplate.schema ?? {}) as { contentTypes?: unknown; singleTypes?: unknown; components?: unknown }
  const files = Array.isArray(template.files) ? (template.files as { path?: unknown }[]) : []
  const [preview, approval, starterLock] = await Promise.all([
    db.mcpPreviewSession.findUnique({ where: { scope_targetId: { scope: "global", targetId: template.id } } }).catch(() => null),
    db.mcpApprovalRequest
      .findFirst({
        where: { action: "publish_website_template", targetId: template.id, status: { in: ["pending", "processing"] } },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true },
      })
      .catch(() => null),
    readStarterLock(templateLockKey(template.id)).catch(() => null),
  ])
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
    fileCount: files.length,
    hasPackageJson: files.some((f) => f.path === "package.json"),
    hasStarterLock: Boolean(starterLock),
    preview: preview
      ? {
          active: preview.expiresAt.getTime() > now && LIVE_PREVIEW_STATUSES.includes(preview.status),
          expired: preview.expiresAt.getTime() <= now,
          dirty: preview.dirty,
          sourceVersion: preview.sourceVersion,
        }
      : null,
    pendingApproval: approval,
  }
}
