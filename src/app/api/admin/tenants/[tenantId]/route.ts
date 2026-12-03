import { NextResponse } from "next/server"
import { db, clearTenantDatabaseCooldown } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { z } from "zod/v4"
import { removeWorkspace } from "@/lib/workspace-deletion"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { assertPublicHost, SsrfError } from "@/lib/safe-url"
import { encryptValue, decryptValueIfNeeded } from "@/lib/ssh-crypto"
import { invalidatePattern } from "@/lib/cache"
import { getGlobalWorkspaceId } from "@/lib/settings"

const MASK = "••••••••"

const SAFE_TENANT_SELECT = {
  id: true,
  name: true,
  slug: true,
  status: true,
  plan: true,
  databaseUrl: true,
  description: true,
  createdAt: true,
  updatedAt: true,
} as const

async function migrateGlobalContentToPlatformLevel(tenantId: string) {
  const assignments = await db.tenantSingleTypeAssignment.findMany({ where: { tenantId } })
  for (const a of assignments) {
    const clash = await db.tenantSingleTypeAssignment.findFirst({
      where: { tenantId: null, singleTypeId: a.singleTypeId },
    })
    if (clash) {
      await db.tenantSingleTypeAssignment.delete({ where: { id: a.id } })
    } else {
      await db.tenantSingleTypeAssignment.update({ where: { id: a.id }, data: { tenantId: null } })
    }
  }
  await db.contentEntry.updateMany({ where: { tenantId }, data: { tenantId: null } })
}

const updateTenantSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  plan: z.enum(["free", "starter", "pro", "enterprise", "custom"]).optional(),
  description: z.string().max(500).optional().nullable(),
  databaseUrl: z.string().optional().or(z.literal("")).nullable(),
})

async function isGlobalTenant(tenant: { id: string; slug: string; name: string }): Promise<boolean> {
  const globalId = await getGlobalWorkspaceId().catch(() => null)
  if (globalId && (tenant.id === globalId || tenant.slug === globalId)) return true
  return (
    tenant.slug === "sacms-global" ||
    tenant.slug === "sacms" ||
    tenant.id === "sacms-global" ||
    (tenant.name || "").toLowerCase() === "sacms global"
  )
}

export const GET = withAdminAuth(async (request, context, { session }) => {
  const { tenantId } = await context.params
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: {
      ...SAFE_TENANT_SELECT,
      _count: {
        select: {
          members: true,
          contentTypes: true,
          contentEntries: true,
          contentTypeAssignments: true,
          singleTypeAssignments: true,
          media: true,
        },
      },
    },
  })

  if (!tenant) return apiError("not_found", { message: "Tenant not found" })

  const reveal = request.nextUrl.searchParams.get("reveal")
  if (reveal === "databaseUrl") {
    logAudit({
      userId: session.user.id,
      action: AuditAction.SECRET_REVEALED,
      entity: "Tenant",
      entityId: tenant.id,
      data: { field: "databaseUrl", tenantName: tenant.name },
    })
    return NextResponse.json({
      field: "databaseUrl",
      value: tenant.databaseUrl ? decryptValueIfNeeded(tenant.databaseUrl) : "",
    })
  }

  return NextResponse.json({
    tenant: { ...tenant, hasDedicatedDb: Boolean(tenant.databaseUrl), databaseUrl: tenant.databaseUrl ? MASK : null },
  })
})

export const PATCH = withAdminAuth(async (request, context, { session }) => {
  const { tenantId } = await context.params
  const existing = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true, slug: true, status: true, plan: true, databaseUrl: true },
  })
  if (!existing) return apiError("not_found", { message: "Tenant not found" })

  if (existing.status === "deleting") {
    return apiError("conflict", { message: "Workspace sedang dalam proses penghapusan dan tidak dapat diubah." })
  }

  const result = await validateBody(request, updateTenantSchema)
  if ("error" in result) return result.error

  const data: Record<string, unknown> = { ...result.data }

  if (
    (await isGlobalTenant(existing)) &&
    (data.status !== undefined || data.plan !== undefined || data.databaseUrl !== undefined || data.name !== undefined)
  ) {
    return apiError("validation", {
      message: "Cannot rename, suspend, change plan, or change database connection for the global system tenant",
    })
  }

  let databaseUrlChanged = false
  if (data.databaseUrl === MASK) {
    delete data.databaseUrl
  } else if (data.databaseUrl === "" || data.databaseUrl === null) {
    data.databaseUrl = null
    databaseUrlChanged = existing.databaseUrl !== null
  } else if (typeof data.databaseUrl === "string") {
    let parsed: URL
    try {
      parsed = new URL(data.databaseUrl)
    } catch {
      return apiError("validation", { message: "Invalid database URL" })
    }
    if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
      return apiError("validation", { message: "Database URL must use the postgres:// or postgresql:// scheme" })
    }
    try {
      await assertPublicHost(parsed.hostname)
    } catch (e) {
      return apiError("validation", {
        message: e instanceof SsrfError ? `Database URL rejected: ${e.message}` : "Invalid database URL",
      })
    }
    data.databaseUrl = encryptValue(data.databaseUrl)
    databaseUrlChanged = true
  }

  const tenant = await db.tenant.update({
    where: { id: tenantId },
    data,
    select: SAFE_TENANT_SELECT,
  })

  if (databaseUrlChanged && existing.databaseUrl) {
    clearTenantDatabaseCooldown(decryptValueIfNeeded(existing.databaseUrl))
  }

  // Immediately invalidate public/GraphQL/permission caches when status or plan changes
  if (data.status !== undefined || data.plan !== undefined) {
    await Promise.all([
      invalidatePattern(`public_api*:${existing.slug}:*`),
      invalidatePattern(`graphql:${existing.id}:*`),
      invalidatePattern(`single:${existing.id}:*`),
      invalidatePattern(`perm:${existing.id}:*`),
    ]).catch(() => {})
  }

  logAudit({
    userId: session.user.id,
    action: AuditAction.TENANT_UPDATED,
    entity: "Tenant",
    entityId: tenant.id,
    data: {
      name: tenant.name,
      changedFields: Object.keys(data),
      ...(data.status !== undefined ? { statusChangedFrom: existing.status, statusChangedTo: tenant.status } : {}),
      databaseUrlChanged,
    },
  })

  return NextResponse.json({
    tenant: { ...tenant, hasDedicatedDb: Boolean(tenant.databaseUrl), databaseUrl: tenant.databaseUrl ? MASK : null },
  })
})

export const DELETE = withAdminAuth(async (request, context, { session }) => {
  const { tenantId } = await context.params

  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true, slug: true, databaseUrl: true, vercelProjectId: true, customDomain: true },
  })
  if (!tenant) return apiError("not_found", { message: "Tenant not found" })

  const body = await request.json().catch(() => ({}))
  const confirmation = String(body?.confirmation || "").trim().toLowerCase()
  const validMatch =
    confirmation.length > 0 &&
    (confirmation === tenant.name.trim().toLowerCase() ||
      confirmation === tenant.id.trim().toLowerCase() ||
      confirmation === (tenant.slug || "").trim().toLowerCase())
  if (!validMatch) {
    return apiError("validation", { message: "Confirmation text does not match the tenant's name, slug, or id" })
  }

  // Warn/guard if workspace has an active paid subscription unless force: true is explicitly acknowledged
  const activePaidSub = await db.subscription.findFirst({
    where: { tenantId: tenant.id, status: "active", plan: { not: "free" } },
    select: { id: true, plan: true },
  })
  if (activePaidSub && body?.force !== true) {
    return apiError("conflict", {
      message: `Workspace ini masih memiliki langganan berbayar aktif (${activePaidSub.plan}). Centang konfirmasi force-delete untuk melanjutkan.`,
      details: { hasActivePaidSubscription: true, plan: activePaidSub.plan },
    })
  }

  const wasGlobalTenant = await isGlobalTenant(tenant)
  if (wasGlobalTenant) {
    await migrateGlobalContentToPlatformLevel(tenant.id)
  }

  await removeWorkspace(tenant, wasGlobalTenant)

  logAudit({
    userId: session.user.id,
    action: AuditAction.TENANT_DELETED,
    entity: "Tenant",
    entityId: tenantId,
    data: {
      name: tenant.name,
      slug: tenant.slug,
      hadDedicatedDb: !!tenant.databaseUrl,
      hadVercelProject: !!tenant.vercelProjectId,
      deletedByAdmin: true,
      wasGlobalTenant,
      hadActivePaidSub: !!activePaidSub,
    },
  })

  return NextResponse.json({ success: true })
})
