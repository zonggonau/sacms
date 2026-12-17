import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getTenantDb, type Prisma, type SchemaField } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"
import { isWorkspaceAdmin, PERMISSIONS, roleHasPermission } from "@/lib/rbac/staff"
import { redirect } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Database,
  FileText,
  ImageIcon,
  PenTool,
  Clock,
  ArrowRight,
  Sparkles,
  Plus,
} from "lucide-react"
import Link from "next/link"
import { cn } from "@/lib/utils"
import { CONTENT_STATUSES, type WorkflowStatus } from "@/lib/content-workflow-rules"
import { studioModelWhere } from "@/lib/content/studio-visibility"
import { extractEntryLabel } from "@/lib/relation-labels"
import { parseSchemaFieldOptions } from "@/actions/content-pipeline"
import { isFieldVisible } from "@/lib/field-visibility"
import { WorkflowStatusBadge } from "@/components/content/workflow-status"
import { TenantDatabaseUnavailableError } from "@/lib/tenant-database-error"
import { WorkspaceDbUnavailable } from "@/components/dashboard/workspace-db-unavailable"

const workflowLabels: Record<WorkflowStatus, [label: string, dot: string]> = {
  DRAFT: ["Draft", "bg-muted-foreground/60"],
  IN_REVIEW: ["In Review", "bg-amber-500"],
  APPROVED: ["Approved", "bg-blue-500"],
  SCHEDULED: ["Scheduled", "bg-purple-500"],
  PUBLISHED: ["Published", "bg-emerald-500"],
  ARCHIVED: ["Archived", "bg-muted-foreground"],
  REJECTED: ["Rejected", "bg-red-500"],
}

function recentEntryTitle(id: string, value: Prisma.JsonValue, fields: Pick<SchemaField, "slug" | "type" | "options">[]) {
  let data = value
  if (typeof data === "string") {
    try {
      data = JSON.parse(data)
    } catch {
      data = null
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return "Entri Tanpa Judul"

  const visibleScalarFields = parseSchemaFieldOptions(fields).filter(
    (field) =>
      field.type !== "password" &&
      field.type !== "relation" &&
      field.type !== "media" &&
      field.type !== "mediaMultiple" &&
      field.type !== "component" &&
      field.type !== "repeater" &&
      field.showInCms &&
      isFieldVisible(field, data),
  )
  const values = Object.fromEntries(
    visibleScalarFields.map(({ slug }) => [slug, (data as Record<string, unknown>)[slug]]),
  )
  return extractEntryLabel(values, id)
}

export default async function CMSDashboardPage({
  params,
}: {
  params: Promise<{ tenant: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect("/auth/login")

  const { tenant: tenantParam } = await params

  const access = await getTenantAccess(session, tenantParam)
  if (!access) redirect("/dashboard")

  const tenantId = access.tenantId
  const tenantSlug = access.tenant.slug || tenantParam
  const canReadContent = roleHasPermission(access.role, PERMISSIONS.CONTENT_READ)
  const canCreateContent = roleHasPermission(access.role, PERMISSIONS.CONTENT_CREATE)

  let tenantDb: Awaited<ReturnType<typeof getTenantDb>>
  try {
    tenantDb = await getTenantDb(tenantSlug)
  } catch (error) {
    if (error instanceof TenantDatabaseUnavailableError) {
      return (
        <WorkspaceDbUnavailable
          tenantSlug={tenantSlug}
          canManageOwnerInfra={isWorkspaceAdmin(access.role)}
        />
      )
    }
    throw error
  }

  const visibleCollections = studioModelWhere(tenantId)
  const visibleEntries = { tenantId, deletedAt: null, contentType: visibleCollections }

  let collections: Array<{ id: string; name: string; slug: string; description: string | null }> = []
  let totalCollectionsCount = 0
  let entriesByStatus: Array<{ status: string; _count: { _all: number } }> = []
  let entriesByType: Array<{ contentTypeId: string; _count: { _all: number } }> = []
  let mediaCount = 0
  let recentEntries: Array<{
    id: string
    data: Prisma.JsonValue
    status: string
    updatedAt: Date
    updatedBy: string | null
    contentType: {
      name: string
      slug: string
      schemaFields: Array<{ slug: string; type: string; options: Prisma.JsonValue }>
    }
  }> = []
  try {
    ;[collections, totalCollectionsCount, entriesByStatus, entriesByType, mediaCount, recentEntries] = await Promise.all([
      tenantDb.contentType.findMany({
        where: visibleCollections,
        select: { id: true, name: true, slug: true, description: true },
        orderBy: { updatedAt: "desc" },
        take: 12,
      }),
      tenantDb.contentType.count({ where: visibleCollections }),
      canReadContent
        ? tenantDb.contentEntry.groupBy({
            by: ["status"],
            where: visibleEntries,
            _count: { _all: true },
          })
        : Promise.resolve([]),
      canReadContent
        ? tenantDb.contentEntry.groupBy({
            by: ["contentTypeId"],
            where: visibleEntries,
            _count: { _all: true },
          })
        : Promise.resolve([]),
      tenantDb.media.count({ where: { tenantId } }).catch((err) => {
        console.error(`[CMS Dashboard] media.count failed for tenant ${tenantId}:`, err)
        return 0
      }),
      canReadContent
        ? tenantDb.contentEntry.findMany({
            where: visibleEntries,
            select: {
              id: true,
              data: true,
              status: true,
              updatedAt: true,
              updatedBy: true,
              contentType: {
                select: {
                  name: true,
                  slug: true,
                  schemaFields: { select: { slug: true, type: true, options: true } },
                },
              },
            },
            orderBy: { updatedAt: "desc" },
            take: 8,
          })
        : Promise.resolve([]),
    ])
  } catch (error) {
    if (error instanceof TenantDatabaseUnavailableError) {
      return (
        <WorkspaceDbUnavailable
          tenantSlug={tenantSlug}
          canManageOwnerInfra={isWorkspaceAdmin(access.role)}
        />
      )
    }
    throw error
  }

  // Recent activity shows every edit (including platform staff) so the feed is never
  // misleadingly empty while an admin is working on the workspace.
  const filteredRecentEntries = recentEntries.slice(0, 8)

  const statusMap = new Map(entriesByStatus.map(({ status, _count }) => [status, _count._all]))
  const countByType = new Map(entriesByType.map(({ contentTypeId, _count }) => [contentTypeId, _count._all]))
  const totalEntries = entriesByStatus.reduce((sum, row) => sum + row._count._all, 0)
  const firstCollection = collections[0]

  const stats = {
    contentTypeCount: totalCollectionsCount,
    totalEntries,
    mediaCount,
    recentEntries: filteredRecentEntries.map((e) => ({
      id: e.id,
      title: recentEntryTitle(e.id, e.data, e.contentType.schemaFields),
      status: e.status,
      contentType: e.contentType.name,
      contentTypeSlug: e.contentType.slug,
      updatedAt: e.updatedAt.toISOString(),
    })),
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Welcome & Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">
              CMS Content Studio
            </h1>
            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold px-2 py-0.5 rounded-full">
              {access.tenant.name || tenantSlug}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Halo {session.user.name?.split(" ")[0]}, kelola konten Anda hari ini. Tekan <kbd className="px-1 py-0.5 rounded border border-border text-[10px] font-mono">Ctrl+K</kbd> untuk lompat cepat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button asChild variant="outline" className="h-9 px-3 text-xs font-semibold rounded-xl border-border/80 bg-card hover:bg-muted/50">
            <Link href={`/dashboard/${tenantSlug}/cms/media`}>
              <ImageIcon className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
              Media Library
            </Link>
          </Button>

          {isWorkspaceAdmin(access.role) && (
            <Button asChild className="h-9 px-4 text-xs font-bold rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs transition-all">
              <Link href={`/dashboard/${tenantSlug}/developer/content-types`}>
                <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                Kelola Skema
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Mini Metric Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          {
            label: "Koleksi Tipe Konten",
            value: stats.contentTypeCount,
            icon: Database,
            color: "text-primary",
            bg: "bg-primary/10",
            href: firstCollection ? `/dashboard/${tenantSlug}/cms/content/${firstCollection.slug}` : undefined,
          },
          {
            label: "Total Entri Konten",
            value: stats.totalEntries,
            icon: FileText,
            color: "text-emerald-500",
            bg: "bg-emerald-500/10",
            href: firstCollection ? `/dashboard/${tenantSlug}/cms/content/${firstCollection.slug}` : undefined,
          },
          {
            label: "Aset Media Tersimpan",
            value: stats.mediaCount,
            icon: ImageIcon,
            color: "text-primary",
            bg: "bg-primary/10",
            href: `/dashboard/${tenantSlug}/cms/media`,
          },
        ].map((s) => {
          const inner = (
            <Card className={cn("border border-border/80 bg-card rounded-2xl shadow-xs transition-all", s.href && "hover:border-primary/40 hover:shadow-sm")}>
              <CardContent className="p-4 flex items-center justify-between">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-muted-foreground">{s.label}</p>
                  <p className="text-2xl font-black text-foreground">{s.value}</p>
                </div>
                <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center shrink-0", s.bg)}>
                  <s.icon className={cn("h-5 w-5", s.color)} />
                </div>
              </CardContent>
            </Card>
          )
          return s.href ? (
            <Link key={s.label} href={s.href}>
              {inner}
            </Link>
          ) : (
            <div key={s.label}>{inner}</div>
          )
        })}
      </div>

      {/* Quick-Launch Koleksi Anda */}
      {collections.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Koleksi Anda</h2>
            <div className="flex items-center gap-3">
              {isWorkspaceAdmin(access.role) && (
                <Link href={`/dashboard/${tenantSlug}/cms/single-types`} className="text-[11px] font-semibold text-primary hover:underline">
                  Halaman Statis
                </Link>
              )}
              <span className="text-[11px] text-muted-foreground">{stats.contentTypeCount} koleksi aktif</span>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {collections.slice(0, 8).map((ct) => (
              <Card key={ct.id} className="border border-border/80 bg-card rounded-2xl shadow-xs hover:border-primary/40 transition-all group">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/dashboard/${tenantSlug}/cms/content/${ct.slug}`}
                        className="text-sm font-bold text-foreground group-hover:text-primary transition-colors truncate block"
                      >
                        {ct.name}
                      </Link>
                      <p className="text-[11px] font-mono text-muted-foreground truncate">{ct.slug}</p>
                    </div>
                    <Badge variant="secondary" className="text-[10px] font-bold rounded-full shrink-0">
                      {countByType.get(ct.id) ?? 0}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    <Button asChild size="sm" variant="outline" className="flex-1 h-7 text-[11px] rounded-lg">
                      <Link href={`/dashboard/${tenantSlug}/cms/content/${ct.slug}`}>Buka</Link>
                    </Button>
                    {canCreateContent && (
                      <Button asChild size="sm" className="h-7 px-2.5 text-[11px] rounded-lg gap-1">
                        <Link href={`/dashboard/${tenantSlug}/cms/content/${ct.slug}/new`}>
                          <Plus className="h-3 w-3" /> Baru
                        </Link>
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Content Edits */}
        <Card className="lg:col-span-2 border border-border/80 bg-card rounded-2xl shadow-xs overflow-hidden">
          <CardHeader className="p-5 pb-3 border-b border-border/60">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-bold flex items-center gap-2 text-foreground">
                <Clock className="h-4 w-4 text-primary" /> Pembaruan Konten Terakhir
              </CardTitle>
              <Badge variant="outline" className="text-[10px] font-bold rounded-full px-2 py-0.5 border-border">
                Aktivitas Terbaru
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {stats.recentEntries.length === 0 ? (
              <div className="py-16 text-center text-muted-foreground space-y-2">
                <PenTool className="h-8 w-8 mx-auto opacity-30" />
                <p className="text-xs font-semibold text-foreground">Belum ada konten yang dibuat</p>
                <p className="text-[11px] text-muted-foreground max-w-xs mx-auto">Pilih koleksi konten untuk membuat entri pertama.</p>
              </div>
            ) : (
              <div className="divide-y divide-border/60">
                {stats.recentEntries.map((entry) => (
                  <div key={entry.id} className="p-3.5 px-5 flex items-center justify-between hover:bg-muted/30 transition-colors group">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-105 transition-transform shrink-0">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{entry.title}</p>
                        <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
                          {entry.contentType} · {new Date(entry.updatedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <WorkflowStatusBadge status={entry.status} size="xs" />
                      <Button asChild variant="ghost" size="icon" className="rounded-lg h-7 w-7 text-muted-foreground hover:text-foreground">
                        <Link href={`/dashboard/${tenantSlug}/cms/content/${entry.contentTypeSlug}/edit/${entry.id}`} aria-label={`Buka ${entry.title}`}>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Workflow Overview & AI Studio Tips */}
        <div className="space-y-6">
          <Card className="border border-border/80 bg-card rounded-2xl shadow-xs overflow-hidden">
            <CardHeader className="p-4 pb-2 border-b border-border/60">
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Status Alur Kerja</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 p-4 pt-3">
              {CONTENT_STATUSES.map((status) => {
                const [label, dot] = workflowLabels[status]
                return (
                  <div key={status} className="flex items-center justify-between p-2.5 rounded-xl bg-muted/30 border border-border/60">
                    <div className="flex items-center gap-2">
                      <div className={cn("w-2 h-2 rounded-full", dot)} />
                      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
                    </div>
                    <span className="text-xs font-black text-foreground">{statusMap.get(status) ?? 0}</span>
                  </div>
                )
              })}
            </CardContent>
          </Card>

          <Card className="border border-border/80 bg-card rounded-2xl shadow-xs overflow-hidden">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 text-primary">
                <Sparkles className="h-3.5 w-3.5" /> AI Studio Copilot
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-1 space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Gunakan <strong>AI Copilot</strong>, <strong>Smart Fill</strong>, dan <strong>Inline AI Editor</strong> untuk menulis draf, mengoptimalkan SEO, serta menerjemahkan konten sesuai Brand Voice workspace Anda.
              </p>
              <Button variant="outline" className="w-full font-bold rounded-xl border-border/80 h-8 text-xs bg-muted/30 hover:bg-muted/60" asChild>
                <Link
                  href={
                    firstCollection && canCreateContent
                      ? `/dashboard/${tenantSlug}/cms/content/${firstCollection.slug}/new`
                      : firstCollection
                        ? `/dashboard/${tenantSlug}/cms/content/${firstCollection.slug}`
                        : `/dashboard/${tenantSlug}/cms/media`
                  }
                >
                  {firstCollection && canCreateContent
                    ? `Tulis ${firstCollection.name} dengan AI`
                    : firstCollection
                      ? `Lihat ${firstCollection.name}`
                      : "Buka Media Library"}
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
