import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { z } from "zod/v4"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"

const INT4_MAX = 2_147_483_647

const overrideSchema = z.object({
  maxContentTypes: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
  maxContentEntries: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
  maxTeamMembers: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
  maxStorage: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
  maxApiCalls: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
})

export const GET = withAdminAuth(async (_request, context) => {
  const { tenantId } = await context.params
  const exists = await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })
  if (!exists) return apiError("not_found", { message: "Tenant not found" })
  const override = await db.customPlanOverride.findUnique({ where: { tenantId } })
  return NextResponse.json({ override })
})

export const POST = withAdminAuth(async (request, context, { session }) => {
  const { tenantId } = await context.params
  const exists = await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })
  if (!exists) return apiError("not_found", { message: "Tenant not found" })

  const result = await validateBody(request, overrideSchema)
  if ("error" in result) return result.error

  const { maxContentTypes, maxContentEntries, maxTeamMembers, maxStorage, maxApiCalls, note } = result.data
  const creator = session.user.email || session.user.name || "super_admin"

  const values = {
    maxContentTypes: maxContentTypes ?? null,
    maxContentEntries: maxContentEntries ?? null,
    maxTeamMembers: maxTeamMembers ?? null,
    maxStorage: maxStorage ?? null,
    maxApiCalls: maxApiCalls ?? null,
    note: note ?? null,
  }

  const override = await db.customPlanOverride.upsert({
    where: { tenantId },
    update: values,
    create: { tenantId, ...values, createdBy: creator },
  })

  logAudit({
    tenantId,
    userId: session.user.id,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "TenantQuotaOverride",
    entityId: tenantId,
    data: values,
  })

  return NextResponse.json({ override })
})

export const DELETE = withAdminAuth(async (_request, context, { session }) => {
  const { tenantId } = await context.params
  const exists = await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })
  if (!exists) return apiError("not_found", { message: "Tenant not found" })

  await db.customPlanOverride.deleteMany({ where: { tenantId } })

  logAudit({
    tenantId,
    userId: session.user.id,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "TenantQuotaOverride",
    entityId: tenantId,
    data: { removed: true },
  })

  return NextResponse.json({ success: true })
})
