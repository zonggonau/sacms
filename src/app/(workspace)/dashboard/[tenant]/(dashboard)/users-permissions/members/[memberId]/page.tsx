import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { notFound, redirect } from "next/navigation"
import { db, getTenantDbById } from "@/lib/database"
import { readMemberFields } from "@/lib/member-fields"
import { getTenantAccess } from "@/lib/tenant-access"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import { ensureSystemRoles } from "@/lib/permissions-engine"
import { MemberDetailClient } from "./member-detail-client"
import { Metadata } from "next"

export const metadata: Metadata = { title: "Detail Pengguna Aplikasi" }

export default async function MemberDetailPage({
  params,
}: {
  params: Promise<{ tenant: string; memberId: string }>
}) {
  const { tenant: tenantSlug, memberId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect("/auth/login")

  const access = await getTenantAccess(session, tenantSlug)
  if (!access || !isWorkspaceAdmin(access.role)) redirect(`/dashboard/${tenantSlug}/cms`)

  const tenantDb = await getTenantDbById(access.tenantId)
  await ensureSystemRoles(access.tenantId, tenantDb)

  const [member, sessions, roles] = await Promise.all([
    tenantDb.member.findFirst({
      where: { id: memberId, tenantId: access.tenantId },
      select: {
        id: true,
        email: true,
        name: true,
        avatar: true,
        role: true,
        status: true,
        metadata: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        emailVerified: true,
      },
    }),
    tenantDb.memberSession.findMany({
      where: { memberId, tenantId: access.tenantId },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        expiresAt: true,
        revokedAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    tenantDb.memberRole.findMany({
      where: { tenantId: access.tenantId },
      select: { id: true, name: true, slug: true, isSystem: true },
      orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
    }),
  ])

  if (!member) notFound()
  const tenant = await db.tenant.findUnique({ where: { id: access.tenantId }, select: { memberFields: true } })

  return (
    <MemberDetailClient
      tenantSlug={tenantSlug}
      memberFields={readMemberFields(tenant?.memberFields)}
      roles={roles.filter((r) => r.slug !== "public")}
      initialMember={{
        id: member.id,
        email: member.email,
        name: member.name,
        avatar: member.avatar,
        role: member.role,
        status: member.status,
        metadata:
          member.metadata && typeof member.metadata === "object" && !Array.isArray(member.metadata)
            ? (member.metadata as Record<string, unknown>)
            : {},
        createdAt: member.createdAt.toISOString(),
        updatedAt: member.updatedAt.toISOString(),
        lastLoginAt: member.lastLoginAt ? member.lastLoginAt.toISOString() : null,
        emailVerified: member.emailVerified ? member.emailVerified.toISOString() : null,
      }}
      initialSessions={sessions.map((s) => ({
        id: s.id,
        userAgent: s.userAgent,
        ipAddress: s.ipAddress,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
      }))}
    />
  )
}
