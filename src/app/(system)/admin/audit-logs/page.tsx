"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { AdminPageSkeleton } from "@/components/admin/admin-page-skeleton"
import { Label } from "@/components/ui/label"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import {
  ClipboardList, Search, Filter, RefreshCw,
  Eye, ShieldCheck, ChevronLeft, ChevronRight,
  Terminal, Copy, Check, Info, Download, Calendar, X,
} from "lucide-react"
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { JsonViewer } from "@/components/ui/json-viewer"
import { useToast } from "@/hooks/use-toast"
import { IpBadge } from "@/components/dashboard/ip-badge"
import { cn } from "@/lib/utils"
import { copyToClipboard } from "@/lib/clipboard"

interface AuditLog {
  id: string
  tenantId: string | null
  userId: string | null
  action: string
  entity: string
  entityId: string | null
  data: Record<string, unknown> | null
  ipAddress: string | null
  userAgent: string | null
  createdAt: string
  actor?: { id: string; name: string | null; email: string; role: string } | null
  tenant?: { id: string; name: string; slug: string } | null
}

function escapeCsvCell(raw: unknown): string {
  const str = String(raw ?? "")
  // Mitigate spreadsheet CSV formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str
  return `"${safe.replace(/"/g, '""')}"`
}

export default function AdminAuditLogsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()

  const [logs, setLogs] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalLogs, setTotalLogs] = useState(0)

  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null)
  const [copied, setCopied] = useState(false)

  // Filters
  const [actionFilter, setActionFilter] = useState("all")
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")

  const isSuperAdmin = session?.user?.role === "super_admin"

  useEffect(() => {
    if (status === "unauthenticated") router.push("/auth/login")
  }, [status, router])

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [search])

  const fetchLogs = useCallback(
    async (signal?: AbortSignal) => {
      setRefreshing(true)
      try {
        const params = new URLSearchParams({ page: String(page), limit: "25" })
        if (actionFilter !== "all") params.set("action", actionFilter)
        if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim())
        if (fromDate) params.set("from", fromDate)
        if (toDate) params.set("to", toDate)

        const res = await fetch(`/api/admin/audit-logs?${params.toString()}`, { signal })
        const data = await res.json().catch(() => ({}))
        if (res.ok) {
          setLogs(data.logs || [])
          setTotalPages(Math.max(1, Number(data.pagination?.totalPages || 1)))
          setTotalLogs(Number(data.pagination?.total || 0))
        } else {
          toast({
            variant: "destructive",
            title: "Gagal",
            description: data.error || "Gagal memuat audit log.",
          })
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return
        toast({
          variant: "destructive",
          title: "Terjadi Kesalahan",
          description: "Gagal menghubungi server audit log.",
        })
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [page, actionFilter, debouncedSearch, fromDate, toDate, toast]
  )

  useEffect(() => {
    if (!isSuperAdmin) return
    const controller = new AbortController()
    fetchLogs(controller.signal)
    return () => controller.abort()
  }, [isSuperAdmin, fetchLogs])

  const handleCopyJson = () => {
    if (!selectedLog) return
    copyToClipboard(
      JSON.stringify(
        {
          id: selectedLog.id,
          action: selectedLog.action,
          entity: selectedLog.entity,
          entityId: selectedLog.entityId,
          actor: selectedLog.actor || selectedLog.userId || "SYSTEM",
          tenant: selectedLog.tenant || selectedLog.tenantId,
          ipAddress: selectedLog.ipAddress,
          userAgent: selectedLog.userAgent,
          createdAt: selectedLog.createdAt,
          data: selectedLog.data,
        },
        null,
        2
      )
    )
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleExportCsv = () => {
    if (logs.length === 0) return
    const headers = [
      "ID",
      "Timestamp",
      "Action",
      "Entity",
      "EntityID",
      "ActorEmail",
      "ActorID",
      "WorkspaceSlug",
      "IPAddress",
      "PayloadJSON",
    ]
    const rows = logs.map((l) =>
      [
        l.id,
        l.createdAt,
        l.action,
        l.entity,
        l.entityId || "",
        l.actor?.email || "SYSTEM",
        l.userId || "",
        l.tenant?.slug || l.tenantId || "",
        l.ipAddress || "",
        l.data ? JSON.stringify(l.data) : "",
      ]
        .map(escapeCsvCell)
        .join(",")
    )
    const csv = [headers.join(","), ...rows].join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `sacms-audit-logs-page-${page}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const getActionBadge = (action: string) => {
    if (action.startsWith("auth.") || action.startsWith("user.") || action.startsWith("rbac.")) {
      return (
        <Badge className="bg-primary/10 text-primary border-primary/20 shadow-none font-bold text-[9px] px-2 py-0.5 rounded-full border">
          {action.toUpperCase()}
        </Badge>
      )
    }
    if (action.startsWith("content.") || action.startsWith("media.")) {
      return (
        <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 shadow-none font-bold text-[9px] px-2 py-0.5 rounded-full border">
          {action.toUpperCase()}
        </Badge>
      )
    }
    if (
      action.startsWith("license.") ||
      action.startsWith("vps.") ||
      action.includes("deleted") ||
      action.includes("revoked") ||
      action.includes("purged")
    ) {
      return (
        <Badge variant="destructive" className="shadow-none font-bold text-[9px] px-2 py-0.5 rounded-full">
          {action.toUpperCase()}
        </Badge>
      )
    }
    if (action.startsWith("settings.") || action.startsWith("database.") || action.startsWith("webhook.")) {
      return (
        <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 shadow-none font-bold text-[9px] px-2 py-0.5 rounded-full border">
          {action.toUpperCase()}
        </Badge>
      )
    }
    return (
      <Badge variant="outline" className="text-[9px] font-bold px-2 py-0.5 rounded-full border-border/60 text-muted-foreground">
        {action.toUpperCase()}
      </Badge>
    )
  }

  const hasFilters = actionFilter !== "all" || Boolean(search) || Boolean(fromDate) || Boolean(toDate)

  if (status === "loading") {
    return (
      <div className="flex flex-1 flex-col w-full">
        <AdminPageSkeleton layout="table" cardsCount={0} />
      </div>
    )
  }

  if (!isSuperAdmin) {
    return (
      <div className="flex flex-1 items-center justify-center p-12 text-center text-muted-foreground">
        <p>Akses dibatasi khusus untuk Super Administrator.</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex flex-1 flex-col w-full">
        <AdminPageSkeleton layout="table" cardsCount={0} />
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col w-full">
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">
                  Audit Log &amp; Jejak Aktivitas
                </h1>
                <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold rounded-full">
                  Immutable Log
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Riwayat forensik aktivitas platform, IAM, lisensi, infrastruktur, dan akses administratif ({totalLogs.toLocaleString("id-ID")} rekaman).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={logs.length === 0}
                className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchLogs()}
                disabled={refreshing}
                className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80"
              >
                <RefreshCw className={cn("h-3.5 w-3.5 mr-1.5", refreshing && "animate-spin")} /> Segarkan
              </Button>
            </div>
          </div>

          {/* Filter Bar */}
          <Card className="border border-border/80 shadow-xs bg-card rounded-2xl overflow-hidden">
            <CardContent className="p-3 flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Cari email aktor, slug workspace, IP, Resource ID, atau aksi..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 h-9 rounded-xl text-xs bg-background border-border/80"
                />
              </div>

              <Select
                value={actionFilter}
                onValueChange={(val) => {
                  setActionFilter(val)
                  setPage(1)
                }}
              >
                <SelectTrigger className="w-full lg:w-[220px] h-9 rounded-xl text-xs bg-background border-border/80">
                  <Filter className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                  <SelectValue placeholder="Kategori Aksi" />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-border bg-card max-h-80">
                  <SelectItem value="all" className="text-xs rounded-lg">Semua Aksi</SelectItem>
                  <SelectGroup>
                    <SelectLabel className="text-[10px]">Otentikasi</SelectLabel>
                    <SelectItem value="auth.login" className="text-xs rounded-lg">Login</SelectItem>
                    <SelectItem value="auth.register" className="text-xs rounded-lg">Registrasi</SelectItem>
                    <SelectItem value="auth.logout" className="text-xs rounded-lg">Logout</SelectItem>
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel className="text-[10px]">IAM, Users &amp; RBAC</SelectLabel>
                    <SelectItem value="user.created" className="text-xs rounded-lg">User Dibuat</SelectItem>
                    <SelectItem value="user.updated" className="text-xs rounded-lg">User Diperbarui</SelectItem>
                    <SelectItem value="user.role_changed" className="text-xs rounded-lg">Role User Diubah</SelectItem>
                    <SelectItem value="user.sessions_revoked" className="text-xs rounded-lg">Sesi User Dicabut</SelectItem>
                    <SelectItem value="user.override_updated" className="text-xs rounded-lg">Override Plan Diubah</SelectItem>
                    <SelectItem value="user.deleted" className="text-xs rounded-lg">User Dihapus</SelectItem>
                    <SelectItem value="rbac.updated" className="text-xs rounded-lg">RBAC Diperbarui</SelectItem>
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel className="text-[10px]">Enterprise Licenses</SelectLabel>
                    <SelectItem value="license.generated" className="text-xs rounded-lg">Lisensi Dibuat</SelectItem>
                    <SelectItem value="license.revealed" className="text-xs rounded-lg">Lisensi Dilihat</SelectItem>
                    <SelectItem value="license.updated" className="text-xs rounded-lg">Lisensi Diperbarui</SelectItem>
                    <SelectItem value="license.revoked" className="text-xs rounded-lg">Lisensi Dicabut</SelectItem>
                    <SelectItem value="license.reactivated" className="text-xs rounded-lg">Lisensi Diaktifkan Lagi</SelectItem>
                    <SelectItem value="license.activation_released" className="text-xs rounded-lg">Aktivasi Dilepas</SelectItem>
                    <SelectItem value="license.deleted" className="text-xs rounded-lg">Lisensi Dihapus</SelectItem>
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel className="text-[10px]">Konten &amp; Media</SelectLabel>
                    <SelectItem value="content.created" className="text-xs rounded-lg">Konten Dibuat</SelectItem>
                    <SelectItem value="content.updated" className="text-xs rounded-lg">Konten Diperbarui</SelectItem>
                    <SelectItem value="content.deleted" className="text-xs rounded-lg">Konten Dihapus</SelectItem>
                    <SelectItem value="content.published" className="text-xs rounded-lg">Konten Dipublikasikan</SelectItem>
                    <SelectItem value="content.unpublished" className="text-xs rounded-lg">Konten Ditarik</SelectItem>
                    <SelectItem value="media.uploaded" className="text-xs rounded-lg">Media Diunggah</SelectItem>
                    <SelectItem value="media.deleted" className="text-xs rounded-lg">Media Dihapus</SelectItem>
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel className="text-[10px]">Workspace &amp; Anggota</SelectLabel>
                    <SelectItem value="tenant.created" className="text-xs rounded-lg">Workspace Baru</SelectItem>
                    <SelectItem value="tenant.updated" className="text-xs rounded-lg">Workspace Diperbarui</SelectItem>
                    <SelectItem value="tenant.deleted" className="text-xs rounded-lg">Workspace Dihapus</SelectItem>
                    <SelectItem value="tenant.member_added" className="text-xs rounded-lg">Anggota Ditambahkan</SelectItem>
                    <SelectItem value="tenant.member_removed" className="text-xs rounded-lg">Anggota Dihapus</SelectItem>
                    <SelectItem value="tenant.member_role_changed" className="text-xs rounded-lg">Role Anggota Diubah</SelectItem>
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel className="text-[10px]">Infrastruktur &amp; Webhooks</SelectLabel>
                    <SelectItem value="api_token.created" className="text-xs rounded-lg">API Token Dibuat</SelectItem>
                    <SelectItem value="api_token.deleted" className="text-xs rounded-lg">API Token Dihapus</SelectItem>
                    <SelectItem value="webhook.updated" className="text-xs rounded-lg">Webhook Diperbarui</SelectItem>
                    <SelectItem value="webhook.dlq_replayed" className="text-xs rounded-lg">DLQ Direplay</SelectItem>
                    <SelectItem value="webhook.dlq_deleted" className="text-xs rounded-lg">DLQ Dihapus Satuan</SelectItem>
                    <SelectItem value="webhook.dlq_purged" className="text-xs rounded-lg">DLQ Dikosongkan</SelectItem>
                    <SelectItem value="database.tested" className="text-xs rounded-lg">Tes Koneksi DB</SelectItem>
                    <SelectItem value="database.cooldown_cleared" className="text-xs rounded-lg">Cooldown DB Direset</SelectItem>
                    <SelectItem value="vercel_project.deleted" className="text-xs rounded-lg">Project Vercel Dihapus</SelectItem>
                    <SelectItem value="vps.action_executed" className="text-xs rounded-lg">Aksi VPS Contabo</SelectItem>
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel className="text-[10px]">Sistem &amp; Settings</SelectLabel>
                    <SelectItem value="settings.updated" className="text-xs rounded-lg">Konfigurasi Sistem</SelectItem>
                    <SelectItem value="settings.secret_revealed" className="text-xs rounded-lg">Secret Dibuka</SelectItem>
                    <SelectItem value="settings.cache_purged" className="text-xs rounded-lg">Cache Dibersihkan</SelectItem>
                    <SelectItem value="single_type.updated" className="text-xs rounded-lg">Single Type Diperbarui</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>

              <div className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-muted-foreground shrink-0 hidden sm:block" />
                <Input
                  type="date"
                  aria-label="Tanggal mulai"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value)
                    setPage(1)
                  }}
                  className="h-9 w-full sm:w-[135px] rounded-xl text-xs bg-background border-border/80"
                />
                <span className="text-xs text-muted-foreground">–</span>
                <Input
                  type="date"
                  aria-label="Tanggal akhir"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value)
                    setPage(1)
                  }}
                  className="h-9 w-full sm:w-[135px] rounded-xl text-xs bg-background border-border/80"
                />
              </div>

              {hasFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearch("")
                    setActionFilter("all")
                    setFromDate("")
                    setToDate("")
                    setPage(1)
                  }}
                  className="h-9 rounded-xl text-xs text-muted-foreground"
                >
                  <X className="h-3.5 w-3.5 mr-1" /> Reset
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Table Area */}
          <Card className="border border-border/80 shadow-xs overflow-hidden bg-card rounded-2xl">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/30">
                  <TableRow className="border-b border-border/60">
                    <TableHead className="font-bold text-xs uppercase pl-5">Waktu</TableHead>
                    <TableHead className="font-bold text-xs uppercase">Aksi Event</TableHead>
                    <TableHead className="font-bold text-xs uppercase">Aktor &amp; Workspace</TableHead>
                    <TableHead className="font-bold text-xs uppercase">Sumber Daya</TableHead>
                    <TableHead className="font-bold text-xs uppercase">Sumber IP</TableHead>
                    <TableHead className="text-right font-bold text-xs uppercase pr-5">Detail</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-20 text-muted-foreground">
                        <ClipboardList className="h-10 w-10 mx-auto mb-2 opacity-20" />
                        <p className="font-bold text-xs text-foreground">Tidak ada catatan audit</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Coba ubah filter pencarian atau rentang tanggal.
                        </p>
                      </TableCell>
                    </TableRow>
                  ) : (
                    logs.map((log) => (
                      <TableRow
                        key={log.id}
                        className="hover:bg-muted/20 transition-colors border-b border-border/40 last:border-0 group"
                      >
                        <TableCell className="pl-5 py-3">
                          <div className="flex flex-col font-mono text-xs">
                            <span className="font-bold text-foreground">
                              {new Date(log.createdAt).toLocaleDateString("id-ID")}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(log.createdAt).toLocaleTimeString("id-ID")}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>{getActionBadge(log.action)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-[10px] font-bold text-primary shrink-0">
                              {log.actor?.name
                                ? log.actor.name.charAt(0).toUpperCase()
                                : log.userId
                                ? "U"
                                : "S"}
                            </div>
                            <div className="flex flex-col min-w-0">
                              <span
                                className="text-xs font-bold truncate max-w-[180px] text-foreground"
                                title={log.actor?.email || log.userId || "SYSTEM"}
                              >
                                {log.actor?.email || (log.userId ? log.userId.substring(0, 12) : "SYSTEM")}
                              </span>
                              {log.tenant ? (
                                <Link
                                  href={`/admin/tenants?search=${encodeURIComponent(log.tenant.slug)}`}
                                  className="text-[10px] text-muted-foreground hover:text-primary font-mono truncate max-w-[180px]"
                                >
                                  /{log.tenant.slug}
                                </Link>
                              ) : log.tenantId ? (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  T:{log.tenantId.substring(0, 8)}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="text-[10px] font-bold uppercase text-primary tracking-wider">
                              {log.entity}
                            </span>
                            <span
                              className="text-[10px] font-mono text-muted-foreground mt-0.5 truncate max-w-[140px]"
                              title={log.entityId || ""}
                            >
                              {log.entityId || "-"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <IpBadge ipAddress={log.ipAddress} showCountryName={false} />
                        </TableCell>
                        <TableCell className="text-right pr-5">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Lihat detail audit log ${log.action}`}
                            className="h-8 w-8 rounded-lg hover:bg-muted opacity-80 group-hover:opacity-100 transition-opacity"
                            onClick={() => setSelectedLog(log)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            {!loading && totalPages > 1 && (
              <div className="p-3 bg-muted/20 border-t border-border/60 flex items-center justify-between">
                <p className="text-xs text-muted-foreground">
                  Halaman <span className="font-bold text-foreground">{page}</span> dari{" "}
                  <span className="font-bold text-foreground">{totalPages}</span> &bull;{" "}
                  {totalLogs.toLocaleString("id-ID")} rekaman
                </p>
                <div className="flex gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1 || refreshing}
                    className="h-8 rounded-lg text-xs font-bold"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Sebelumnya
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages || refreshing}
                    className="h-8 rounded-lg text-xs font-bold"
                  >
                    Berikutnya <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </Card>

          {/* Security Banner */}
          <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl flex gap-3.5 text-foreground shadow-xs">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">
                Log Kepatuhan Tidak Dapat Diubah (Immutable)
              </p>
              <p className="text-xs leading-relaxed mt-0.5 text-muted-foreground">
                Aktivitas administratif dicatat secara append-only dan dilindungi dari modifikasi atau penghapusan manual.
              </p>
            </div>
          </div>
        </div>

        {/* Forensic Inspector Dialog — ALWAYS displays actor, IP, entity & user-agent even when payload data is null */}
        <Dialog open={!!selectedLog} onOpenChange={(open) => !open && setSelectedLog(null)}>
          <DialogContent className="sm:max-w-[640px] rounded-2xl border-border/80 shadow-xl p-0 overflow-hidden bg-card">
            <DialogHeader className="p-5 bg-muted/20 border-b border-border/60">
              <div className="flex items-center justify-between mr-6 gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl border border-primary/20 bg-primary/10 flex items-center justify-center text-primary shrink-0">
                    <Terminal className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <DialogTitle className="text-sm font-bold uppercase tracking-tight truncate">
                      {selectedLog?.action.replace(/\./g, " ")}
                    </DialogTitle>
                    <DialogDescription className="text-[11px] font-mono mt-0.5 truncate">
                      ID Log: {selectedLog?.id}
                    </DialogDescription>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-xl text-xs font-bold border-border/80 shrink-0"
                  onClick={handleCopyJson}
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500 mr-1" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                  {copied ? "Tersalin" : "Salin JSON"}
                </Button>
              </div>
            </DialogHeader>

            {selectedLog && (
              <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-muted/20 border border-border/60 space-y-0.5">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Identitas Aktor</p>
                    <p className="text-xs font-bold text-foreground break-all">
                      {selectedLog.actor?.email || selectedLog.userId || "SYSTEM"}
                    </p>
                    {selectedLog.actor?.name && (
                      <p className="text-[11px] text-muted-foreground">
                        {selectedLog.actor.name} ({selectedLog.actor.role})
                      </p>
                    )}
                    {selectedLog.userId && (
                      <p className="text-[10px] font-mono text-muted-foreground">{selectedLog.userId}</p>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-muted/20 border border-border/60 space-y-0.5">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Alamat IP &amp; Lokasi</p>
                    <div className="mt-1">
                      <IpBadge ipAddress={selectedLog.ipAddress} showCountryName={true} showCopy={true} />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-muted/20 border border-border/60 space-y-0.5">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Sumber Daya</p>
                    <p className="text-xs font-bold text-primary uppercase">{selectedLog.entity}</p>
                    <p className="text-[11px] font-mono text-muted-foreground break-all">
                      {selectedLog.entityId || "-"}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-muted/20 border border-border/60 space-y-0.5">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Workspace &amp; Waktu</p>
                    <p className="text-xs font-bold text-foreground">
                      {selectedLog.tenant ? `${selectedLog.tenant.name} (/${selectedLog.tenant.slug})` : selectedLog.tenantId || "Platform Global"}
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground">
                      {new Date(selectedLog.createdAt).toLocaleString("id-ID")}
                    </p>
                  </div>
                </div>

                {selectedLog.userAgent && (
                  <div className="p-3 rounded-xl bg-muted/20 border border-border/60">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase mb-0.5">User Agent</p>
                    <p className="text-[11px] font-mono text-foreground break-all">{selectedLog.userAgent}</p>
                  </div>
                )}

                {selectedLog.data ? (
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Payload Data
                    </Label>
                    <JsonViewer data={selectedLog.data} />
                  </div>
                ) : (
                  <div className="py-6 text-center text-muted-foreground bg-muted/10 rounded-xl border border-border/40">
                    <Info className="h-6 w-6 mx-auto mb-1.5 opacity-30" />
                    <p className="text-xs font-medium">Tidak ada payload JSON tambahan untuk rekaman audit ini.</p>
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}
