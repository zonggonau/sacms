import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { invalidatePattern } from "@/lib/cache"

const toggleSchema = z.object({ enabled: z.boolean() })

/**
 * POST /api/admin/tenants/[tenantId]/single-types/[singleTypeId]
 * Enable or disable a single type for a tenant.
 */
export const POST = withAdminAuth(async (request, context, { session }) => {
  const { tenantId, singleTypeId } = await context.params
  const parsed = await readJson(request, toggleSchema)
  if (!parsed.ok) return parsed.response

  const [tenant, st] = await Promise.all([
    db.tenant.findUnique({ where: { id: tenantId }, select: { id: true, slug: true } }),
    db.singleType.findUnique({ where: { id: singleTypeId }, select: { id: true, slug: true } }),
  ])
  if (!tenant) return apiError("not_found", { message: "Tenant not found" })
  if (!st) return apiError("not_found", { message: "Single type not found" })

  const assignment = await db.tenantSingleTypeAssignment.upsert({
    where: { tenantId_singleTypeId_locale: { tenantId, singleTypeId, locale: "id" } },
    update: { enabled: parsed.data.enabled },
    create: { tenantId, singleTypeId, locale: "id", enabled: parsed.data.enabled },
  })

  await Promise.all([
    invalidatePattern(`public_api*:${tenant.slug}:*`),
    invalidatePattern(`single:${tenant.id}:*`),
    invalidatePattern(`graphql:${tenant.id}:*`),
  ]).catch(() => {})

  logAudit({
    userId: session.user.id,
    tenantId,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "TenantSingleTypeAssignment",
    entityId: singleTypeId,
    data: { slug: st.slug, enabled: parsed.data.enabled },
  })

  return NextResponse.json(assignment)
})
