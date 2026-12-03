import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { z } from "zod/v4"
import { randomBytes } from "crypto"
import { slugify } from "@/lib/slug"
import { isReservedWorkspaceSlug } from "@/lib/reserved-workspace-slugs"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { assertPublicHost, SsrfError } from "@/lib/safe-url"
import { ensureSiteSettings } from "@/lib/infrastructure/site-settings"
import { seedDefaultTenantSchema } from "@/lib/infrastructure/default-tenant-schema"
import { ensurePublicSubdomainToken } from "@/lib/infrastructure/public-subdomain"
import { encryptValue } from "@/lib/ssh-crypto"

const MASK = "••••••••"

const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(500).optional().nullable(),
  plan: z.enum(["free", "starter", "pro", "enterprise", "custom"]).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  databaseUrl: z.string().optional().or(z.literal("")),
})

const SAFE_TENANT_SELECT = {
  id: true,
  name: true,
  slug: true,
  status: true,
  plan: true,
  databaseUrl: true,
  description: true,
  logo: true,
  createdAt: true,
  updatedAt: true,
} as const

/**
 * Generate a unique slug based on name (iterative, max 10 attempts)
 */
async function generateUniqueSlug(name: string): Promise<string> {
  const baseSlug = slugify(name) || "workspace"
  let slug = baseSlug

  for (let attempt = 0; attempt < 10; attempt++) {
    const existing = await db.tenant.findUnique({ where: { slug } })
    if (!existing && !(await isReservedWorkspaceSlug(slug))) return slug

    const suffix = randomBytes(3).toString("hex")
    slug = `${baseSlug}-${suffix}`
  }

  throw new Error(`Could not generate unique slug for "${name}" after 10 attempts`)
}

export const GET = withAdminAuth(async (request) => {
  const { searchParams } = request.nextUrl
  const rawPage = Number.parseInt(searchParams.get("page") || "1", 10)
  const rawLimit = Number.parseInt(searchParams.get("limit") || "10", 10)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : 10
  const search = (searchParams.get("search") || "").trim()
  const statusFilter = (searchParams.get("status") || "").trim()
  const planFilter = (searchParams.get("plan") || "").trim()
  const sort = searchParams.get("sort") || "createdAt:desc"

  const [sortField, sortOrder] = sort.split(":")
  const validSortFields = ["createdAt", "name", "plan", "status"]
  const orderBy: any = validSortFields.includes(sortField)
    ? { [sortField]: sortOrder === "asc" ? "asc" : "desc" }
    : { createdAt: "desc" }

  const where: any = {}
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" as const } },
      { slug: { contains: search, mode: "insensitive" as const } },
    ]
  }
  if (statusFilter && ["active", "suspended", "deleting"].includes(statusFilter)) {
    where.status = statusFilter
  }
  if (planFilter && ["free", "starter", "pro", "enterprise", "custom"].includes(planFilter)) {
    where.plan = planFilter
  }

  const skip = (page - 1) * limit

  const [tenants, total] = await Promise.all([
    db.tenant.findMany({
      where,
      skip,
      take: limit,
      select: {
        ...SAFE_TENANT_SELECT,
        _count: {
          select: {
            members: true,
            contentTypes: true,
            contentEntries: true,
            contentTypeAssignments: true,
            singleTypeAssignments: true,
            componentAssignments: true,
            media: true,
            apiTokens: true,
          },
        },
        subscriptions: {
          where: { status: "active" },
          select: {
            id: true,
            plan: true,
            status: true,
            currentPeriodEnd: true,
          },
          take: 1,
        },
        members: {
          select: {
            user: {
              select: { id: true, name: true, email: true },
            },
            role: true,
          },
          where: { role: "owner" },
          take: 1,
        },
      },
      orderBy,
    }),
    db.tenant.count({ where }),
  ])

  const safeTenants = tenants.map((t) => ({
    ...t,
    hasDedicatedDb: Boolean(t.databaseUrl),
    databaseUrl: t.databaseUrl ? MASK : null,
  }))

  return NextResponse.json({
    tenants: safeTenants,
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  })
})

export const POST = withAdminAuth(async (request, _context, { session }) => {
  const result = await validateBody(request, createTenantSchema)
  if ("error" in result) return result.error
  const { name, description, plan, status, databaseUrl } = result.data

  if (databaseUrl) {
    let parsedDbUrl: URL
    try {
      parsedDbUrl = new URL(databaseUrl)
    } catch {
      return apiError("validation", { message: "Invalid database URL" })
    }
    if (!["postgres:", "postgresql:"].includes(parsedDbUrl.protocol)) {
      return apiError("validation", { message: "Database URL must use the postgres:// or postgresql:// scheme" })
    }
    try {
      await assertPublicHost(parsedDbUrl.hostname)
    } catch (e) {
      return apiError("validation", {
        message: e instanceof SsrfError ? `Database URL rejected: ${e.message}` : "Invalid database URL",
      })
    }
  }

  const slug = await generateUniqueSlug(name)
  const encryptedDbUrl = databaseUrl ? encryptValue(databaseUrl) : null

  const tenant = await db.$transaction(async (tx) => {
    const defaultedPlan = plan || "free"

    const newTenant = await tx.tenant.create({
      data: {
        name,
        slug,
        description: description || null,
        plan: defaultedPlan,
        status: status || "active",
        databaseUrl: encryptedDbUrl,
      },
      select: SAFE_TENANT_SELECT,
    })

    // Assign creator as owner so the workspace is never orphaned
    await tx.tenantMember.create({
      data: {
        tenantId: newTenant.id,
        userId: session.user.id,
        role: "owner",
      },
    })

    const trialEndDate = new Date()
    trialEndDate.setDate(trialEndDate.getDate() + 7)

    await tx.subscription.create({
      data: {
        userId: session.user.id,
        tenantId: newTenant.id,
        plan: defaultedPlan,
        status: defaultedPlan === "free" ? "active" : "trialing",
        currentPeriodStart: new Date(),
        currentPeriodEnd: defaultedPlan === "free" ? null : trialEndDate,
      },
    })

    const { randomBytes: rb, createHash } = await import("crypto")
    const plainToken = `cf_${rb(32).toString("hex")}`
    const hashedToken = createHash("sha256").update(plainToken).digest("hex")

    await tx.apiToken.create({
      data: {
        tenantId: newTenant.id,
        name: "Default API Key",
        token: hashedToken,
        type: "full-access",
        permissions: ["read", "write", "delete"],
        createdBy: session.user.id,
      },
    })

    return newTenant
  })

  await ensureSiteSettings(tenant.id, tenant.name).catch((err) =>
    console.warn(`[admin/tenants] Failed to ensure site-settings for ${tenant.id}:`, err),
  )
  await seedDefaultTenantSchema(tenant.id).catch((err) =>
    console.warn(`[admin/tenants] Failed to seed default schema for ${tenant.id}:`, err),
  )
  await ensurePublicSubdomainToken(tenant.id).catch((err) =>
    console.warn(`[admin/tenants] Failed to generate public subdomain token for ${tenant.id}:`, err),
  )

  logAudit({
    userId: session.user.id,
    action: AuditAction.TENANT_CREATED,
    entity: "Tenant",
    entityId: tenant.id,
    data: { name: tenant.name, slug: tenant.slug, plan: tenant.plan, status: tenant.status, createdByAdmin: true },
  })

  return NextResponse.json({
    tenant: { ...tenant, hasDedicatedDb: Boolean(tenant.databaseUrl), databaseUrl: tenant.databaseUrl ? MASK : null },
  })
})
