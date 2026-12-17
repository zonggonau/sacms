"use server"

import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { provisionTenant } from "@/lib/tenant-provisioning"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { removeWorkspace } from "@/lib/workspace-deletion"
import { revalidatePath } from "next/cache"
import { createTenantForUser, createTenantSchema } from "@/lib/tenant-creation"

export async function createTenantAction(data: unknown) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const validation = createTenantSchema.safeParse(data)
    if (!validation.success) {
      return { error: "Invalid data provided." }
    }

    return await createTenantForUser(session.user.id, validation.data, {
      allowPrivilegedPlan: session.user.role === "super_admin",
    })
  } catch (error) {
    console.error("Error creating tenant:", error)
    return { error: "Internal server error" }
  }
}

export async function applyTemplateAction(tenantIdOrSlug: string, templateId: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const tenant = await db.tenant.findFirst({
      where: {
        OR: [{ id: tenantIdOrSlug }, { slug: tenantIdOrSlug }]
      }
    })

    if (!tenant) return { error: "Tenant not found" }
    const tenantId = tenant.id

    // Check if user is owner or admin of this tenant
    const membership = await db.tenantMember.findFirst({
      where: {
        tenantId,
        userId: session.user.id,
        role: { in: ["owner", "admin"] }
      }
    })

    if (!membership) {
      return { error: "Forbidden: Only workspace owner or admin can apply templates." }
    }

    // Call provisionTenant to apply the template safely (it skips existing slugs)
    await provisionTenant(tenantId, undefined, templateId)

    await logAudit({
      userId: session.user.id,
      tenantId,
      action: AuditAction.CONTENT_UPDATED,
      entity: "schema",
      entityId: tenantId,
      data: { templateId }
    })

    // Revalidate the CTB paths
    revalidatePath(`/dashboard/${tenant.slug}/developer/schema`)
    revalidatePath(`/dashboard/${tenant.slug}/developer/content-types`)

    return { success: true }
  } catch (error: any) {
    console.error("[ApplyTemplateAction] Error:", error)
    return { error: error.message || "Failed to apply template" }
  }
}

export async function deleteTenantAction(tenantId: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const member = await db.tenantMember.findFirst({
      where: {
        tenantId,
        userId: session.user.id,
        role: "owner"
      },
      include: { tenant: true }
    })

    if (!member && session.user.role !== "super_admin") {
      return { error: "Only owners can delete a workspace" }
    }

    const tenant = member?.tenant || await db.tenant.findUnique({ where: { id: tenantId } })
    if (!tenant) return { error: "Tenant not found" }

    const { getGlobalWorkspaceId } = await import("@/lib/settings")
    const globalTenantId = await getGlobalWorkspaceId()
    if ((tenant.slug === globalTenantId || tenant.id === globalTenantId) && session.user.role !== "super_admin") {
      return { error: "Global tenant can only be deleted by Super Admin" }
    }

    const activeSub = await db.subscription.findFirst({
      where: {
        tenantId,
        status: { in: ["active", "trialing"] },
        plan: { not: "free" }
      }
    })

    if (activeSub) {
      return { error: "Cannot delete an active paid workspace. Please cancel your subscription or contact support first." }
    }

    await removeWorkspace(tenant)

    logAudit({
      userId: session.user.id,
      action: AuditAction.TENANT_DELETED,
      entity: "Tenant",
      entityId: tenantId,
      data: { name: tenant.name },
    })

    revalidatePath("/dashboard")
    return { success: true }
  } catch (error) {
    console.error("Error deleting tenant:", error)
    return { error: "Internal server error" }
  }
}

export async function getGlobalWorkspaceIdAction() {
  const { getGlobalWorkspaceId } = await import("@/lib/settings");
  return await getGlobalWorkspaceId();
}

export async function checkWorkspaceAccessAction(targetTenantId?: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return { allowed: false, redirectUrl: "/login" }
    }

    const { getTenantAccess } = await import("@/lib/tenant-access")

    // Case 1: Checking access to /dashboard (workspace manager selection page)
    if (!targetTenantId) {
      return { allowed: true, redirectUrl: "/dashboard" }
    }

    // Case 2: Checking access to a specific target tenant workspace
    const access = await getTenantAccess(session, targetTenantId)
    if (!access) {
      return { allowed: false, error: "Access denied. You do not have permission for this workspace." }
    }

    return { allowed: true, redirectUrl: `/dashboard/${access.tenantId}` }
  } catch (error) {
    console.error("Error checking workspace access:", error)
    return { allowed: false, error: "Failed to check workspace access." }
  }
}
