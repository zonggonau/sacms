/**
 * POST /api/tenant/create
 * Create a new workspace (tenant) — for self-hosted users
 * No admin role required — any authenticated user can create workspaces
 */
import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/database"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { ensureSiteSettings } from "@/lib/infrastructure/site-settings"
import { seedDefaultTenantSchema } from "@/lib/infrastructure/default-tenant-schema"
import { ensurePublicSubdomainToken } from "@/lib/infrastructure/public-subdomain"
import { withWorkspaceCreation } from "@/lib/workspace-creation-limit"
import { isReservedWorkspaceSlug } from "@/lib/reserved-workspace-slugs"
import {
  hasAccountEnterpriseLicense,
  isPrivilegedWorkspacePlan,
  resolveWorkspaceCreationPlan,
} from "@/lib/tenant-creation"
import { validateWorkspacePlanBinding } from "@/lib/plan-enforcement"

async function generateUniqueSlug(baseName: string): Promise<string> {
  let slug = baseName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  if (!slug) slug = "workspace"

  let counter = 0
  while ((await isReservedWorkspaceSlug(slug)) || (await db.tenant.findUnique({ where: { slug } }))) {
    counter++
    slug = `${slug}-${counter}`
  }
  return slug
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json()
    const { name, slug: customSlug } = body
    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Workspace name is required" }, { status: 400 })
    }

    const slug = customSlug ? await generateUniqueSlug(customSlug) : await generateUniqueSlug(name)

    // Leaves databaseUrl/storageConfig null — this tenant automatically
    // falls back to the owner's account-level master override (if any, see
    // getOwnerMasterInfra() in src/lib/database.ts) at query time. Copying
    // the owner's master config into this row at creation would freeze it:
    // a tenant-level value always wins over the live owner fallback, so a
    // later change to the owner's master config would never reach this
    // tenant again.
    const isSuperAdmin = session.user.role === "super_admin"
    const requestedPlan = typeof body.plan === "string" ? body.plan.trim() : ""

    let initialPlan = "free"
    let isLicenseCovered = false

    if (requestedPlan) {
      const resolved = await resolveWorkspaceCreationPlan(session.user.id, requestedPlan, {
        allowPrivilegedPlan: isSuperAdmin,
      })
      if (!resolved.ok) {
        return NextResponse.json({ error: resolved.error }, { status: 400 })
      }
      initialPlan = resolved.plan
      isLicenseCovered = resolved.isLicenseCovered
    } else if (isSuperAdmin) {
      initialPlan = "starter"
    } else if (await hasAccountEnterpriseLicense(session.user.id)) {
      initialPlan = "enterprise"
      isLicenseCovered = true
    } else {
      const freeBinding = await validateWorkspacePlanBinding(session.user.id, "free").catch(() => ({
        allowed: true,
        message: "OK",
      }))
      if (freeBinding.allowed) {
        initialPlan = "free"
      } else {
        const workspacePlanModel = (db as unknown as {
          workspacePlan?: {
            findMany?: (args: {
              where: { isActive: boolean; slug: { not: string } }
              orderBy: { price: "asc" }
              select: { slug: boolean }
            }) => Promise<{ slug: string }[]>
          }
        }).workspacePlan
        const paidPlans = workspacePlanModel?.findMany
          ? await workspacePlanModel
              .findMany({
                where: { isActive: true, slug: { not: "free" } },
                orderBy: { price: "asc" },
                select: { slug: true },
              })
              .catch(() => [])
          : []
        const firstStandardPaid = paidPlans.find((p) => !isPrivilegedWorkspacePlan(p.slug))
        initialPlan = firstStandardPaid?.slug?.toLowerCase() || "starter"
      }
    }

    const isActiveImmediately = initialPlan === "free" || isLicenseCovered

    const creation = await withWorkspaceCreation(session.user.id, initialPlan, async (tx) => {
      const newTenant = await tx.tenant.create({
        data: {
          name: name.trim(),
          slug,
          description: body.description || null,
          plan: initialPlan,
          status: "active",
        },
      })

      // Add creator as owner
      await tx.tenantMember.create({
        data: {
          tenantId: newTenant.id,
          userId: session.user.id,
          role: "owner",
        },
      })

      if (tx.subscription?.create) {
        const trialEndDate = new Date()
        trialEndDate.setDate(trialEndDate.getDate() + 7)
        await tx.subscription.create({
          data: {
            userId: session.user.id,
            tenantId: newTenant.id,
            plan: initialPlan,
            status: isActiveImmediately ? "active" : "trialing",
            currentPeriodStart: new Date(),
            currentPeriodEnd: isActiveImmediately ? null : trialEndDate,
          },
        })
      }

      return newTenant
    })
    if (!creation.ok) return NextResponse.json({ error: creation.error }, { status: 403 })
    const tenant = creation.value

    await ensureSiteSettings(tenant.id, tenant.name).catch((err) =>
      console.warn(`[tenant/create] Failed to ensure site-settings for ${tenant.id}:`, err)
    )
    await seedDefaultTenantSchema(tenant.id).catch((err) =>
      console.warn(`[tenant/create] Failed to seed default schema for ${tenant.id}:`, err)
    )
    await ensurePublicSubdomainToken(tenant.id).catch((err) =>
      console.warn(`[tenant/create] Failed to generate public subdomain token for ${tenant.id}:`, err)
    )

    return NextResponse.json({
      success: true,
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
      },
    })
  } catch (err) {
    console.error("Error creating tenant:", err)
    return NextResponse.json({ error: "Failed to create workspace" }, { status: 500 })
  }
}
