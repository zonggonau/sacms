"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import {
  Database,
  Server,
  Zap,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  Building2,
  Users,
  FileText,
  Image as ImageIcon,
  Shield,
  HardDrive,
  Search,
  ChevronLeft,
  ChevronRight,
  Activity,
  RotateCcw,
  AlertTriangle,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/components/ui/confirm-dialog"

interface RateLimitEntry {
  limit: number
  windowSeconds: number
}

interface PoolDiagnostics {
  activeClients: number
  maxClients: number
  connectionLimitPerClient: number
  idleTimeoutMs: number
  cooldownCount: number
  cooldownRetryMs: number
  ownerInfraCacheSize: number
}

interface RoutingTenantItem {
  id: string
  name: string
  slug: string
  plan: string
  hasDedicatedDb: boolean
  routingMode: "workspace_dedicated" | "owner_dedicated" | "shared"
  dbMode: string
  useOwnerInfra: boolean
  status: string
  createdAt: string
}

interface DatabaseHealthData {
  primaryDb: {
    engine: string
    orm: string
    isolation: string
    pool: string
    status: "healthy" | "unhealthy" | string
    latencyMs: number
    error: string | null
  }
  cache: {
    engine: string
    status: "connected" | "error" | "not_configured" | string
    latencyMs: number
    error: string | null
    rateLimits?: {
      publicApi: RateLimitEntry
      dashboardApi: RateLimitEntry
      auth: RateLimitEntry
    }
  }
  poolDiagnostics: PoolDiagnostics
  metrics: {
    totalTenants: number
    totalUsers: number
    totalContentEntries: number
    totalMediaFiles: number
    totalAuditLogs: number
    contentMetricsScope?: string
  }
  enterpriseRouting: {
    totalEnterpriseTenants: number
    dedicatedInstances: number
    workspaceDedicatedCount: number
    ownerDedicatedCount: number
    sharedEnterpriseCount: number
    page: number
    limit: number
    total: number
    totalPages: number
    tenants: RoutingTenantItem[]
  }
}

interface TestResult {
  status: "healthy" | "unhealthy"
  latencyMs: number
  error?: string
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const parsed = await res.json()
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export default function AdminDatabasesPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [data, setData] = useState<DatabaseHealthData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [mode, setMode] = useState("all")
  const [page, setPage] = useState(1)

  const [testingId, setTestingId] = useState<string | null>(null)
  const [clearingId, setClearingId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({})

  const isAdmin = session?.user?.role === "super_admin" || session?.user?.role === "admin"

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login")
    }
  }, [status, router])

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [search])

  const fetchDbStatus = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "20",
          mode,
        })
        if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim())

        const res = await fetch(`/api/admin/databases?${params.toString()}`, { signal })
        const json = await parseJsonSafe(res)
        if (res.ok) {
          setData(json as unknown as DatabaseHealthData)
        } else {
          toast({
            variant: "destructive",
            title: "Gagal",
            description: (json.error as string) || "Gagal memuat status database",
          })
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
        toast({
          variant: "destructive",
          title: "Terjadi Kesalahan",
          description: "Terjadi kesalahan jaringan",
        })
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [page, mode, debouncedSearch, toast]
  )

  useEffect(() => {
    if (!isAdmin) {
      if (status === "authenticated") setLoading(false)
      return
    }
    const controller = new AbortController()
    fetchDbStatus(controller.signal)
    return () => controller.abort()
  }, [isAdmin, status, fetchDbStatus])

  const handleTestTenantDb = async (tenant: RoutingTenantItem) => {
    setTestingId(tenant.id)
    try {
      const res = await fetch("/api/admin/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_tenant_db", tenantId: tenant.id }),
      })
      const json = await parseJsonSafe(res)
      const latencyMs = Number(json.latencyMs || 0)

      if (res.ok && json.success) {
        setTestResults((prev) => ({
          ...prev,
          [tenant.id]: { status: "healthy", latencyMs },
        }))
        toast({
          title: "Koneksi Sehat",
          description: `Dedicated DB "${tenant.slug}" merespons dalam ${latencyMs}ms.`,
        })
      } else {
        const errMsg = (json.error as string) || "Koneksi database gagal."
        setTestResults((prev) => ({
          ...prev,
          [tenant.id]: { status: "unhealthy", latencyMs, error: errMsg },
        }))
        toast({
          variant: "destructive",
          title: "Tes Koneksi Gagal",
          description: errMsg,
        })
      }

      if (json.poolDiagnostics) {
        setData((prev) =>
          prev
            ? { ...prev, poolDiagnostics: json.poolDiagnostics as PoolDiagnostics }
            : prev
        )
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setTestingId(null)
    }
  }

  const handleClearCooldown = async (tenantId?: string) => {
    const ok = await confirm({
      title: tenantId ? "Reset koneksi & cooldown database tenant ini?" : "Reset seluruh pool & cooldown database?",
      description: tenantId
        ? "Koneksi pool dedicated tenant ini akan ditutup dan diinisialisasi ulang pada permintaan berikutnya."
        : "Semua cooldown koneksi database akan dibersihkan dan koneksi idle akan di-reset.",
      confirmLabel: "Ya, Reset Pool",
      variant: "destructive",
    })
    if (!ok) return
    setClearingId(tenantId || "__all__")
    try {
      const res = await fetch("/api/admin/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          tenantId ? { action: "clear_cooldown", tenantId } : { action: "clear_cooldown" }
        ),
      })
      const json = await parseJsonSafe(res)
      if (res.ok) {
        toast({
          title: "Berhasil",
          description: (json.message as string) || "Cooldown & pool berhasil direset.",
        })
        if (json.poolDiagnostics) {
          setData((prev) =>
            prev
              ? { ...prev, poolDiagnostics: json.poolDiagnostics as PoolDiagnostics }
              : prev
          )
        }
      } else {
        toast({
          variant: "destructive",
          title: "Gagal",
          description: (json.error as string) || "Gagal mereset cooldown.",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setClearingId(null)
    }
  }

  if (status === "loading") {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-1 items-center justify-center p-12 text-center text-muted-foreground">
        <p>Akses dibatasi khusus untuk Administrator Platform.</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const primaryDb = data?.primaryDb
  const cache = data?.cache
  const pool = data?.poolDiagnostics
  const metrics = data?.metrics
  const routing = data?.enterpriseRouting

  return (
    <div className="flex flex-1 flex-col w-full">
      {confirmDialog}
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">
                  Databases & Infrastructure
                </h1>
                <Badge
                  variant="outline"
                  className="text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary border-primary/20 rounded-full"
                >
                  Hybrid Multi-Tenant
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
                Monitoring Primary PostgreSQL, Upstash Redis, LRU Dedicated Pool, circuit breaker, dan routing database workspace &amp; owner.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setRefreshing(true)
                  fetchDbStatus()
                }}
                disabled={refreshing}
                className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${refreshing ? "animate-spin" : ""}`} />
                Ping &amp; Refresh
              </Button>
            </div>
          </div>

          {/* Core Infrastructure Health Cards */}
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Primary PostgreSQL Card */}
            <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
              <CardHeader className="p-5 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <Database className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-bold flex items-center gap-2 flex-wrap">
                        Primary PostgreSQL
                        {primaryDb?.status === "healthy" ? (
                          <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[9px] font-bold rounded-full">
                            Healthy
                          </Badge>
                        ) : (
                          <Badge variant="destructive" className="text-[9px] font-bold rounded-full">
                            Unhealthy
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5 truncate">
                        {primaryDb?.pool || "Shared Multi-tenant Pool"}
                      </CardDescription>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-sm font-black font-mono text-foreground">
                      {primaryDb?.latencyMs ?? 0}ms
                    </span>
                    <p className="text-[9px] text-muted-foreground uppercase font-bold">Latency</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0 space-y-3">
                {primaryDb?.error && (
                  <div className="p-2.5 rounded-xl bg-destructive/10 border border-destructive/20 text-[11px] text-destructive flex items-center gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{primaryDb.error}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-border/60 text-xs">
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase font-bold">ORM / Driver</span>
                    <span className="font-bold text-foreground font-mono">
                      {primaryDb?.orm || "Prisma Client 6"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase font-bold">Isolasi Data</span>
                    <span className="font-bold text-foreground">
                      {primaryDb?.isolation || "App-Scoped + Dedicated DB"}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Edge Cache & Redis Card */}
            <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
              <CardHeader className="p-5 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <Zap className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-bold flex items-center gap-2 flex-wrap">
                        Upstash Redis
                        {cache?.status === "connected" ? (
                          <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[9px] font-bold rounded-full">
                            Connected
                          </Badge>
                        ) : cache?.status === "error" ? (
                          <Badge variant="destructive" className="text-[9px] font-bold rounded-full">
                            Error / Degraded
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[9px] font-bold rounded-full text-muted-foreground">
                            In-Memory Fallback
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5 truncate">
                        Edge routing, revocation &amp; rate limiting
                      </CardDescription>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-sm font-black font-mono text-foreground">{cache?.latencyMs ?? 0}ms</span>
                    <p className="text-[9px] text-muted-foreground uppercase font-bold">Ping</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0 space-y-3">
                {cache?.error && (
                  <div className="p-2.5 rounded-xl bg-destructive/10 border border-destructive/20 text-[11px] text-destructive flex items-center gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{cache.error}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-border/60 text-xs">
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase font-bold">Protocol</span>
                    <span className="font-bold text-foreground font-mono">REST / HTTP Edge</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase font-bold">Rate Limits</span>
                    <span className="font-bold text-foreground font-mono text-[11px]">
                      {cache?.rateLimits
                        ? `Pub ${cache.rateLimits.publicApi.limit}/m • API ${cache.rateLimits.dashboardApi.limit}/m • Auth ${cache.rateLimits.auth.limit}/m`
                        : "Configured per route"}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Dedicated Pool & Circuit Breaker Card */}
            <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
              <CardHeader className="p-5 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <Activity className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-bold flex items-center gap-2 flex-wrap">
                        Dedicated LRU Pool
                        {(pool?.cooldownCount ?? 0) > 0 ? (
                          <Badge variant="destructive" className="text-[9px] font-bold rounded-full">
                            {pool?.cooldownCount} Cooldown
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[9px] font-bold rounded-full">
                            Nominal
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5 truncate">
                        Per-client limit: {pool?.connectionLimitPerClient ?? 3} conn &bull; Cache:{" "}
                        {pool?.ownerInfraCacheSize ?? 0}
                      </CardDescription>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-sm font-black font-mono text-foreground">
                      {pool?.activeClients ?? 0}/{pool?.maxClients ?? 25}
                    </span>
                    <p className="text-[9px] text-muted-foreground uppercase font-bold">Clients</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-border/60 text-xs">
                  <span className="text-[11px] text-muted-foreground">
                    Circuit cooldown: {Math.round((pool?.cooldownRetryMs ?? 30000) / 1000)}s
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={clearingId === "__all__"}
                    onClick={() => handleClearCooldown()}
                    className="h-7 rounded-lg text-[11px] font-bold"
                  >
                    {clearingId === "__all__" ? (
                      <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3 w-3 mr-1" />
                    )}
                    Reset Cooldown
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Database Metrics Grid */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground text-xs font-bold uppercase tracking-wider mb-1">
                <Building2 className="w-3.5 h-3.5 text-primary" /> Workspaces
              </div>
              <p className="text-xl font-black text-foreground">{metrics?.totalTenants ?? 0}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Total global terdaftar</p>
            </Card>
            <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground text-xs font-bold uppercase tracking-wider mb-1">
                <Users className="w-3.5 h-3.5 text-primary" /> Pengguna
              </div>
              <p className="text-xl font-black text-foreground">{metrics?.totalUsers ?? 0}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Akun platform global</p>
            </Card>
            <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground text-xs font-bold uppercase tracking-wider mb-1">
                <FileText className="w-3.5 h-3.5 text-primary" /> Konten JSON
              </div>
              <p className="text-xl font-black text-foreground">{metrics?.totalContentEntries ?? 0}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Primary Shared DB saja</p>
            </Card>
            <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground text-xs font-bold uppercase tracking-wider mb-1">
                <ImageIcon className="w-3.5 h-3.5 text-primary" /> File Media
              </div>
              <p className="text-xl font-black text-foreground">{metrics?.totalMediaFiles ?? 0}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Primary Shared DB saja</p>
            </Card>
            <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground text-xs font-bold uppercase tracking-wider mb-1">
                <Shield className="w-3.5 h-3.5 text-primary" /> Audit Logs
              </div>
              <p className="text-xl font-black text-foreground">{metrics?.totalAuditLogs ?? 0}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Jejak audit platform</p>
            </Card>
          </div>

          {/* Hybrid Multi-Tenant Routing Section */}
          <Card className="border border-border/80 shadow-xs overflow-hidden rounded-2xl bg-card">
            <CardHeader className="p-5 pb-4 border-b border-border/60 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Server className="w-4 h-4 text-primary" />
                    Dedicated &amp; Enterprise Database Routing
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    Mencakup Workspace Override (<code className="font-mono">Tenant.databaseUrl</code>), Owner Master DB (
                    <code className="font-mono">User.masterDatabaseUrl</code>), dan workspace Enterprise di Shared Pool.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="text-xs font-bold bg-primary/5 text-primary border-primary/20">
                    {routing?.dedicatedInstances ?? 0} Dedicated ({routing?.workspaceDedicatedCount ?? 0} WS &bull;{" "}
                    {routing?.ownerDedicatedCount ?? 0} Owner)
                  </Badge>
                  <Badge variant="secondary" className="text-xs font-bold">
                    {routing?.sharedEnterpriseCount ?? 0} Shared Enterprise
                  </Badge>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Cari nama workspace atau slug..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9 h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                  />
                </div>

                <Select
                  value={mode}
                  onValueChange={(val) => {
                    setMode(val)
                    setPage(1)
                  }}
                >
                  <SelectTrigger className="w-full sm:w-[220px] h-9 rounded-xl text-xs border-border/80">
                    <SelectValue placeholder="Filter Mode Routing" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua Tracked Workspace</SelectItem>
                    <SelectItem value="dedicated">Semua Dedicated DB</SelectItem>
                    <SelectItem value="workspace_dedicated">Workspace Override DB</SelectItem>
                    <SelectItem value="owner_dedicated">Owner Master DB</SelectItem>
                    <SelectItem value="shared">Enterprise Shared Pool</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>

            <Table className="border-collapse">
              <TableHeader>
                <TableRow className="bg-muted/30 border-b border-border/60 hover:bg-muted/30">
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[200px]">
                    Workspace
                  </TableHead>
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[110px]">
                    Paket
                  </TableHead>
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[220px]">
                    Mode Routing DB
                  </TableHead>
                  <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[110px]">
                    Status
                  </TableHead>
                  <TableHead className="p-4 h-auto text-right text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[220px]">
                    Diagnostik
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border/40">
                {!routing || routing.tenants.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="p-12 text-center text-muted-foreground whitespace-normal">
                      <HardDrive className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
                      <p className="text-xs font-semibold">Tidak ada workspace yang cocok dengan filter routing</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Seluruh workspace non-dedicated berjalan pada Primary Shared Multi-Tenant Pool.
                      </p>
                    </TableCell>
                  </TableRow>
                ) : (
                  routing.tenants.map((t) => {
                    const testRes = testResults[t.id]
                    const isTesting = testingId === t.id
                    const isClearing = clearingId === t.id
                    return (
                      <TableRow key={t.id} className="hover:bg-muted/10 transition-colors border-b-0">
                        <TableCell className="p-4 whitespace-normal">
                          <div>
                            <Link
                              href={`/admin/tenants?search=${encodeURIComponent(t.slug)}`}
                              className="font-bold text-xs text-foreground hover:text-primary transition-colors"
                            >
                              {t.name}
                            </Link>
                            <p className="text-[10px] font-mono text-muted-foreground">/{t.slug}</p>
                          </div>
                        </TableCell>

                        <TableCell className="p-4">
                          <Badge variant="outline" className="text-[10px] font-bold uppercase rounded-full">
                            {t.plan}
                          </Badge>
                        </TableCell>

                        <TableCell className="p-4 whitespace-normal">
                          <div className="space-y-1">
                            {t.routingMode === "workspace_dedicated" ? (
                              <Badge className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold rounded-full">
                                <HardDrive className="h-3 w-3 mr-1" /> Dedicated (Workspace Override)
                              </Badge>
                            ) : t.routingMode === "owner_dedicated" ? (
                              <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold rounded-full">
                                <Server className="h-3 w-3 mr-1" /> Dedicated (Owner Master DB)
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="text-[10px] font-bold rounded-full">
                                Shared Primary Pool
                              </Badge>
                            )}
                            {testRes && (
                              <div className="flex items-center gap-1 text-[10px] font-mono">
                                {testRes.status === "healthy" ? (
                                  <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="h-3 w-3" /> Live OK ({testRes.latencyMs}ms)
                                  </span>
                                ) : (
                                  <span className="text-destructive flex items-center gap-1">
                                    <XCircle className="h-3 w-3" /> Gagal ({testRes.latencyMs}ms)
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="p-4 text-center">
                          <Badge
                            variant="outline"
                            className={
                              t.status === "active"
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] rounded-full"
                                : "bg-destructive/10 text-destructive border-destructive/20 text-[10px] rounded-full"
                            }
                          >
                            {t.status}
                          </Badge>
                        </TableCell>

                        <TableCell className="p-4 text-right">
                          {t.hasDedicatedDb ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isTesting}
                                onClick={() => handleTestTenantDb(t)}
                                className="h-8 text-[11px] font-bold rounded-lg border-border/80"
                              >
                                {isTesting ? (
                                  <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                                ) : (
                                  <Activity className="h-3 w-3 mr-1" />
                                )}
                                Test DB
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={isClearing}
                                onClick={() => handleClearCooldown(t.id)}
                                className="h-8 text-[11px] font-bold rounded-lg text-muted-foreground hover:text-foreground"
                              >
                                {isClearing ? (
                                  <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3 w-3 mr-1" />
                                )}
                                Reset Pool
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Primary Pool</span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>

            {routing && routing.totalPages > 1 && (
              <div className="flex items-center justify-between p-4 border-t border-border/60">
                <span className="text-xs text-muted-foreground">
                  Halaman {routing.page} dari {routing.totalPages} &bull; {routing.total} workspace cocok
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="rounded-lg h-8 text-xs font-bold"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Sebelumnya
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.min(routing.totalPages, p + 1))}
                    disabled={page >= routing.totalPages}
                    className="rounded-lg h-8 text-xs font-bold"
                  >
                    Berikutnya <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
