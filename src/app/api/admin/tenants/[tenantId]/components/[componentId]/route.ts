import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { invalidatePattern } from "@/lib/cache"

const toggleSchema = z.object({ enabled: z.boolean() })

/**
 * POST /api/admin/tenants/[tenantId]/components/[componentId]
 * Enable or disable a component for a tenant.
 */
export const POST = withAdminAuth(async (request, context, { session }) => {
  const { tenantId, componentId } = await context.params
  const parsed = await readJson(request, toggleSchema)
  if (!parsed.ok) return parsed.response

  const [tenant, comp] = await Promise.all([
    db.tenant.findUnique({ where: { id: tenantId }, select: { id: true, slug: true } }),
    db.component.findUnique({ where: { id: componentId }, select: { id: true, slug: true } }),
  ])
  if (!tenant) return apiError("not_found", { message: "Tenant not found" })
  if (!comp) return apiError("not_found", { message: "Component not found" })

  const assignment = await db.tenantComponentAssignment.upsert({
    where: { tenantId_componentId: { tenantId, componentId } },
    update: { enabled: parsed.data.enabled },
    create: { tenantId, componentId, enabled: parsed.data.enabled },
  })

  await Promise.all([
    invalidatePattern(`public_api*:${tenant.slug}:*`),
    invalidatePattern(`graphql:${tenant.id}:*`),
  ]).catch(() => {})

  logAudit({
    userId: session.user.id,
    tenantId,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "TenantComponentAssignment",
    entityId: componentId,
    data: { slug: comp.slug, enabled: parsed.data.enabled },
  })

  return NextResponse.json(assignment)
})
