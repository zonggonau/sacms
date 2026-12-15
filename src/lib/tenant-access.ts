import { Session } from "next-auth"
import { db } from "@/lib/database"
import { isPlatformStaff } from "@/lib/platform-roles"

export interface TenantAccess {
  tenantId: string
  userId: string
  role: string
  customPermissions?: string[] | null
  tenant: {
    id: string
    name: string
    slug: string
    plan: string
    status?: string
  }
}

/**
 * Returns false when a workspace is suspended/inactive for regular tenant members.
 * Platform staff (super_admin, developer) retain administrative access.
 */
export function isWorkspaceActiveForActor(
  access: Pick<TenantAccess, "tenant">,
  userRole?: string | null,
): boolean {
  const status = access.tenant?.status
  return !status || status === "active" || isPlatformStaff(userRole)
}

/**
 * Resolves tenant access for a user.
 * Super admins and developers (platform staff — see lib/platform-roles.ts)
 * can access any tenant without a membership record.
 * Returns null if the user has no access to the tenant.
 */
export async function getTenantAccess(
  session: Session | null | undefined,
  tenantIdOrSlug: string
): Promise<TenantAccess | null> {
  if (!session?.user?.id) return null
  // Platform staff (super_admin, developer) can access any non-deleted tenant
  if (isPlatformStaff(session.user.role)) {
    const tenant = await db.tenant.findFirst({
      where: {
        status: { notIn: ["deleting", "deleted"] },
        OR: [
          { id: tenantIdOrSlug },
          { slug: tenantIdOrSlug }
        ]
      },
      select: { id: true, name: true, slug: true, plan: true, status: true },
    })
    if (!tenant) return null
    return { 
      tenantId: tenant.id, 
      userId: session.user.id,
      role: "owner",
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        plan: tenant.plan,
        status: tenant.status,
      },
    }
  }

  // Regular users need a membership on a non-deleted tenant
  const membership = await db.tenantMember.findFirst({
    where: {
      userId: session.user.id,
      tenant: { status: { notIn: ["deleting", "deleted"] } },
      OR: [
        { tenantId: tenantIdOrSlug },
        { tenant: { slug: tenantIdOrSlug } }
      ]
    },
    select: {
      tenantId: true,
      role: true,
      customPermissions: true,
      tenant: {
        select: {
          id: true,
          name: true,
          slug: true,
          plan: true,
          status: true,
        }
      }
    },
  })

  if (!membership || !membership.tenant) return null
  return { 
    tenantId: membership.tenantId, 
    userId: session.user.id,
    role: membership.role,
    customPermissions: Array.isArray(membership.customPermissions)
      ? (membership.customPermissions as string[])
      : null,
    tenant: membership.tenant,
  }
}
