"use client"

import { useState, useEffect } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { 
  Loader2, Plus, Building2, Search, Settings, 
  MoreVertical, Trash2, AlertTriangle, Clock,
  ArrowRight, Zap, CheckCircle2, ExternalLink,
  Crown, LayoutGrid, List, Layers, ShieldCheck, Globe, Copy, Check, Lock
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { toast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import { copyToClipboard } from "@/lib/clipboard"
import { deleteTenantAction } from "@/actions/tenant"
import { useRouter, useSearchParams, usePathname } from "next/navigation"
import Link from "next/link"
import { WorkspaceCreationDialog, type WorkspacePlan, type AddonPlan } from "./workspace-creation-dialog"
import { EnterpriseLicenseBanner } from "./enterprise-license-banner"

interface Tenant {
  id: string
  name: string
  slug: string
  status: string
  plan: string
  role: string
  daysRemaining: number | null
  expiresAt: string | null
  createdAt: string
  subscriptionStatus: string | null
  isExpired?: boolean
  isEnterprise?: boolean
  /** A demo workspace (a catalog template's demo), not a production workspace. */
  isDemo?: boolean
  /** The SaCMS Global workspace itself — no manage/delete menu, just a way in. */
  isGlobalWorkspace?: boolean
  /** This workspace's own slice of its owner's pooled Enterprise storage
   *  grant (see getStorageQuota()'s enterprise branch) — only set for
   *  enterprise-licensed tenants; null/undefined otherwise. Read-only here;
   *  manage the split from the /dashboard/infrastructure page's Storage tab. */
  storageUsedBytes?: number | null
  storageLimitBytes?: number | null
}

function formatBytesGb(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024)
  return gb >= 1024 ? `${(gb / 1024).toFixed(gb % 1024 === 0 ? 0 : 1)} TB` : `${gb.toFixed(gb % 1 === 0 ? 0 : 1)} GB`
}

export type WorkspaceEnvFilter = "all" | "production" | "demo"

const ENV_TABS: { value: WorkspaceEnvFilter; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "production", label: "Produksi" },
  { value: "demo", label: "Demo" },
]

/** Label that tells a production workspace from a demo one at a glance. */
function EnvironmentBadge({ isDemo }: { isDemo?: boolean }) {
  return isDemo ? (
    <Badge variant="outline" className="text-[9px] font-bold px-1.5 py-0 rounded-full border-amber-500/40 text-amber-600 dark:text-amber-400">Demo</Badge>
  ) : (
    <Badge variant="outline" className="text-[9px] font-bold px-1.5 py-0 rounded-full border-emerald-500/40 text-emerald-600 dark:text-emerald-400">Produksi</Badge>
  )
}

interface WorkspaceManagerProps {
  /** This page's slice of the account's workspaces (see pagination). */
  initialTenants: Tenant[]
  /** Counts across every workspace, not just this page. */
  summary: { total: number; active: number; expired: number; expiringSoon: number; suspended: number }
  pagination: { page: number; pageCount: number; total: number; pageSize: number; q: string }
  /** Production vs demo filter, applied on the server so pagination and counts follow it. */
  env: WorkspaceEnvFilter
  envCounts: Record<WorkspaceEnvFilter, number>
  usage: { current: number; max: number | null; allowed: boolean; plan: string } | null
  dbTemplates: any[]
  workspacePlans: WorkspacePlan[]
  addonPlans: AddonPlan[]
  freePlanUnavailableReason: string | null
  isSuperAdmin?: boolean
  /** Account-level Enterprise License active (see getOwnerStorageLicense()
   *  in plan-enforcement.ts) — tells the creation dialog to show the single
   *  license-covered plan instead of the normal Standar/Pro/Business tiers. */
  isAccountEnterpriseLicensed?: boolean
}

/** Page numbers to show: first, last and the neighbours of the current page; null marks a gap. */
function pageItems(page: number, pageCount: number): Array<number | null> {
  const shown = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter((n) => n >= 1 && n <= pageCount)
    .sort((a, b) => a - b)
  return shown.flatMap((n, i) => (i > 0 && n - shown[i - 1] > 1 ? [null, n] : [n]))
}

export function WorkspaceManager({
  initialTenants,
  summary,
  pagination,
  env,
  envCounts,
  usage,
  dbTemplates,
  workspacePlans,
  addonPlans,
  freePlanUnavailableReason,
  isSuperAdmin,
  isAccountEnterpriseLicensed
}: WorkspaceManagerProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const [searchInput, setSearchInput] = useState(pagination.q)
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid")

  // Read the saved preference after mount only — a lazy useState initializer
  // would read localStorage during SSR too (where it doesn't exist), and a
  // server/client mismatch here would trigger a hydration warning.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("sacms:workspace-view-mode")
      if (saved === "table" || saved === "grid") setViewMode(saved)
    } catch {
      // Private browsing / storage blocked — just falls back to the default.
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem("sacms:workspace-view-mode", viewMode)
    } catch {
      // Private browsing / storage blocked — just a UI preference, safe to drop.
    }
  }, [viewMode])
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [creationTemplateId, setCreationTemplateId] = useState("custom")

  // Auto-open create dialog if action=new-workspace is present in URL
  useEffect(() => {
    if (searchParams?.get("action") === "new-workspace") {
      setIsCreateOpen(true)
    }
  }, [searchParams])

  // Delete State
  const [tenantToDelete, setTenantToDelete] = useState<Tenant | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState("")
  const [isDeleting, setIsDeleting] = useState(false)
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null)

  const expiredCount = summary.expired
  const expiringSoonCount = summary.expiringSoon
  const activeWorkspacesCount = summary.active
  const suspendedCount = summary.suspended

  // Search runs on the server so it covers every page. Typing waits briefly, then
  // replaces the URL (no history entry per keystroke) and returns to page 1.
  useEffect(() => {
    if (searchInput === pagination.q) return
    const timer = setTimeout(() => {
      const params = new URLSearchParams(searchParams?.toString() ?? "")
      if (searchInput.trim()) params.set("q", searchInput.trim())
      else params.delete("q")
      params.delete("page")
      const qs = params.toString()
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    }, 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput])

  const goToEnv = (value: WorkspaceEnvFilter) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "")
    if (value === "all") params.delete("env")
    else params.set("env", value)
    params.delete("page")
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  const goToPage = (page: number) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "")
    if (page <= 1) params.delete("page")
    else params.set("page", String(page))
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  const handleCopySlug = (slug: string, e: React.MouseEvent) => {
    e.stopPropagation()
    copyToClipboard(`${slug}.sacms.cloud`)
    setCopiedSlug(slug)
    toast({ title: "Tersalin", description: `URL ${slug}.sacms.cloud disalin ke clipboard.` })
    setTimeout(() => setCopiedSlug(null), 2000)
  }

  const handleDeleteTenant = async () => {
    if (!tenantToDelete) return
    setIsDeleting(true)
    try {
      const res = await deleteTenantAction(tenantToDelete.id)
      if (res.success) {
        toast({ title: "Workspace Dihapus", description: "Semua data workspace telah dihapus secara permanen." })
        setTenantToDelete(null)
        setDeleteConfirm("")
        router.refresh()
      } else {
        toast({ variant: "destructive", title: "Gagal Menghapus", description: res.error })
      }
    } catch (error) {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan saat menghapus workspace." })
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Enterprise License Notice — account-level (scope="user"), not tied to
          any one workspace: activating here unlocks enforceUserPlanLimit()'s
          "workspaces" bypass (unlimited workspace creation), via
          isEnterpriseTenant(userId) in src/lib/plan-enforcement.ts. Full
          activation form shown (not hideActivation) since this page has no
          tenant-membership requirement to fail against. */}
      <EnterpriseLicenseBanner scope="user" />

      {/* Header Section */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">Workspace</h1>
            <Badge variant="secondary" className="text-xs font-bold px-2 py-0.5 rounded-full">
              {summary.total}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Kelola dan akses semua workspace serta sistem manajemen konten proyek Anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isSuperAdmin && (
            <Button variant="outline" size="sm" asChild className="h-9 px-3 text-xs font-bold rounded-xl border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10">
              <Link href="/admin">
                <Crown className="mr-1.5 h-3.5 w-3.5" />
                Super Admin
              </Link>
            </Button>
          )}

          {usage && (
            <div className="text-xs px-3 py-1.5 bg-muted/50 rounded-xl flex items-center gap-2 border border-border/80 font-medium text-muted-foreground h-9">
              <Layers className="h-3.5 w-3.5 text-primary" />
              <span>Kapasitas:</span>
              <span className={cn("font-bold text-foreground", !usage.allowed && "text-destructive")}>
                {usage.current} / {usage.max === null || usage.max > 9000 ? "Unlimited" : usage.max}
              </span>
            </div>
          )}

          <Button 
            className="h-9 px-4 text-xs font-bold rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs transition-all"
            onClick={() => { 
              if (usage && !usage.allowed) {
                toast({ variant: "destructive", title: "Batas Tercapai", description: `Anda telah mencapai batas maksimum workspace untuk paket ${usage.plan}.` })
                return
              }
              setCreationTemplateId("custom")
              setIsCreateOpen(true) 
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Workspace Baru
          </Button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border border-border/80 bg-card rounded-2xl shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-muted-foreground">Total Workspace</p>
              <p className="text-2xl font-black text-foreground">{summary.total}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
              <Building2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-border/80 bg-card rounded-2xl shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-muted-foreground">Proyek Aktif</p>
              <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{activeWorkspacesCount}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-border/80 bg-card rounded-2xl shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-muted-foreground">Status Berlangganan</p>
              <p className="text-sm font-bold text-foreground">
                {expiredCount > 0 ? (
                  <span className="text-amber-600 dark:text-amber-400 font-bold">{expiredCount} Masa Percobaan Berakhir</span>
                ) : expiringSoonCount > 0 ? (
                  <span className="text-amber-600 dark:text-amber-400">{expiringSoonCount} Segera Berakhir</span>
                ) : (
                  <span className="text-emerald-600 dark:text-emerald-400">Semua Berjalan Normal</span>
                )}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-muted/80 flex items-center justify-center text-muted-foreground">
              {expiredCount > 0 ? (
                <Lock className="h-5 w-5 text-amber-500" />
              ) : (
                <ShieldCheck className="h-5 w-5 text-emerald-500" />
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Production vs demo tabs. */}
      <div className="flex items-center gap-1 p-0.5 bg-muted/40 rounded-xl border border-border/80 w-fit">
        {ENV_TABS.map((tab) => (
          <Button
            key={tab.value}
            variant="ghost"
            size="sm"
            onClick={() => goToEnv(tab.value)}
            className={cn("h-7 px-3 rounded-lg text-xs font-bold", env === tab.value && "bg-card shadow-xs text-foreground")}
          >
            {tab.label}
            <span className="ml-1.5 text-[10px] font-mono text-muted-foreground">{envCounts[tab.value]}</span>
          </Button>
        ))}
      </div>

      {/* Search & View Switcher Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input 
            placeholder="Cari nama atau slug workspace..." 
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            className="pl-9 h-9 text-xs rounded-xl border-border/80 bg-card"
          />
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <div className="flex items-center p-0.5 bg-muted/40 rounded-xl border border-border/80">
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7 px-2.5 rounded-lg text-xs font-semibold transition-all",
                viewMode === "grid" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setViewMode("grid")}
            >
              <LayoutGrid className="h-3.5 w-3.5 mr-1" /> Grid
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7 px-2.5 rounded-lg text-xs font-semibold transition-all",
                viewMode === "table" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => setViewMode("table")}
            >
              <List className="h-3.5 w-3.5 mr-1" /> Tabel
            </Button>
          </div>
        </div>
      </div>

      {/* Main Workspace Presentation */}
      <section className="space-y-4">
        {summary.total === 0 && !pagination.q ? (
          <Card className="py-16 text-center border-dashed rounded-2xl bg-card/60">
            <CardContent className="flex flex-col items-center justify-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary">
                <Building2 className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-foreground">Belum ada workspace</h3>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Mulai dengan membuat workspace pertama Anda untuk mengelola konten dan API.
                </p>
              </div>
              <Button 
                onClick={() => setIsCreateOpen(true)} 
                className="mt-2 h-9 px-4 text-xs font-bold rounded-xl bg-primary text-primary-foreground"
              >
                <Plus className="mr-1.5 h-4 w-4" /> Buat Workspace Baru
              </Button>
            </CardContent>
          </Card>
        ) : initialTenants.length === 0 ? (
          <Card className="py-12 text-center rounded-2xl bg-card/40">
            <CardContent className="space-y-2">
              <Search className="h-8 w-8 text-muted-foreground mx-auto opacity-40" />
              <p className="text-sm font-semibold text-foreground">Workspace tidak ditemukan</p>
              <p className="text-xs text-muted-foreground">
                {pagination.q
                  ? `Tidak ada workspace yang cocok dengan "${pagination.q}"`
                  : "Belum ada workspace pada filter ini."}
              </p>
            </CardContent>
          </Card>
        ) : viewMode === "grid" ? (
          /* GRID VIEW (Modern Cards) */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {initialTenants.map((tenant) => {
              const isOwnerOrAdmin = ['owner', 'admin'].includes(tenant.role) || isSuperAdmin
              const isTenantExpired = Boolean(tenant.isExpired || (tenant.daysRemaining !== null && tenant.daysRemaining <= 0 && tenant.status !== "active"))
              const targetUrl = tenant.status === 'provisioning' ? '#' : (isOwnerOrAdmin ? `/dashboard/${tenant.id}` : `/dashboard/${tenant.id}/cms`)
              const isProvisioning = tenant.status === 'provisioning'
              const isSuspended = tenant.status === 'suspended'

              return (
                <Card 
                  key={tenant.id} 
                  className={cn(
                    "flex flex-col justify-between rounded-2xl border border-border/80 bg-card shadow-xs hover:shadow-md transition-all duration-200 group overflow-hidden",
                    isTenantExpired && "border-amber-500/40 bg-amber-500/[0.02]",
                    isSuspended && !isTenantExpired && "border-destructive/40 bg-destructive/[0.02]"
                  )}
                >
                  <CardHeader className="p-4 pb-3 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn(
                          "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 font-black text-sm",
                          isTenantExpired 
                            ? "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400"
                            : "bg-primary/10 border-primary/20 text-primary"
                        )}>
                          {isTenantExpired ? (
                            <Lock className="w-4 h-4" />
                          ) : (
                            tenant.name.substring(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <Link 
                            href={targetUrl}
                            onClick={(e) => isProvisioning && e.preventDefault()}
                            className={cn(
                              "font-bold text-sm text-foreground hover:text-primary transition-colors line-clamp-1",
                              isProvisioning && "pointer-events-none opacity-60"
                            )}
                          >
                            {tenant.name}
                          </Link>
                          <EnvironmentBadge isDemo={tenant.isDemo} />
                          <button
                            type="button"
                            onClick={(e) => handleCopySlug(tenant.slug, e)}
                            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground font-mono transition-colors mt-0.5"
                            title="Klik untuk salin domain"
                          >
                            <span>{tenant.slug}.sacms.cloud</span>
                            {copiedSlug === tenant.slug ? (
                              <Check className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-2.5 w-2.5 opacity-60 group-hover:opacity-100" />
                            )}
                          </button>
                        </div>
                      </div>

                      {!tenant.isGlobalWorkspace && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Menu kelola ${tenant.name}`}
                              className="h-8 w-8 rounded-lg shrink-0 text-muted-foreground hover:text-foreground"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="rounded-xl w-48">
                            <DropdownMenuLabel className="text-xs">Kelola Workspace</DropdownMenuLabel>
                            {isOwnerOrAdmin ? (
                              <>
                                <DropdownMenuItem asChild className="text-xs cursor-pointer rounded-lg">
                                  <Link href={`/dashboard/${tenant.id}`}>
                                    <Layers className="mr-2 h-3.5 w-3.5" /> Ringkasan Workspace
                                  </Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild className="text-xs cursor-pointer rounded-lg">
                                  <Link href={`/dashboard/${tenant.id}/cms`} target="_blank" rel="noopener noreferrer">
                                    <ExternalLink className="mr-2 h-3.5 w-3.5" /> CMS Content Studio
                                  </Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild className="text-xs cursor-pointer rounded-lg">
                                  <Link href={`/dashboard/${tenant.id}/settings`}>
                                    <Settings className="mr-2 h-3.5 w-3.5" /> Pengaturan
                                  </Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild className="text-xs cursor-pointer rounded-lg">
                                  <Link href={`/dashboard/${tenant.id}/subscriptions`}>
                                    <Zap className="mr-2 h-3.5 w-3.5" /> Langganan & Paket
                                  </Link>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive focus:bg-destructive focus:text-destructive-foreground text-xs cursor-pointer rounded-lg"
                                  onClick={() => { setTenantToDelete(tenant); setDeleteConfirm(""); }}
                                >
                                  <Trash2 className="mr-2 h-3.5 w-3.5" /> Hapus Workspace
                                </DropdownMenuItem>
                              </>
                            ) : (
                              <DropdownMenuItem asChild className="text-xs cursor-pointer rounded-lg">
                                <Link href={`/dashboard/${tenant.id}/cms`} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="mr-2 h-3.5 w-3.5" /> CMS Content Studio
                                </Link>
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>

                    {/* Meta Chips */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {tenant.isGlobalWorkspace && (
                        <Badge variant="outline" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border-primary/30 flex items-center gap-1">
                          <Globe className="w-2.5 h-2.5" /> System
                        </Badge>
                      )}
                      {isProvisioning ? (
                        <Badge variant="outline" className="text-[10px] font-semibold px-2 py-0.5 rounded-full text-primary border-primary/30 bg-primary/10">
                          <Loader2 className="h-2.5 w-2.5 animate-spin mr-1" /> Setup
                        </Badge>
                      ) : isTenantExpired ? (
                        <Badge variant="outline" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" /> Masa Percobaan Berakhir
                        </Badge>
                      ) : isSuspended ? (
                        <Badge variant="destructive" className="text-[10px] font-bold px-2 py-0.5 rounded-full">
                          Ditangguhkan
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Aktif
                        </Badge>
                      )}

                      <Badge variant="secondary" className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full">
                        {tenant.plan}
                      </Badge>

                      {tenant.isEnterprise && tenant.storageLimitBytes != null && tenant.storageUsedBytes != null && (
                        <Badge variant="outline" className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border-border/80 text-muted-foreground">
                          {formatBytesGb(tenant.storageUsedBytes)} / {formatBytesGb(tenant.storageLimitBytes)}
                        </Badge>
                      )}

                      <Badge variant="outline" className="text-[10px] font-semibold capitalize px-2 py-0.5 rounded-full border-border/80 text-muted-foreground">
                        {tenant.role.replace('_', ' ')}
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="p-4 pt-2 border-t border-border/60">
                    <Button 
                      asChild 
                      disabled={isProvisioning}
                      className={cn(
                        "w-full h-8 text-xs font-bold rounded-xl transition-all shadow-xs",
                        isTenantExpired
                          ? "bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-black shadow-amber-500/20"
                          : isOwnerOrAdmin 
                            ? "bg-secondary text-secondary-foreground hover:bg-primary hover:text-primary-foreground" 
                            : "bg-primary text-primary-foreground hover:bg-primary/90"
                      )}
                    >
                      <Link href={isTenantExpired ? `/dashboard/${tenant.id}/subscriptions` : targetUrl} onClick={(e) => isProvisioning && e.preventDefault()}>
                        {isTenantExpired ? "Pilih Paket Langganan" : isOwnerOrAdmin ? "Buka Workspace" : "Buka CMS Studio"}
                        <ArrowRight className="ml-1.5 h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        ) : (
          /* TABLE VIEW (Minimalist List) */
          <div className="rounded-2xl border border-border/80 bg-card overflow-hidden shadow-xs">
            <Table>
              <TableHeader className="bg-muted/30">
                <TableRow>
                  <TableHead className="text-xs font-bold">Workspace</TableHead>
                  <TableHead className="text-xs font-bold">Status</TableHead>
                  <TableHead className="text-xs font-bold">Paket</TableHead>
                  <TableHead className="text-xs font-bold">Role Anda</TableHead>
                  <TableHead className="text-xs font-bold text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {initialTenants.map((tenant) => {
                  const isOwnerOrAdmin = ['owner', 'admin'].includes(tenant.role) || isSuperAdmin
                  const isTenantExpired = Boolean(tenant.isExpired || (tenant.daysRemaining !== null && tenant.daysRemaining <= 0 && tenant.status !== "active"))
                  const targetUrl = tenant.status === 'provisioning' ? '#' : (isOwnerOrAdmin ? `/dashboard/${tenant.id}` : `/dashboard/${tenant.id}/cms`)
                  const isProvisioning = tenant.status === 'provisioning'
                  const isSuspended = tenant.status === 'suspended'

                  return (
                    <TableRow key={tenant.id} className="hover:bg-muted/30 transition-colors">
                      <TableCell className="py-3">
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "w-8 h-8 rounded-lg flex items-center justify-center shrink-0 font-bold text-xs",
                            isTenantExpired 
                              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                              : "bg-primary/10 text-primary"
                          )}>
                            {isTenantExpired ? (
                              <Lock className="w-3.5 h-3.5" />
                            ) : (
                              tenant.name.substring(0, 2).toUpperCase()
                            )}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-xs text-foreground line-clamp-1">{tenant.name}</p>
                              <EnvironmentBadge isDemo={tenant.isDemo} />
                              {tenant.isGlobalWorkspace && (
                                <Badge variant="outline" className="text-[9px] font-bold px-1.5 py-0 rounded-full bg-primary/10 text-primary border-primary/30">
                                  System
                                </Badge>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => handleCopySlug(tenant.slug, e)}
                              className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground font-mono transition-colors"
                              title="Klik untuk salin domain"
                            >
                              <span>{tenant.slug}.sacms.cloud</span>
                              {copiedSlug === tenant.slug ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-2.5 w-2.5 opacity-60" />
                              )}
                            </button>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="py-3">
                        {isProvisioning ? (
                          <Badge variant="outline" className="text-[10px] font-semibold text-primary border-primary/30 bg-primary/10">
                            <Loader2 className="h-2.5 w-2.5 animate-spin mr-1" /> Setup
                          </Badge>
                        ) : isTenantExpired ? (
                          <Badge variant="outline" className="text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" /> Masa Percobaan Berakhir
                          </Badge>
                        ) : isSuspended ? (
                          <Badge variant="destructive" className="text-[10px] font-bold">Ditangguhkan</Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">
                            Aktif
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="py-3">
                        <Badge variant="secondary" className="text-[10px] font-bold uppercase tracking-wider">
                          {tenant.plan}
                        </Badge>
                        {tenant.isEnterprise && tenant.storageLimitBytes != null && tenant.storageUsedBytes != null && (
                          <p className="text-[10px] text-muted-foreground font-mono mt-1">
                            {formatBytesGb(tenant.storageUsedBytes)} / {formatBytesGb(tenant.storageLimitBytes)}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="py-3">
                        <Badge variant="outline" className="text-[10px] capitalize border-border text-muted-foreground">
                          {tenant.role.replace('_', ' ')}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button 
                            size="sm" 
                            variant={isTenantExpired ? "default" : "secondary"}
                            asChild
                            disabled={isProvisioning}
                            className={cn(
                              "h-8 px-3 text-xs font-bold rounded-lg",
                              isTenantExpired && "bg-amber-500 hover:bg-amber-600 text-white dark:text-black shadow-xs"
                            )}
                          >
                            <Link href={isTenantExpired ? `/dashboard/${tenant.id}/subscriptions` : targetUrl} onClick={(e) => isProvisioning && e.preventDefault()}>
                              {isTenantExpired ? "Langganan" : "Buka"} <ArrowRight className="ml-1.5 h-3 w-3" />
                            </Link>
                          </Button>
                          {!tenant.isGlobalWorkspace && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg">
                                  <MoreVertical className="h-3.5 w-3.5" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="rounded-xl w-48">
                                <DropdownMenuLabel className="text-xs">Kelola Workspace</DropdownMenuLabel>
                                {isOwnerOrAdmin ? (
                                  <>
                                    <DropdownMenuItem asChild className="text-xs cursor-pointer rounded-lg">
                                      <Link href={`/dashboard/${tenant.id}/settings`}>
                                        <Settings className="mr-2 h-3.5 w-3.5" /> Pengaturan
                                      </Link>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem asChild className="text-xs cursor-pointer rounded-lg">
                                      <Link href={`/dashboard/${tenant.id}/subscriptions`}>
                                        <Zap className="mr-2 h-3.5 w-3.5" /> Langganan
                                      </Link>
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:bg-destructive focus:text-destructive-foreground text-xs cursor-pointer rounded-lg"
                                      onClick={() => { setTenantToDelete(tenant); setDeleteConfirm(""); }}
                                    >
                                      <Trash2 className="mr-2 h-3.5 w-3.5" /> Hapus Workspace
                                    </DropdownMenuItem>
                                  </>
                                ) : (
                                  <DropdownMenuItem asChild className="text-xs cursor-pointer rounded-lg">
                                    <Link href={`/dashboard/${tenant.id}/cms`} target="_blank" rel="noopener noreferrer">
                                      <ExternalLink className="mr-2 h-3.5 w-3.5" /> CMS Content Studio
                                    </Link>
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {pagination.total > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 text-xs text-muted-foreground">
            <span>
              Menampilkan {(pagination.page - 1) * pagination.pageSize + 1}–{Math.min(pagination.page * pagination.pageSize, pagination.total)} dari {pagination.total} workspace
            </span>
            <nav aria-label="Navigasi halaman workspace" className="flex flex-wrap items-center justify-center gap-1">
              <Button
                variant="outline"
                size="sm"
                disabled={pagination.page <= 1}
                onClick={() => goToPage(pagination.page - 1)}
                className="h-8 rounded-xl text-xs font-bold"
              >
                Sebelumnya
              </Button>
              {pageItems(pagination.page, pagination.pageCount).map((item, index) =>
                item === null ? (
                  <span key={`gap-${index}`} className="px-1">…</span>
                ) : (
                  <Button
                    key={item}
                    variant={item === pagination.page ? "default" : "outline"}
                    size="sm"
                    aria-label={`Halaman ${item}`}
                    aria-current={item === pagination.page ? "page" : undefined}
                    onClick={() => item !== pagination.page && goToPage(item)}
                    className="h-8 min-w-8 rounded-xl px-2 text-xs font-bold"
                  >
                    {item}
                  </Button>
                ),
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={pagination.page >= pagination.pageCount}
                onClick={() => goToPage(pagination.page + 1)}
                className="h-8 rounded-xl text-xs font-bold"
              >
                Berikutnya
              </Button>
            </nav>
          </div>
        )}
      </section>

      {/* Creation Modal */}
      <WorkspaceCreationDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        dbTemplates={dbTemplates}
        workspacePlans={workspacePlans}
        addonPlans={addonPlans}
        freePlanUnavailableReason={freePlanUnavailableReason}
        isEnterpriseLicensed={isAccountEnterpriseLicensed}
        initialTemplateId={creationTemplateId}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!tenantToDelete} onOpenChange={(open) => !open && setTenantToDelete(null)}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Hapus Workspace?</DialogTitle>
            <DialogDescription className="text-xs">
              Tindakan ini akan menghapus workspace <strong>"{tenantToDelete?.name}"</strong> beserta seluruh skema, media, dan entri kontennya secara permanen.
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-3 py-2">
            <Label className="text-xs font-semibold">Ketik <span className="font-bold text-foreground font-mono">{tenantToDelete?.name}</span> untuk konfirmasi:</Label>
            <Input 
              value={deleteConfirm}
              onChange={e => setDeleteConfirm(e.target.value)}
              placeholder="Nama workspace persis"
              className="text-xs rounded-xl"
            />
          </div>
          
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" onClick={() => setTenantToDelete(null)} className="rounded-xl text-xs">
              Batal
            </Button>
            <Button 
              variant="destructive" 
              disabled={deleteConfirm !== tenantToDelete?.name || isDeleting}
              onClick={handleDeleteTenant}
              className="rounded-xl text-xs font-bold"
            >
              {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
              Hapus Permanen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

