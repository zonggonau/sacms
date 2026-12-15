import { db } from "@/lib/database"
import { randomBytes } from "crypto"
import { provisionTenant } from "@/lib/tenant-provisioning"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { withWorkspaceCreation } from "@/lib/workspace-creation-limit"
import { INSTANCE_LICENSE_ID, isEnterpriseTenant } from "@/lib/license"

export const createTenantSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional(),
  plan: z.string().optional(),
  aiPrompt: z.string().max(2000).optional(),
  websiteType: z.string().optional(),
  addons: z.array(z.string()).optional(),
})

const PRIVILEGED_PLAN_SLUGS = new Set(["enterprise", "dedicated", "custom", "unlimited"])
const STANDARD_PAID_FALLBACK_SLUGS = new Set(["starter", "standar", "pro", "business"])

export function isPrivilegedWorkspacePlan(slug: string): boolean {
  const normalized = slug.trim().toLowerCase()
  return (
    PRIVILEGED_PLAN_SLUGS.has(normalized) ||
    normalized.includes("enterprise") ||
    normalized.includes("dedicated")
  )
}

export async function hasAccountEnterpriseLicense(userId: string): Promise<boolean> {
  try {
    if (await isEnterpriseTenant(INSTANCE_LICENSE_ID)) return true
    if (await isEnterpriseTenant(userId)) return true
  } catch {
    // License lookup unavailable (e.g. mocked DB in unit tests)
  }
  return false
}

export type ResolvedWorkspacePlan =
  | { ok: true; plan: string; isLicenseCovered: boolean }
  | { ok: false; error: string }

/**
 * Resolves and validates the workspace plan for self-service creation.
 * - Super admins may assign any requested plan.
 * - Accounts covered by an active Enterprise License automatically receive `"enterprise"`.
 * - Regular accounts may pick `"free"` (subject to `validateWorkspacePlanBinding`) or any
 *   active non-privileged paid plan from `WorkspacePlan` (starts as a 7-day trial, and
 *   automatically locks via SubscriptionGate + suspend-tenants cron unless paid via Midtrans).
 * - Client-injected privileged slugs (`enterprise`, `dedicated`, `custom`, `unlimited`)
 *   and inactive/unknown slugs are rejected.
 */
export async function resolveWorkspaceCreationPlan(
  userId: string,
  requestedPlan: string | undefined,
  options?: { allowPrivilegedPlan?: boolean },
): Promise<ResolvedWorkspacePlan> {
  const normalized = (requestedPlan ?? "").trim().toLowerCase()

  if (options?.allowPrivilegedPlan) {
    return {
      ok: true,
      plan: normalized || "free",
      isLicenseCovered: normalized === "enterprise",
    }
  }

  const enterpriseLicensed = await hasAccountEnterpriseLicense(userId)
  if (enterpriseLicensed) {
    return { ok: true, plan: "enterprise", isLicenseCovered: true }
  }

  if (!normalized || normalized === "free") {
    return { ok: true, plan: "free", isLicenseCovered: false }
  }

  if (isPrivilegedWorkspacePlan(normalized)) {
    return {
      ok: false,
      error: "Paket Enterprise/Dedicated hanya tersedia melalui aktivasi Lisensi Enterprise atau oleh Super Admin.",
    }
  }

  const workspacePlanModel = (db as unknown as {
    workspacePlan?: {
      findUnique?: (args: { where: { slug: string }; select: { slug: boolean; isActive: boolean } }) => Promise<{ slug: string; isActive: boolean } | null>
      count?: (args: { where: { isActive: boolean } }) => Promise<number>
    }
  }).workspacePlan

  if (workspacePlanModel?.findUnique) {
    const dbPlan = await workspacePlanModel
      .findUnique({ where: { slug: normalized }, select: { slug: true, isActive: true } })
      .catch(() => null)

    if (dbPlan) {
      if (!dbPlan.isActive) {
        return { ok: false, error: "Paket workspace yang dipilih sedang tidak aktif." }
      }
      if (isPrivilegedWorkspacePlan(dbPlan.slug)) {
        return {
          ok: false,
          error: "Paket Enterprise/Dedicated hanya tersedia melalui aktivasi Lisensi Enterprise atau oleh Super Admin.",
        }
      }
      return { ok: true, plan: dbPlan.slug.toLowerCase(), isLicenseCovered: false }
    }

    const activeCatalogCount = workspacePlanModel.count
      ? await workspacePlanModel.count({ where: { isActive: true } }).catch(() => 0)
      : 0

    if (activeCatalogCount > 0) {
      return { ok: false, error: "Paket workspace tidak valid atau tidak tersedia." }
    }
  }

  if (STANDARD_PAID_FALLBACK_SLUGS.has(normalized)) {
    return { ok: true, plan: normalized, isLicenseCovered: false }
  }

  return { ok: false, error: "Paket workspace tidak valid atau tidak tersedia." }
}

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
 * Self-service paid workspaces start with a 7-day `"trialing"` subscription (locked by
 * SubscriptionGate + suspend-tenants cron unless paid via Midtrans); client-supplied
 * addons are never granted for free at creation and must be purchased via verified checkout.
 */
export async function createTenantForUser(
  userId: string,
  data: z.infer<typeof createTenantSchema>,
  options?: { allowPrivilegedPlan?: boolean },
): Promise<{ error: string } | { success: true; tenantId: string }> {
  const { name, description, plan: requestedPlan, aiPrompt, websiteType } = data
  const resolved = await resolveWorkspaceCreationPlan(userId, requestedPlan, options)
  if (!resolved.ok) return { error: resolved.error }

  const { plan, isLicenseCovered } = resolved
  const isActiveImmediately = plan === "free" || isLicenseCovered

  const slug = await generateUniqueSlug()

  const creation = await withWorkspaceCreation(userId, plan, async (tx) => {
    const newTenant = await tx.tenant.create({
      data: {
        name,
        slug,
        description,
        plan,
        status: "provisioning",
        ownerId: userId,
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
        status: isActiveImmediately ? "active" : "trialing",
        currentPeriodStart: new Date(),
        currentPeriodEnd: isActiveImmediately ? null : trialEndDate,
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
