import { Suspense } from "react"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { redirect } from "next/navigation"
import { db, getTenantDbById } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import { MembersClient } from "./members-client"
import { Skeleton } from "@/components/ui/skeleton"
import { ensureSystemRoles } from "@/lib/permissions-engine"
import { readMemberFields } from "@/lib/member-fields"
import { Metadata } from "next"

export const metadata: Metadata = { title: "Pengguna Aplikasi" }

export default async function MembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenant: string }>
  searchParams: Promise<{ role?: string }>
}) {
  const [{ tenant: tenantSlug }, { role: roleParam }] = await Promise.all([params, searchParams])
  const initialRoleFilter =
    typeof roleParam === "string" && /^[a-z0-9-]{1,60}$/.test(roleParam.trim()) && roleParam.trim() !== "public"
      ? roleParam.trim()
      : "all"
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect("/auth/login")

  const access = await getTenantAccess(session, tenantSlug)
  if (!access || !isWorkspaceAdmin(access.role)) redirect(`/dashboard/${tenantSlug}/cms`)

  const tenantDb = await getTenantDbById(access.tenantId)
  await ensureSystemRoles(access.tenantId, tenantDb)

  const listWhere = {
    tenantId: access.tenantId,
    ...(initialRoleFilter !== "all" ? { role: initialRoleFilter } : {}),
  }

  const [members, roles, total, statusGroups, tenant] = await Promise.all([
    tenantDb.member.findMany({
      where: listWhere,
      select: {
        id: true,
        email: true,
        name: true,
        avatar: true,
        role: true,
        status: true,
        metadata: true,
        createdAt: true,
        lastLoginAt: true,
        emailVerified: true,
      },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
    tenantDb.memberRole.findMany({
      where: { tenantId: access.tenantId },
      select: { id: true, name: true, slug: true, isSystem: true },
      orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
    }),
    tenantDb.member.count({ where: listWhere }),
    tenantDb.member.groupBy({
      by: ["status"],
      where: { tenantId: access.tenantId },
      _count: true,
    }),
    db.tenant.findUnique({
      where: { id: access.tenantId },
      select: {
        slug: true,
        allowMemberRegistration: true,
        requireMemberEmailVerification: true,
        memberEmailConfirmationRedirect: true,
        memberPasswordResetRedirect: true,
        allowedAuthOrigins: true,
        memberFields: true,
        memberDefaultRole: true,
      },
    }),
  ])

  const stats = {
    total: 0,
    active: 0,
    pending_verification: 0,
    suspended: 0,
  }
  for (const row of statusGroups) {
    stats.total += row._count
    if (row.status === "active") stats.active = row._count
    else if (row.status === "pending_verification") stats.pending_verification = row._count
    else if (row.status === "suspended") stats.suspended = row._count
  }

  const serializedMembers = members.map((m) => ({
    id: m.id,
    email: m.email,
    name: m.name,
    avatar: m.avatar,
    role: m.role,
    status: m.status,
    metadata: (m.metadata && typeof m.metadata === "object" && !Array.isArray(m.metadata)
      ? (m.metadata as Record<string, unknown>)
      : {}),
    createdAt: m.createdAt.toISOString(),
    lastLoginAt: m.lastLoginAt ? m.lastLoginAt.toISOString() : null,
    emailVerified: m.emailVerified ? m.emailVerified.toISOString() : null,
  }))

  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <MembersClient
        tenantSlug={tenantSlug}
        canonicalSlug={tenant?.slug ?? access.tenant.slug}
        initialMembers={serializedMembers}
        roles={roles}
        total={total}
        initialStats={stats}
        initialRoleFilter={initialRoleFilter}
        policy={{
          allowMemberRegistration: tenant?.allowMemberRegistration ?? true,
          requireMemberEmailVerification: tenant?.requireMemberEmailVerification ?? false,
          memberEmailConfirmationRedirect: tenant?.memberEmailConfirmationRedirect ?? "",
          memberPasswordResetRedirect: tenant?.memberPasswordResetRedirect ?? "",
          allowedAuthOrigins: tenant?.allowedAuthOrigins ?? [],
          memberDefaultRole: tenant?.memberDefaultRole ?? "authenticated",
        }}
        memberFields={readMemberFields(tenant?.memberFields)}
      />
    </Suspense>
  )
}
