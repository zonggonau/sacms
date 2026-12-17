import { Suspense } from "react"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { redirect } from "next/navigation"
import { getTenantDbById } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import { RolesClient } from "./roles-client"
import { Skeleton } from "@/components/ui/skeleton"
import { ensureSystemRoles, type ContentAction } from "@/lib/permissions-engine"
import { EXCLUDE_PLATFORM_CONTENT_TYPES } from "@/lib/platform-content-types"
import { Metadata } from "next"

export const metadata: Metadata = { title: "Peran & Perizinan" }

export default async function RolesPage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: tenantSlug } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect("/auth/login")

  const access = await getTenantAccess(session, tenantSlug)
  if (!access || !isWorkspaceAdmin(access.role)) redirect(`/dashboard/${tenantSlug}/cms`)

  // MemberRole, MemberRolePermission, Member, and ContentType all resolve on
  // the tenant's own database (shared pool or dedicated enterprise DB).
  const tenantDb = await getTenantDbById(access.tenantId)
  await ensureSystemRoles(access.tenantId, tenantDb)

  const [roles, contentTypes, memberCounts] = await Promise.all([
    tenantDb.memberRole.findMany({
      where: { tenantId: access.tenantId },
      include: {
        permissions: {
          select: { contentTypeSlug: true, action: true, granted: true, conditions: true },
          orderBy: [{ contentTypeSlug: "asc" }, { action: "asc" }],
        },
        _count: { select: { permissions: true } },
      },
      orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
      take: 100,
    }),
    tenantDb.contentType.findMany({
      where: {
        OR: [
          { tenantId: access.tenantId },
          {
            tenantId: null,
            ...EXCLUDE_PLATFORM_CONTENT_TYPES,
            OR: [
              { tenants: { none: {} } },
              { tenants: { some: { tenantId: access.tenantId, enabled: true } } },
            ],
          },
        ],
      },
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
      take: 200,
    }),
    tenantDb.member.groupBy({
      by: ["role"],
      where: { tenantId: access.tenantId },
      _count: true,
    }),
  ])

  const countMap = Object.fromEntries(memberCounts.map((r) => [r.role, r._count]))

  const serializedRoles = roles.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    isSystem: r.isSystem,
    memberCount: countMap[r.slug] ?? 0,
    permissions: r.permissions.map((p) => ({
      contentTypeSlug: p.contentTypeSlug,
      action: p.action as ContentAction,
      granted: p.granted,
      conditions:
        p.conditions && typeof p.conditions === "object" && !Array.isArray(p.conditions)
          ? (p.conditions as { owner?: boolean })
          : null,
    })),
    _count: { permissions: r._count.permissions },
  }))

  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <RolesClient
        tenantSlug={tenantSlug}
        roles={serializedRoles}
        contentTypes={contentTypes}
      />
    </Suspense>
  )
}
