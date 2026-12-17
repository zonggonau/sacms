"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import {
  Globe,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Building2,
  Loader2,
  ArrowUpRight,
  Info,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Activity,
  XCircle,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import type { DnsDiagnosticsResult, DomainInfo, ExpectedDnsRecord } from "@/lib/domain-parser"

interface CustomDomainItem {
  id: string
  domain: string
  status: "pending" | "verified" | "failed" | string
  target?: string | null
  verifiedAt: string | null
  isPrimary: boolean
  createdAt: string
  domainInfo?: DomainInfo
  expectedRecords?: ExpectedDnsRecord[]
  tenant: {
    id: string
    name: string
    slug: string
    plan: string
    status: string
  }
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const parsed = await res.json()
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export default function AdminCustomDomainsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [domains, setDomains] = useState<CustomDomainItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [targetFilter, setTargetFilter] = useState<string>("all")
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [filteredTotal, setFilteredTotal] = useState(0)
  const [totalAll, setTotalAll] = useState(0)
  const [verifiedCount, setVerifiedCount] = useState(0)
  const [pendingCount, setPendingCount] = useState(0)
  const [failedCount, setFailedCount] = useState(0)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const [domainToDelete, setDomainToDelete] = useState<CustomDomainItem | null>(null)
  const [dnsGuideDomain, setDnsGuideDomain] = useState<CustomDomainItem | null>(null)
  const [liveDiagnostics, setLiveDiagnostics] = useState<DnsDiagnosticsResult | null>(null)
  const [diagnosing, setDiagnosing] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const isAdmin = session?.user?.role === "super_admin" || session?.user?.role === "admin"

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login")
    }
  }, [status, router])

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 350)
    return () => clearTimeout(handler)
  }, [search])

  const fetchDomains = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const params = new URLSearchParams({ page: String(page), limit: "20" })
        if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim())
        if (statusFilter !== "all") params.set("status", statusFilter)
        if (targetFilter !== "all") params.set("target", targetFilter)

        const res = await fetch(`/api/admin/domains?${params.toString()}`, { signal })
        const data = await parseJsonSafe(res)
        if (res.ok) {
          setDomains((data.domains as CustomDomainItem[]) || [])
          setTotalPages(Math.max(1, Number(data.totalPages || 1)))
          setFilteredTotal(Number(data.total || 0))
          setTotalAll(Number(data.totalAll ?? data.total ?? 0))
          setVerifiedCount(Number(data.verifiedCount || 0))
          setPendingCount(Number(data.pendingCount || 0))
          setFailedCount(Number(data.failedCount || 0))
        } else {
          toast({
            variant: "destructive",
            title: "Gagal",
            description: (data.error as string) || "Gagal memuat data custom domain",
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
    [page, debouncedSearch, statusFilter, targetFilter, toast]
  )

  useEffect(() => {
    if (!isAdmin) {
      if (status === "authenticated") setLoading(false)
      return
    }
    const controller = new AbortController()
    fetchDomains(controller.signal)
    return () => controller.abort()
  }, [isAdmin, status, fetchDomains])

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800)
    } catch {
      toast({ variant: "destructive", title: "Gagal menyalin", description: "Browser tidak mengizinkan akses clipboard." })
    }
  }

  const handleOpenDnsModal = (item: CustomDomainItem, initialDiagnostics?: DnsDiagnosticsResult | null) => {
    setDnsGuideDomain(item)
    setLiveDiagnostics(initialDiagnostics ?? null)
  }

  const handleDiagnoseLive = async (item: CustomDomainItem) => {
    setDiagnosing(true)
    try {
      const res = await fetch("/api/admin/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: item.id, action: "diagnose" }),
      })
      const data = await parseJsonSafe(res)
      if (res.ok && data.diagnostics) {
        setLiveDiagnostics(data.diagnostics as DnsDiagnosticsResult)
      } else {
        toast({
          variant: "destructive",
          title: "Diagnostik Gagal",
          description: (data.error as string) || "Tidak dapat menjalankan pemeriksaan DNS live.",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setDiagnosing(false)
    }
  }

  const handleUpdateStatus = async (item: CustomDomainItem, action: "verify" | "set_pending") => {
    if (action === "set_pending") {
      const ok = await confirm({
        title: `Ubah domain "${item.domain}" menjadi Pending?`,
        description: "Routing domain kustom akan langsung dihentikan hingga diverifikasi ulang.",
        confirmLabel: "Ubah ke Pending",
        variant: "destructive",
      })
      if (!ok) return
    }
    setActionLoading(item.id)
    try {
      const res = await fetch("/api/admin/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: item.id, action }),
      })
      const data = await parseJsonSafe(res)

      if (res.ok) {
        toast({
          title: "Berhasil",
          description:
            action === "verify"
              ? `Domain ${item.domain} berhasil diverifikasi dan routing aktif.`
              : `Status domain ${item.domain} diubah menjadi pending.`,
        })
        if (dnsGuideDomain?.id === item.id && data.diagnostics) {
          setLiveDiagnostics(data.diagnostics as DnsDiagnosticsResult)
        }
        fetchDomains()
      } else {
        toast({
          variant: "destructive",
          title: action === "verify" ? "Verifikasi DNS Gagal" : "Gagal",
          description: (data.error as string) || "Gagal memperbarui status domain",
        })
        if (action === "verify" && data.diagnostics) {
          handleOpenDnsModal(item, data.diagnostics as DnsDiagnosticsResult)
          fetchDomains()
        }
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setActionLoading(null)
    }
  }

  const handleDeleteDomain = async () => {
    if (!domainToDelete) return
    setActionLoading(domainToDelete.id)
    try {
      const res = await fetch(`/api/admin/domains?id=${encodeURIComponent(domainToDelete.id)}`, {
        method: "DELETE",
      })
      const data = await parseJsonSafe(res)

      if (res.ok) {
        toast({ title: "Berhasil", description: `Domain ${domainToDelete.domain} berhasil dihapus.` })
        setDomainToDelete(null)
        fetchDomains()
      } else {
        toast({
          variant: "destructive",
          title: "Gagal",
          description: (data.error as string) || "Gagal menghapus domain",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setActionLoading(null)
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

  const displayedRecords: ExpectedDnsRecord[] =
    liveDiagnostics?.records || dnsGuideDomain?.expectedRecords || []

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
                  Custom Domains & SSL
                </h1>
                <Badge
                  variant="outline"
                  className="text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary border-primary/20 rounded-full"
                >
                  DNS Routing
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
                Pantau custom domain tenant, diagnostik DNS live (A/CNAME + TXT kepemilikan), dan sinkronisasi Edge Proxy.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setRefreshing(true)
                  fetchDomains()
                }}
                disabled={refreshing}
                className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${refreshing ? "animate-spin" : ""}`} />
                Muat Ulang
              </Button>
            </div>
          </div>

          {/* Global Stats Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Total Domain
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Globe className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-foreground tracking-tight">{totalAll}</div>
                <p className="text-[11px] text-muted-foreground mt-1">Seluruh domain terdaftar di platform</p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-emerald-500/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Terverifikasi & Aktif
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight">
                  {verifiedCount}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">DNS valid dan aktif di Edge Proxy</p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-amber-500/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Menunggu DNS
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Clock className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-amber-600 dark:text-amber-400 tracking-tight">
                  {pendingCount}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">Menunggu propagasi DNS tenant</p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-destructive/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-destructive">
                  Konfigurasi Salah
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center">
                  <AlertTriangle className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-destructive tracking-tight">{failedCount}</div>
                <p className="text-[11px] text-muted-foreground mt-1">Record A/CNAME atau TXT tidak cocok</p>
              </CardContent>
            </Card>
          </div>

          {/* Search & Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Cari domain, nama workspace, atau slug..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 rounded-xl text-xs bg-muted/20 border-border/80"
              />
            </div>

            <Select
              value={statusFilter}
              onValueChange={(val) => {
                setStatusFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="w-full sm:w-[170px] h-9 rounded-xl text-xs border-border/80">
                <SelectValue placeholder="Status DNS" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Status</SelectItem>
                <SelectItem value="verified">Terverifikasi</SelectItem>
                <SelectItem value="pending">Pending DNS</SelectItem>
                <SelectItem value="failed">Konfigurasi Salah</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={targetFilter}
              onValueChange={(val) => {
                setTargetFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="w-full sm:w-[170px] h-9 rounded-xl text-xs border-border/80">
                <SelectValue placeholder="Target Portal" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Target</SelectItem>
                <SelectItem value="cms">CMS Portal</SelectItem>
                <SelectItem value="workspace">Workspace Hub</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Domains Table */}
          <Card className="border border-border/80 shadow-xs overflow-hidden rounded-2xl bg-card">
            <Table className="border-collapse">
              <TableHeader>
                <TableRow className="bg-muted/30 border-b border-border/60 hover:bg-muted/30">
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[240px]">
                    Domain Kustom
                  </TableHead>
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[180px]">
                    Workspace Tenant
                  </TableHead>
                  <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[110px]">
                    Target
                  </TableHead>
                  <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[140px]">
                    Status DNS
                  </TableHead>
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[150px]">
                    Diverifikasi
                  </TableHead>
                  <TableHead className="p-4 h-auto text-right text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[210px]">
                    Aksi
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border/40">
                {domains.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="p-12 text-center text-muted-foreground whitespace-normal">
                      <Globe className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
                      <p className="text-xs font-semibold">Tidak ada custom domain yang sesuai filter</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Tenant dapat menambahkan custom domain pada menu Infrastruktur workspace mereka.
                      </p>
                    </TableCell>
                  </TableRow>
                ) : (
                  domains.map((item) => {
                    const isVerified = item.status === "verified"
                    const isFailed = item.status === "failed"
                    const isLoadingThis = actionLoading === item.id
                    const isTenantInactive = item.tenant && item.tenant.status !== "active"
                    const targetLabel = item.target === "workspace" ? "Workspace" : "CMS Portal"

                    return (
                      <TableRow key={item.id} className="hover:bg-muted/10 transition-colors border-b-0">
                        <TableCell className="p-4 whitespace-normal">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                              <Globe className="h-4 w-4" />
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-xs text-foreground font-mono">{item.domain}</span>
                                <a
                                  href={`https://${item.domain}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Buka ${item.domain} di tab baru`}
                                  className="text-muted-foreground hover:text-primary transition-colors"
                                >
                                  <ArrowUpRight className="h-3 w-3" />
                                </a>
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                {item.isPrimary && (
                                  <Badge
                                    variant="outline"
                                    className="text-[9px] font-bold px-1.5 py-0 h-4 border-primary/30 text-primary"
                                  >
                                    Primary
                                  </Badge>
                                )}
                                {item.domainInfo && (
                                  <Badge variant="secondary" className="text-[9px] font-mono px-1.5 py-0 h-4">
                                    {item.domainInfo.isApex ? "Apex" : "Subdomain"}
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="p-4 whitespace-normal">
                          <div className="flex items-center gap-2">
                            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <div>
                              <Link
                                href={`/admin/tenants?search=${encodeURIComponent(item.tenant?.slug || "")}`}
                                className="text-xs font-bold text-foreground hover:text-primary transition-colors inline-flex items-center gap-1"
                              >
                                {item.tenant?.name || "Unknown Tenant"}
                              </Link>
                              <div className="flex items-center gap-1.5">
                                <p className="text-[10px] text-muted-foreground font-mono">/{item.tenant?.slug}</p>
                                {isTenantInactive && (
                                  <Badge
                                    variant="destructive"
                                    className="text-[9px] px-1.5 py-0 h-4 font-bold uppercase"
                                  >
                                    {item.tenant.status}
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="p-4 text-center">
                          <Badge variant="outline" className="text-[10px] font-bold rounded-full">
                            {targetLabel}
                          </Badge>
                        </TableCell>

                        <TableCell className="p-4 text-center">
                          {isVerified ? (
                            <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold rounded-full">
                              <CheckCircle2 className="h-3 w-3 mr-1" /> Verified & Aktif
                            </Badge>
                          ) : isFailed ? (
                            <Badge variant="destructive" className="text-[10px] font-bold rounded-full">
                              <XCircle className="h-3 w-3 mr-1" /> DNS Salah
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[10px] font-bold rounded-full">
                              <Clock className="h-3 w-3 mr-1" /> Pending DNS
                            </Badge>
                          )}
                        </TableCell>

                        <TableCell className="p-4 text-xs text-muted-foreground">
                          {item.verifiedAt
                            ? new Date(item.verifiedAt).toLocaleDateString("id-ID", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "-"}
                        </TableCell>

                        <TableCell className="p-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenDnsModal(item)}
                              className="h-8 text-[11px] font-bold text-muted-foreground hover:text-foreground rounded-lg"
                            >
                              DNS & Diagnostik
                            </Button>

                            {isVerified ? (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isLoadingThis}
                                onClick={() => handleUpdateStatus(item, "set_pending")}
                                className="h-8 text-[11px] font-bold rounded-lg border-border/80"
                              >
                                {isLoadingThis && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
                                Set Pending
                              </Button>
                            ) : (
                              <Button
                                variant="default"
                                size="sm"
                                disabled={isLoadingThis || isTenantInactive}
                                title={
                                  isTenantInactive
                                    ? "Workspace tidak aktif — aktifkan workspace terlebih dahulu"
                                    : "Jalankan verifikasi DNS live"
                                }
                                onClick={() => handleUpdateStatus(item, "verify")}
                                className="h-8 text-[11px] font-bold rounded-lg shadow-xs"
                              >
                                {isLoadingThis && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
                                Verifikasi
                              </Button>
                            )}

                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Hapus domain ${item.domain}`}
                              disabled={isLoadingThis}
                              onClick={() => setDomainToDelete(item)}
                              className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>

            {totalPages > 1 && (
              <div className="flex items-center justify-between p-4 border-t border-border/60">
                <span className="text-xs text-muted-foreground">
                  Halaman {page} dari {totalPages} &bull; {filteredTotal} domain cocok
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
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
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

      {/* DNS Instructions & Live Diagnostics Modal */}
      <Dialog
        open={!!dnsGuideDomain}
        onOpenChange={(open) => {
          if (!open) {
            setDnsGuideDomain(null)
            setLiveDiagnostics(null)
          }
        }}
      >
        <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Globe className="h-4 w-4 text-primary" />
              Konfigurasi & Diagnostik DNS: <span className="font-mono">{dnsGuideDomain?.domain}</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Record DNS aktual (A/CNAME + TXT kepemilikan wajib) yang harus dipasang tenant. Klik{" "}
              <strong>Cek DNS Live</strong> untuk melihat hasil resolver server saat ini.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs max-h-[65vh] overflow-y-auto pr-1">
            {liveDiagnostics && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  liveDiagnostics.verified
                    ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                    : liveDiagnostics.status === "invalid_configuration"
                    ? "bg-destructive/10 border-destructive/20 text-destructive"
                    : "bg-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-300"
                }`}
              >
                {liveDiagnostics.verified ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : liveDiagnostics.status === "invalid_configuration" ? (
                  <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-bold">
                    {liveDiagnostics.verified
                      ? "Verifikasi Live DNS Berhasil"
                      : liveDiagnostics.status === "invalid_configuration"
                      ? "Ditemukan Salah Konfigurasi DNS"
                      : "Menunggu Propagasi DNS"}
                  </p>
                  <p className="text-[11px] opacity-90 mt-0.5">{liveDiagnostics.summaryMessage}</p>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              {displayedRecords.map((rec, idx) => {
                const nameKey = `name-${idx}`
                const valKey = `val-${idx}`
                return (
                  <div
                    key={`${rec.type}-${rec.name}-${idx}`}
                    className="p-3.5 rounded-xl bg-muted/30 border border-border/60 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="font-mono text-[10px] font-bold">
                          {rec.type}
                        </Badge>
                        <span className="font-semibold text-foreground">{rec.description}</span>
                        {rec.required && (
                          <Badge variant="secondary" className="text-[9px] font-bold uppercase">
                            Wajib
                          </Badge>
                        )}
                      </div>

                      {rec.status && (
                        <Badge
                          className={
                            rec.status === "valid"
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px]"
                              : rec.status === "invalid"
                              ? "bg-destructive/10 text-destructive border-destructive/20 text-[10px]"
                              : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[10px]"
                          }
                        >
                          {rec.status === "valid"
                            ? "Valid"
                            : rec.status === "invalid"
                            ? "Tidak Cocok"
                            : "Belum Terdeteksi"}
                        </Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                      <div className="bg-card p-2 rounded-lg border border-border/60 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-muted-foreground block text-[9px] font-sans uppercase">
                            Host / Name
                          </span>
                          <span className="truncate block">{rec.name}</span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Salin host ${rec.name}`}
                          onClick={() => handleCopy(nameKey, rec.name)}
                          className="h-7 w-7 shrink-0"
                        >
                          {copiedKey === nameKey ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>

                      <div className="bg-card p-2 rounded-lg border border-border/60 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-muted-foreground block text-[9px] font-sans uppercase">
                            Target / Value
                          </span>
                          <span className="truncate block" title={rec.value}>
                            {rec.value}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Salin nilai ${rec.type}`}
                          onClick={() => handleCopy(valKey, rec.value)}
                          className="h-7 w-7 shrink-0"
                        >
                          {copiedKey === valKey ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {rec.message && (
                      <p className="text-[11px] text-muted-foreground">
                        {rec.message}
                        {rec.actualValue ? (
                          <span className="font-mono text-foreground ml-1">({rec.actualValue})</span>
                        ) : null}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>

            <div className="flex items-start gap-2 p-3 rounded-xl bg-primary/5 border border-primary/20 text-[11px] text-muted-foreground">
              <Info className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
              <span>
                Kedua routing (A/CNAME) dan kepemilikan TXT <code className="font-mono">_sacms-challenge</code> wajib valid
                agar domain dapat diverifikasi dan disinkronkan ke Edge Proxy Redis.
              </span>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            {dnsGuideDomain && (
              <Button
                type="button"
                variant="outline"
                disabled={diagnosing}
                onClick={() => handleDiagnoseLive(dnsGuideDomain)}
                className="rounded-xl text-xs font-bold h-9"
              >
                {diagnosing ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Activity className="h-3.5 w-3.5 mr-1.5" />
                )}
                Cek DNS Live
              </Button>
            )}
            <Button
              type="button"
              onClick={() => {
                setDnsGuideDomain(null)
                setLiveDiagnostics(null)
              }}
              className="rounded-xl text-xs font-bold h-9"
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <AlertDialog
        open={!!domainToDelete}
        onOpenChange={(open) => {
          if (!open && !actionLoading) setDomainToDelete(null)
        }}
      >
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-xl bg-card max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold">Hapus Custom Domain?</AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              Domain <strong className="font-mono">{domainToDelete?.domain}</strong> akan dicopot dari workspace{" "}
              <strong>{domainToDelete?.tenant?.name}</strong> dan cache Edge Proxy Redis akan langsung dibersihkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
            <AlertDialogCancel disabled={!!actionLoading} className="rounded-xl text-xs font-bold h-9">
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={!!actionLoading}
              onClick={(e) => {
                e.preventDefault()
                handleDeleteDomain()
              }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-xl text-xs font-bold h-9"
            >
              {actionLoading ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
              Hapus Domain
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
