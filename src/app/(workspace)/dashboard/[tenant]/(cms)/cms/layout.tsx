import type { Metadata } from "next"
import { getServerSession } from "next-auth"
import { studioModelWhere } from "@/lib/content/studio-visibility"
import { authOptions } from "@/lib/auth"
import { db, getTenantDb } from "@/lib/database"
import { redirect, notFound } from "next/navigation"
import { CMSSidebar } from "@/components/cms/cms-sidebar"
import { getTenantAccess } from "@/lib/tenant-access"
import { isEnterpriseTenant } from "@/lib/license"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import { TenantDatabaseUnavailableError } from "@/lib/tenant-database-error"
import { WorkspaceDbUnavailable } from "@/components/dashboard/workspace-db-unavailable"
import { Card, CardContent } from "@/components/ui/card"
import { ShieldAlert } from "lucide-react"

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: {
      template: "%s | CMS Studio — SaCMS",
      default: "CMS Content Studio | SaCMS",
    },
  }
}

function dedupeBySlugPreferLocal<T extends { slug: string; tenantId?: string | null }>(items: T[]): T[] {
  const bySlug = new Map<string, T>()
  for (const item of items) {
    const existing = bySlug.get(item.slug)
    if (!existing || (item.tenantId != null && existing.tenantId == null)) {
      bySlug.set(item.slug, item)
    }
  }
  return Array.from(bySlug.values())
}

export default async function CMSLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ tenant: string }>
}) {
  const session = await getServerSession(authOptions)
  const { tenant: tenantIdOrSlug } = await params

  if (!session?.user) {
    redirect("/auth/login")
  }

  const access = await getTenantAccess(session, tenantIdOrSlug)

  const allowedRoles = ["owner", "admin", "editor", "author", "contributor", "viewer", "super_admin", "developer"]

  if (!access) {
    const fallbackMembership = await db.tenantMember.findFirst({
      where: {
        userId: session.user.id,
        tenant: { status: { not: "deleting" } },
      },
      include: { tenant: true },
    })

    if (fallbackMembership) {
      redirect(`/dashboard/${fallbackMembership.tenant.slug || fallbackMembership.tenant.id}/cms`)
    }

    redirect("/dashboard")
  }

  if (!allowedRoles.includes(access.role)) {
    notFound()
  }

  const tenant = access.tenant
  const tenantId = tenant.id
  const tenantSlug = tenant.slug || tenant.id
  const canManageWorkspace = isWorkspaceAdmin(access.role)

  // Check license against workspace owner (not the currently logged-in staff editor)
  const tenantMeta = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, ownerId: true },
  })
  const enterprise = await isEnterpriseTenant(tenantId, tenantMeta?.ownerId || session.user.id)

  const isSuspended = tenantMeta?.status === "suspended"
  let isExpired = false
  if (!enterprise) {
    const activeSub = await db.subscription.findFirst({
      where: {
        tenantId,
        status: "active",
        currentPeriodEnd: { not: null },
      },
      orderBy: { currentPeriodEnd: "desc" },
      select: { currentPeriodEnd: true },
    })

    isExpired = Boolean(
      activeSub?.currentPeriodEnd && new Date(activeSub.currentPeriodEnd).getTime() <= Date.now(),
    )
  }

  if (isSuspended || isExpired) {
    if (canManageWorkspace) {
      redirect(`/dashboard/${tenantSlug}/subscriptions?expired=true`)
    }
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-muted/10">
        <Card className="w-full max-w-md rounded-2xl border-amber-500/30 shadow-sm">
          <CardContent className="p-6 text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h1 className="text-base font-bold text-foreground">
              {isSuspended ? "Workspace Sedang Ditangguhkan" : "Langganan Workspace Berakhir"}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Akses CMS Studio sementara dijeda. Hubungi Owner atau Admin workspace{" "}
              <span className="font-semibold text-foreground">{tenant.name}</span> untuk mengaktifkan kembali langganan.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  let availableContentTypes: { id: string; name: string; slug: string; groupId: string | null; groupOrder: number }[] = []
  let availableSingleTypes: { id: string; name: string; slug: string }[] = []
  let contentTypeGroups: { id: string; name: string; parentId: string | null; order: number }[] = []
  let dbUnavailable = false

  try {
    const tenantDb = await getTenantDb(tenantId)
    const where = studioModelWhere(tenantId)
    const [rawContentTypes, rawSingleTypes, groups] = await Promise.all([
      tenantDb.contentType.findMany({
        where,
        select: { id: true, name: true, slug: true, tenantId: true, groupId: true, groupOrder: true },
        orderBy: { updatedAt: "desc" },
      }),
      canManageWorkspace
        ? tenantDb.singleType.findMany({
            where,
            select: { id: true, name: true, slug: true, tenantId: true },
            orderBy: { updatedAt: "desc" },
          })
        : Promise.resolve([]),
      tenantDb.contentTypeGroup.findMany({
        where: { tenantId },
        select: { id: true, name: true, parentId: true, order: true },
        orderBy: { order: "asc" },
      }),
    ])
    availableContentTypes = dedupeBySlugPreferLocal(rawContentTypes).map(({ id, name, slug, groupId, groupOrder }) => ({
      id,
      name,
      slug,
      groupId,
      groupOrder,
    }))
    availableSingleTypes = dedupeBySlugPreferLocal(rawSingleTypes).map(({ id, name, slug }) => ({
      id,
      name,
      slug,
    }))
    contentTypeGroups = groups
  } catch (error) {
    if (error instanceof TenantDatabaseUnavailableError) {
      dbUnavailable = true
    } else {
      throw error
    }
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden md:flex-row">
      <CMSSidebar
        tenantId={tenantSlug}
        contentTypes={availableContentTypes}
        contentTypeGroups={contentTypeGroups}
        singleTypes={availableSingleTypes}
        user={session.user}
        userRole={access.role}
      />
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-muted/10">
        {dbUnavailable ? (
          <WorkspaceDbUnavailable
            tenantSlug={tenantSlug}
            canManageOwnerInfra={canManageWorkspace}
          />
        ) : (
          children
        )}
      </main>
    </div>
  )
}
