import { db } from "@/lib/database"
import { randomBytes } from "crypto"
import { provisionTenant } from "@/lib/tenant-provisioning"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { withWorkspaceCreation } from "@/lib/workspace-creation-limit"

export const createTenantSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional(),
  plan: z.string().optional(),
  aiPrompt: z.string().max(2000).optional(),
  websiteType: z.string().optional(),
  addons: z.array(z.string()).optional(),
})

async function generateUniqueSlug(): Promise<string> {
  const slug = randomBytes(8).toString("hex") // 16 characters
  const existing = await db.tenant.findUnique({ where: { slug } })
  if (existing) {
    return generateUniqueSlug()
  }
  return slug
}

/**
 * Core tenant-creation logic (server-only module — NOT a `"use server"` Server Action).
 * Self-service workspaces always start on the `"free"` plan; paid plans and addons
 * are only granted via verified payment fulfillment or explicit super-admin overrides.
 */
export async function createTenantForUser(
  userId: string,
  data: z.infer<typeof createTenantSchema>,
  options?: { allowPrivilegedPlan?: boolean },
): Promise<{ error: string } | { success: true; tenantId: string }> {
  const { name, description, plan: requestedPlan, aiPrompt, websiteType } = data
  const plan =
    options?.allowPrivilegedPlan && requestedPlan
      ? requestedPlan.trim().toLowerCase()
      : "free"

  const slug = await generateUniqueSlug()

  const creation = await withWorkspaceCreation(userId, plan, async (tx) => {
    const newTenant = await tx.tenant.create({
      data: {
        name,
        slug,
        description,
        plan,
        status: "provisioning",
      },
    })

    await tx.tenantMember.create({
      data: {
        tenantId: newTenant.id,
        userId,
        role: "owner",
      },
    })

    const trialEndDate = new Date()
    trialEndDate.setDate(trialEndDate.getDate() + 7)

    await tx.subscription.create({
      data: {
        userId,
        tenantId: newTenant.id,
        plan,
        status: plan === "free" ? "active" : "trialing",
        currentPeriodStart: new Date(),
        currentPeriodEnd: plan === "free" ? null : trialEndDate,
      },
    })

    return newTenant
  })
  if (!creation.ok) return { error: creation.error }
  const tenant = creation.value

  // Run provisioning in background
  provisionTenant(tenant.id, aiPrompt, websiteType).catch((err) => {
    console.error(`[Tenant Provisioning Error] ${tenant.id}:`, err)
  })

  await logAudit({
    tenantId: tenant.id,
    userId,
    action: AuditAction.TENANT_CREATED,
    entity: "Tenant",
    entityId: tenant.id,
    data: { name, slug, plan },
  })

  revalidatePath("/dashboard")
  return { success: true, tenantId: tenant.id }
}
