import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { invalidatePattern } from "@/lib/cache"

const toggleSchema = z.object({ enabled: z.boolean() })

/**
 * POST /api/admin/tenants/[tenantId]/content-types/[contentTypeId]
 * Enable or disable a content type for a tenant.
 */
export const POST = withAdminAuth(async (request, context, { session }) => {
  const { tenantId, contentTypeId } = await context.params
  const parsed = await readJson(request, toggleSchema)
  if (!parsed.ok) return parsed.response

  const [tenant, ct] = await Promise.all([
    db.tenant.findUnique({ where: { id: tenantId }, select: { id: true, slug: true } }),
    db.contentType.findUnique({ where: { id: contentTypeId }, select: { id: true, slug: true } }),
  ])
  if (!tenant) return apiError("not_found", { message: "Tenant not found" })
  if (!ct) return apiError("not_found", { message: "Content type not found" })

  const assignment = await db.tenantContentTypeAssignment.upsert({
    where: { tenantId_contentTypeId: { tenantId, contentTypeId } },
    update: { enabled: parsed.data.enabled },
    create: { tenantId, contentTypeId, enabled: parsed.data.enabled },
  })

  await Promise.all([
    invalidatePattern(`public_api*:${tenant.slug}:*`),
    invalidatePattern(`graphql:${tenant.id}:*`),
  ]).catch(() => {})

  logAudit({
    userId: session.user.id,
    tenantId,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "TenantContentTypeAssignment",
    entityId: contentTypeId,
    data: { slug: ct.slug, enabled: parsed.data.enabled },
  })

  return NextResponse.json(assignment)
})
