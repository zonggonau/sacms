"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import {
  Webhook,
  Activity,
  AlertTriangle,
  RefreshCw,
  Trash2,
  CheckCircle2,
  XCircle,
  Loader2,
  Building2,
  Clock,
  RotateCcw,
  Eye,
  Search,
  ChevronLeft,
  ChevronRight,
  Power,
  ShieldAlert,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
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

interface WebhookTenantRef {
  id: string
  name: string
  slug: string
}

interface WebhookItem {
  id: string
  name: string
  url: string
  enabled: boolean
  hookType: string
  events: string[] | unknown
  failureCount: number
  lastTriggeredAt: string | null
  tenant: WebhookTenantRef
  _count: {
    deadLetters: number
    logs: number
  }
}

interface WebhookLogItem {
  id: string
  event: string
  payload: unknown
  response: string | null
  responseTruncated?: boolean
  statusCode: number | null
  success: boolean
  duration: number | null
  error: string | null
  createdAt: string
  webhook: {
    id: string
    name: string
    url: string
    tenant?: WebhookTenantRef
  }
}

interface DeadLetterItem {
  id: string
  event: string
  payload: unknown
  lastError: string | null
  attempts: number
  maxAttempts: number
  status: string
  nextRetryAt: string | null
  createdAt: string
  webhook: {
    id: string
    name: string
    url: string
    enabled: boolean
    tenant: WebhookTenantRef
  }
}

interface WebhookStats {
  totalWebhooks: number
  activeWebhooks: number
  failingWebhooks: number
  deadLetterCount: number
  exhaustedOrReplayedDlqCount: number
  successLogsCount: number
  failedLogsCount: number
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const parsed = await res.json()
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-"
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function formatJsonPreview(value: unknown): string {
  try {
    if (typeof value === "string") {
      try {
        return JSON.stringify(JSON.parse(value), null, 2)
      } catch {
        return value
      }
    }
    return JSON.stringify(value ?? {}, null, 2)
  } catch {
    return String(value ?? "")
  }
}

function Pager({
  page,
  totalPages,
  totalItems,
  onChange,
}: {
  page: number
  totalPages: number
  totalItems: number
  onChange: (p: number) => void
}) {
  if (totalPages <= 1) return null
  return (
    <div className="flex items-center justify-between p-4 border-t border-border/60">
      <span className="text-xs text-muted-foreground">
        Halaman {page} dari {totalPages} &bull; {totalItems} item
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="rounded-lg h-8 text-xs font-bold"
        >
          <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Sebelumnya
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="rounded-lg h-8 text-xs font-bold"
        >
          Berikutnya <ChevronRight className="h-3.5 w-3.5 ml-1" />
        </Button>
      </div>
    </div>
  )
}

export default function AdminWebhooksPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [activeTab, setActiveTab] = useState<"dlq" | "logs" | "webhooks">("dlq")
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([])
  const [logs, setLogs] = useState<WebhookLogItem[]>([])
  const [deadLetters, setDeadLetters] = useState<DeadLetterItem[]>([])
  const [stats, setStats] = useState<WebhookStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [dlqStatus, setDlqStatus] = useState("all")
  const [logStatus, setLogStatus] = useState("all")
  const [webhookStatus, setWebhookStatus] = useState("all")

  const [webhooksPage, setWebhooksPage] = useState(1)
  const [webhooksTotalPages, setWebhooksTotalPages] = useState(1)
  const [webhooksTotal, setWebhooksTotal] = useState(0)
  const [logsPage, setLogsPage] = useState(1)
  const [logsTotalPages, setLogsTotalPages] = useState(1)
  const [logsTotal, setLogsTotal] = useState(0)
  const [dlqPage, setDlqPage] = useState(1)
  const [dlqTotalPages, setDlqTotalPages] = useState(1)
  const [dlqTotal, setDlqTotal] = useState(0)

  const [actionId, setActionId] = useState<string | null>(null)
  const [selectedPayload, setSelectedPayload] = useState<DeadLetterItem | null>(null)
  const [selectedLog, setSelectedLog] = useState<WebhookLogItem | null>(null)
  const [confirmPurge, setConfirmPurge] = useState(false)
  const [purgeIncludePending, setPurgeIncludePending] = useState(false)
  const [isPurging, setIsPurging] = useState(false)

  const isAdmin = session?.user?.role === "super_admin" || session?.user?.role === "admin"

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login")
    }
  }, [status, router])

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setDlqPage(1)
      setLogsPage(1)
      setWebhooksPage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [search])

  const fetchData = useCallback(
    async (scope?: "webhooks" | "logs" | "dlq", signal?: AbortSignal) => {
      try {
        const params = new URLSearchParams({
          webhooksPage: String(webhooksPage),
          logsPage: String(logsPage),
          dlqPage: String(dlqPage),
        })
        if (scope) params.set("scope", scope)
        if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim())
        if (dlqStatus !== "all") params.set("dlqStatus", dlqStatus)
        if (logStatus !== "all") params.set("logStatus", logStatus)
        if (webhookStatus !== "all") params.set("webhookStatus", webhookStatus)

        const res = await fetch(`/api/admin/webhooks?${params.toString()}`, { signal })
        const data = await parseJsonSafe(res)
        if (res.ok) {
          if (!scope || scope === "webhooks") {
            setWebhooks((data.webhooks as WebhookItem[]) || [])
            setWebhooksTotalPages(Math.max(1, Number(data.webhooksTotalPages || 1)))
            setWebhooksTotal(Number(data.webhooksTotal || 0))
          }
          if (!scope || scope === "logs") {
            setLogs((data.recentLogs as WebhookLogItem[]) || [])
            setLogsTotalPages(Math.max(1, Number(data.logsTotalPages || 1)))
            setLogsTotal(Number(data.logsTotal || 0))
          }
          if (!scope || scope === "dlq") {
            setDeadLetters((data.deadLetters as DeadLetterItem[]) || [])
            setDlqTotalPages(Math.max(1, Number(data.dlqTotalPages || 1)))
            setDlqTotal(Number(data.dlqTotal || 0))
          }
          setStats((data.stats as WebhookStats) || null)
        } else {
          toast({
            variant: "destructive",
            title: "Gagal",
            description: (data.error as string) || "Gagal memuat data webhook",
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
    [webhooksPage, logsPage, dlqPage, debouncedSearch, dlqStatus, logStatus, webhookStatus, toast]
  )

  useEffect(() => {
    if (!isAdmin) {
      if (status === "authenticated") setLoading(false)
      return
    }
    const controller = new AbortController()
    fetchData(undefined, controller.signal)
    return () => controller.abort()
  }, [isAdmin, status, fetchData])

  const handleRetry = async (deadLetterId: string) => {
    setActionId(deadLetterId)
    try {
      const res = await fetch("/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", deadLetterId }),
      })
      const data = await parseJsonSafe(res)
      if (res.ok && data.success) {
        toast({ title: "Berhasil", description: "Webhook berhasil dikirim ulang ke endpoint tujuan." })
      } else {
        toast({
          variant: "destructive",
          title: "Pengiriman Ulang Gagal",
          description: (data.error as string) || "Endpoint tujuan mengembalikan error",
        })
      }
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setActionId(null)
    }
  }

  const handleDeleteDlq = async (deadLetterId: string) => {
    const ok = await confirm({
      title: "Hapus entri Dead Letter Queue?",
      description: "Payload event webhook yang gagal ini akan dihapus permanen dan tidak bisa dikirim ulang.",
      confirmLabel: "Hapus Entri DLQ",
      variant: "destructive",
    })
    if (!ok) return
    setActionId(deadLetterId)
    try {
      const res = await fetch("/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_dlq", deadLetterId }),
      })
      const data = await parseJsonSafe(res)
      if (res.ok) {
        toast({ title: "Berhasil", description: "Entri dead letter berhasil dihapus." })
        fetchData("dlq")
      } else {
        toast({
          variant: "destructive",
          title: "Gagal",
          description: (data.error as string) || "Gagal menghapus entri DLQ",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setActionId(null)
    }
  }

  const handlePurgeDlq = async () => {
    setIsPurging(true)
    try {
      const mode = purgeIncludePending ? "all" : "exhausted_and_replayed"
      const res = await fetch("/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "purge_dlq", mode }),
      })
      const data = await parseJsonSafe(res)
      if (res.ok) {
        toast({
          title: "Berhasil",
          description: (data.message as string) || "Antrean DLQ berhasil dibersihkan.",
        })
        setConfirmPurge(false)
        setPurgeIncludePending(false)
        fetchData()
      } else {
        toast({
          variant: "destructive",
          title: "Gagal Membersihkan DLQ",
          description: (data.error as string) || "Terjadi kesalahan saat menghapus antrean DLQ.",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setIsPurging(false)
    }
  }

  const handleToggleWebhook = async (item: WebhookItem) => {
    if (item.enabled) {
      const ok = await confirm({
        title: `Nonaktifkan webhook "${item.name}"?`,
        description: "Pengiriman event ke endpoint tenant ini akan dihentikan hingga diaktifkan kembali.",
        confirmLabel: "Nonaktifkan Webhook",
        variant: "destructive",
      })
      if (!ok) return
    }
    setActionId(item.id)
    try {
      const res = await fetch("/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_webhook",
          webhookId: item.id,
          enabled: !item.enabled,
        }),
      })
      const data = await parseJsonSafe(res)
      if (res.ok) {
        toast({
          title: "Berhasil",
          description: (data.message as string) || "Status webhook diperbarui.",
        })
        fetchData("webhooks")
      } else {
        toast({
          variant: "destructive",
          title: "Gagal",
          description: (data.error as string) || "Gagal memperbarui status webhook.",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setActionId(null)
    }
  }

  const handleResetFailures = async (item: WebhookItem) => {
    setActionId(item.id)
    try {
      const res = await fetch("/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_failures", webhookId: item.id }),
      })
      const data = await parseJsonSafe(res)
      if (res.ok) {
        toast({
          title: "Berhasil",
          description: (data.message as string) || "Failure counter berhasil direset.",
        })
        fetchData("webhooks")
      } else {
        toast({
          variant: "destructive",
          title: "Gagal",
          description: (data.error as string) || "Gagal mereset failure counter.",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setActionId(null)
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

  const totalLogsAll = (stats?.successLogsCount || 0) + (stats?.failedLogsCount || 0)
  const successRate =
    totalLogsAll > 0 ? Math.round(((stats?.successLogsCount || 0) / totalLogsAll) * 100) : 100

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
                  Webhooks & Dead Letter Queue
                </h1>
                <Badge
                  variant="outline"
                  className="text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary border-primary/20 rounded-full"
                >
                  Delivery Monitor
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
                Pantau pengiriman webhook lintas tenant, inspeksi payload/respons log, kendalikan circuit breaker, dan kelola antrean DLQ.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setRefreshing(true)
                  fetchData()
                }}
                disabled={refreshing}
                className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${refreshing ? "animate-spin" : ""}`} />
                Muat Ulang
              </Button>
            </div>
          </div>

          {/* Stats Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Total Endpoint
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Webhook className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-foreground tracking-tight">
                  {stats?.totalWebhooks ?? 0}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {stats?.activeWebhooks ?? 0} aktif
                  {(stats?.failingWebhooks ?? 0) > 0
                    ? ` • ${stats?.failingWebhooks} circuit open`
                    : ""}
                </p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-destructive/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-destructive">
                  Dead Letter Queue
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center">
                  <AlertTriangle className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-destructive tracking-tight">
                  {stats?.deadLetterCount ?? 0}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {stats?.exhaustedOrReplayedDlqCount ?? 0} exhausted / replayed
                </p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-emerald-500/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Success Rate
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight">
                  {successRate}%
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {stats?.successLogsCount ?? 0} pengiriman sukses
                </p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-amber-500/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Failed Logs
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Activity className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-amber-600 dark:text-amber-400 tracking-tight">
                  {stats?.failedLogsCount ?? 0}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">Total kegagalan pengiriman tercatat</p>
              </CardContent>
            </Card>
          </div>

          {/* Search & Tab-Specific Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Cari workspace, URL endpoint, event, atau pesan error..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 rounded-xl text-xs bg-muted/20 border-border/80"
              />
            </div>

            {activeTab === "dlq" && (
              <Select
                value={dlqStatus}
                onValueChange={(val) => {
                  setDlqStatus(val)
                  setDlqPage(1)
                }}
              >
                <SelectTrigger className="w-full sm:w-[190px] h-9 rounded-xl text-xs border-border/80">
                  <SelectValue placeholder="Status DLQ" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Status DLQ</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="retrying">Retrying</SelectItem>
                  <SelectItem value="exhausted">Exhausted</SelectItem>
                  <SelectItem value="replayed">Replayed</SelectItem>
                  <SelectItem value="processing">Processing</SelectItem>
                </SelectContent>
              </Select>
            )}

            {activeTab === "logs" && (
              <Select
                value={logStatus}
                onValueChange={(val) => {
                  setLogStatus(val)
                  setLogsPage(1)
                }}
              >
                <SelectTrigger className="w-full sm:w-[190px] h-9 rounded-xl text-xs border-border/80">
                  <SelectValue placeholder="Status Log" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Log</SelectItem>
                  <SelectItem value="success">Sukses (2xx)</SelectItem>
                  <SelectItem value="failed">Gagal / Error</SelectItem>
                </SelectContent>
              </Select>
            )}

            {activeTab === "webhooks" && (
              <Select
                value={webhookStatus}
                onValueChange={(val) => {
                  setWebhookStatus(val)
                  setWebhooksPage(1)
                }}
              >
                <SelectTrigger className="w-full sm:w-[190px] h-9 rounded-xl text-xs border-border/80">
                  <SelectValue placeholder="Status Endpoint" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Endpoint</SelectItem>
                  <SelectItem value="enabled">Aktif</SelectItem>
                  <SelectItem value="disabled">Nonaktif</SelectItem>
                  <SelectItem value="failing">Circuit Open (&ge; 3 gagal)</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Main Tabs */}
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as "dlq" | "logs" | "webhooks")}
            className="space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <TabsList className="bg-muted/40 p-1 rounded-xl border border-border/60 h-10 w-fit">
                <TabsTrigger
                  value="dlq"
                  className="rounded-lg text-xs font-bold data-[state=active]:bg-card data-[state=active]:shadow-xs px-4"
                >
                  Dead Letter Queue
                  {(stats?.deadLetterCount ?? 0) > 0 && (
                    <Badge variant="destructive" className="ml-2 text-[9px] px-1.5 h-4">
                      {stats?.deadLetterCount}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger
                  value="logs"
                  className="rounded-lg text-xs font-bold data-[state=active]:bg-card data-[state=active]:shadow-xs px-4"
                >
                  Log Pengiriman ({logsTotal})
                </TabsTrigger>
                <TabsTrigger
                  value="webhooks"
                  className="rounded-lg text-xs font-bold data-[state=active]:bg-card data-[state=active]:shadow-xs px-4"
                >
                  Endpoint Terdaftar ({webhooksTotal})
                </TabsTrigger>
              </TabsList>

              {activeTab === "dlq" && (stats?.deadLetterCount ?? 0) > 0 && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setConfirmPurge(true)}
                  className="rounded-xl h-8 text-xs font-bold shadow-xs"
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Bersihkan DLQ
                </Button>
              )}
            </div>

            {/* TAB 1: DEAD LETTER QUEUE */}
            <TabsContent value="dlq" className="m-0">
              <Card className="border border-border/80 shadow-xs overflow-hidden rounded-2xl bg-card">
                <Table className="border-collapse">
                  <TableHeader>
                    <TableRow className="bg-muted/30 border-b border-border/60 hover:bg-muted/30">
                      <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[240px]">
                        Event & Endpoint
                      </TableHead>
                      <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[160px]">
                        Workspace
                      </TableHead>
                      <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[200px]">
                        Status & Error Terakhir
                      </TableHead>
                      <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[90px]">
                        Attempt
                      </TableHead>
                      <TableHead className="p-4 h-auto text-right text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[210px]">
                        Aksi
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-border/40">
                    {deadLetters.length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={5} className="p-12 text-center text-muted-foreground whitespace-normal">
                          <CheckCircle2 className="h-8 w-8 mx-auto text-emerald-500/60 mb-2" />
                          <p className="text-xs font-semibold">Antrean Dead Letter Queue Bersih</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Tidak ada entri DLQ yang cocok dengan filter saat ini.
                          </p>
                        </TableCell>
                      </TableRow>
                    ) : (
                      deadLetters.map((dl) => {
                        const isBusy = actionId === dl.id
                        const isWebhookDisabled = !dl.webhook.enabled
                        const isProcessing = dl.status === "processing"
                        return (
                          <TableRow key={dl.id} className="hover:bg-muted/10 transition-colors border-b-0">
                            <TableCell className="p-4 whitespace-normal">
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <Badge
                                    variant="outline"
                                    className="font-mono text-[10px] font-bold bg-primary/5 text-primary border-primary/20"
                                  >
                                    {dl.event}
                                  </Badge>
                                  <span className="text-[10px] text-muted-foreground">
                                    {formatDateTime(dl.createdAt)}
                                  </span>
                                </div>
                                <p className="text-xs font-mono text-muted-foreground truncate max-w-[280px]" title={dl.webhook.url}>
                                  {dl.webhook.url}
                                </p>
                                {isWebhookDisabled && (
                                  <Badge variant="outline" className="text-[9px] text-destructive border-destructive/30">
                                    Endpoint Nonaktif
                                  </Badge>
                                )}
                              </div>
                            </TableCell>

                            <TableCell className="p-4 whitespace-normal">
                              <div className="flex items-center gap-2">
                                <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                <div>
                                  <Link
                                    href={`/admin/tenants?search=${encodeURIComponent(dl.webhook.tenant.slug)}`}
                                    className="text-xs font-bold text-foreground hover:text-primary transition-colors"
                                  >
                                    {dl.webhook.tenant.name}
                                  </Link>
                                  <p className="text-[10px] text-muted-foreground font-mono">
                                    /{dl.webhook.tenant.slug}
                                  </p>
                                </div>
                              </div>
                            </TableCell>

                            <TableCell className="p-4 whitespace-normal">
                              <div className="space-y-1">
                                <Badge
                                  variant={dl.status === "exhausted" ? "destructive" : "outline"}
                                  className="text-[9px] uppercase font-bold"
                                >
                                  {dl.status}
                                </Badge>
                                <p
                                  className="text-[11px] font-mono text-destructive line-clamp-2"
                                  title={dl.lastError || ""}
                                >
                                  {dl.lastError || "-"}
                                </p>
                              </div>
                            </TableCell>

                            <TableCell className="p-4 text-center">
                              <Badge variant="secondary" className="font-mono text-[10px] font-bold">
                                {dl.attempts} / {dl.maxAttempts}
                              </Badge>
                            </TableCell>

                            <TableCell className="p-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setSelectedPayload(dl)}
                                  className="h-8 text-[11px] font-bold text-muted-foreground hover:text-foreground rounded-lg"
                                >
                                  <Eye className="h-3.5 w-3.5 mr-1" /> Payload
                                </Button>
                                <Button
                                  variant="default"
                                  size="sm"
                                  disabled={isBusy || isWebhookDisabled || isProcessing}
                                  title={
                                    isWebhookDisabled
                                      ? "Aktifkan endpoint terlebih dahulu"
                                      : isProcessing
                                      ? "Sedang diproses"
                                      : "Kirim ulang payload"
                                  }
                                  onClick={() => handleRetry(dl.id)}
                                  className="h-8 text-[11px] font-bold rounded-lg shadow-xs"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                                  ) : (
                                    <RotateCcw className="h-3 w-3 mr-1" />
                                  )}
                                  Retry
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Hapus entri DLQ ${dl.event}`}
                                  disabled={isBusy}
                                  onClick={() => handleDeleteDlq(dl.id)}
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
                <Pager page={dlqPage} totalPages={dlqTotalPages} totalItems={dlqTotal} onChange={setDlqPage} />
              </Card>
            </TabsContent>

            {/* TAB 2: DELIVERY LOGS */}
            <TabsContent value="logs" className="m-0">
              <Card className="border border-border/80 shadow-xs overflow-hidden rounded-2xl bg-card">
                <Table className="border-collapse">
                  <TableHeader>
                    <TableRow className="bg-muted/30 border-b border-border/60 hover:bg-muted/30">
                      <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Event & Endpoint
                      </TableHead>
                      <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Workspace
                      </TableHead>
                      <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        HTTP Status
                      </TableHead>
                      <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Latency
                      </TableHead>
                      <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Waktu
                      </TableHead>
                      <TableHead className="p-4 h-auto text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Detail
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-border/40">
                    {logs.length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={6} className="p-12 text-center text-muted-foreground whitespace-normal">
                          <Activity className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
                          <p className="text-xs font-semibold">Belum ada log pengiriman webhook</p>
                        </TableCell>
                      </TableRow>
                    ) : (
                      logs.map((l) => (
                        <TableRow key={l.id} className="hover:bg-muted/10 transition-colors border-b-0">
                          <TableCell className="p-4 whitespace-normal">
                            <div className="space-y-0.5">
                              <span className="font-bold text-xs font-mono text-foreground">{l.event}</span>
                              <p className="text-[11px] font-mono text-muted-foreground truncate max-w-[300px]" title={l.webhook.url}>
                                {l.webhook.url}
                              </p>
                              {l.error && (
                                <p className="text-[10px] font-mono text-destructive truncate max-w-[300px]">
                                  {l.error}
                                </p>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="p-4 whitespace-normal">
                            {l.webhook.tenant ? (
                              <Link
                                href={`/admin/tenants?search=${encodeURIComponent(l.webhook.tenant.slug)}`}
                                className="text-xs font-semibold text-foreground hover:text-primary"
                              >
                                {l.webhook.tenant.name}
                              </Link>
                            ) : (
                              <span className="text-xs text-muted-foreground">-</span>
                            )}
                          </TableCell>

                          <TableCell className="p-4 text-center">
                            {l.success ? (
                              <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-mono font-bold rounded-full">
                                <CheckCircle2 className="h-3 w-3 mr-1" /> {l.statusCode || 200}
                              </Badge>
                            ) : (
                              <Badge variant="destructive" className="text-[10px] font-mono font-bold rounded-full">
                                <XCircle className="h-3 w-3 mr-1" /> {l.statusCode || "ERR"}
                              </Badge>
                            )}
                          </TableCell>

                          <TableCell className="p-4 text-center text-xs font-mono text-muted-foreground">
                            {l.duration != null ? `${l.duration}ms` : "-"}
                          </TableCell>

                          <TableCell className="p-4 text-xs text-muted-foreground">
                            {formatDateTime(l.createdAt)}
                          </TableCell>

                          <TableCell className="p-4 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setSelectedLog(l)}
                              className="h-8 text-[11px] font-bold text-muted-foreground hover:text-foreground rounded-lg"
                            >
                              <Eye className="h-3.5 w-3.5 mr-1" /> Inspect
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
                <Pager page={logsPage} totalPages={logsTotalPages} totalItems={logsTotal} onChange={setLogsPage} />
              </Card>
            </TabsContent>

            {/* TAB 3: REGISTERED ENDPOINTS */}
            <TabsContent value="webhooks" className="m-0">
              <Card className="border border-border/80 shadow-xs overflow-hidden rounded-2xl bg-card">
                <Table className="border-collapse">
                  <TableHeader>
                    <TableRow className="bg-muted/30 border-b border-border/60 hover:bg-muted/30">
                      <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[240px]">
                        Nama & URL Endpoint
                      </TableHead>
                      <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[160px]">
                        Workspace
                      </TableHead>
                      <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[120px]">
                        Kesehatan
                      </TableHead>
                      <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[120px]">
                        Status
                      </TableHead>
                      <TableHead className="p-4 h-auto text-right text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[200px]">
                        Kontrol Admin
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-border/40">
                    {webhooks.length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={5} className="p-12 text-center text-muted-foreground whitespace-normal">
                          <Webhook className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
                          <p className="text-xs font-semibold">Belum ada endpoint webhook terdaftar</p>
                        </TableCell>
                      </TableRow>
                    ) : (
                      webhooks.map((w) => {
                        const isBusy = actionId === w.id
                        const eventsList = Array.isArray(w.events) ? w.events : []
                        const isCircuitOpen = w.failureCount >= 3
                        return (
                          <TableRow key={w.id} className="hover:bg-muted/10 transition-colors border-b-0">
                            <TableCell className="p-4 whitespace-normal">
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-xs text-foreground">{w.name}</span>
                                  <Badge variant="outline" className="text-[9px] font-mono uppercase">
                                    {w.hookType || "async"}
                                  </Badge>
                                  <Badge variant="secondary" className="text-[9px] font-mono">
                                    {eventsList.length} event
                                  </Badge>
                                </div>
                                <p className="text-[11px] font-mono text-muted-foreground truncate max-w-[320px]" title={w.url}>
                                  {w.url}
                                </p>
                                <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                                  <Clock className="h-3 w-3" /> Terakhir dipicu: {formatDateTime(w.lastTriggeredAt)}
                                </p>
                              </div>
                            </TableCell>

                            <TableCell className="p-4 whitespace-normal">
                              <Link
                                href={`/admin/tenants?search=${encodeURIComponent(w.tenant.slug)}`}
                                className="text-xs font-bold text-foreground hover:text-primary"
                              >
                                {w.tenant.name}
                              </Link>
                              <p className="text-[10px] font-mono text-muted-foreground">/{w.tenant.slug}</p>
                            </TableCell>

                            <TableCell className="p-4 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <span className="text-[11px] font-mono text-muted-foreground">
                                  {w._count.logs} logs &bull; {w._count.deadLetters} DLQ
                                </span>
                                {isCircuitOpen ? (
                                  <Badge variant="destructive" className="text-[9px] font-bold">
                                    <ShieldAlert className="h-3 w-3 mr-1" /> {w.failureCount}x gagal (Circuit Open)
                                  </Badge>
                                ) : w.failureCount > 0 ? (
                                  <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[9px] font-bold">
                                    {w.failureCount}x gagal beruntun
                                  </Badge>
                                ) : (
                                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                                    Sehat
                                  </span>
                                )}
                              </div>
                            </TableCell>

                            <TableCell className="p-4 text-center">
                              {w.enabled ? (
                                <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold rounded-full">
                                  Active
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] font-bold rounded-full text-muted-foreground">
                                  Disabled
                                </Badge>
                              )}
                            </TableCell>

                            <TableCell className="p-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {w.failureCount > 0 && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={isBusy}
                                    onClick={() => handleResetFailures(w)}
                                    className="h-8 text-[11px] font-bold rounded-lg border-border/80"
                                  >
                                    {isBusy ? (
                                      <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                                    ) : (
                                      <RotateCcw className="h-3 w-3 mr-1" />
                                    )}
                                    Reset Fail
                                  </Button>
                                )}
                                <Button
                                  variant={w.enabled ? "outline" : "default"}
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() => handleToggleWebhook(w)}
                                  className="h-8 text-[11px] font-bold rounded-lg"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                                  ) : (
                                    <Power className="h-3 w-3 mr-1" />
                                  )}
                                  {w.enabled ? "Nonaktifkan" : "Aktifkan"}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
                <Pager
                  page={webhooksPage}
                  totalPages={webhooksTotalPages}
                  totalItems={webhooksTotal}
                  onChange={setWebhooksPage}
                />
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* DLQ Payload Inspector Dialog */}
      <Dialog open={!!selectedPayload} onOpenChange={(open) => !open && setSelectedPayload(null)}>
        <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[580px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Webhook className="h-4 w-4 text-primary" />
              Inspeksi Payload DLQ: <span className="font-mono">{selectedPayload?.event}</span>
            </DialogTitle>
            <DialogDescription className="text-xs font-mono break-all">
              {selectedPayload?.webhook.url}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {selectedPayload?.lastError && (
              <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-xs font-mono text-destructive">
                {selectedPayload.lastError}
              </div>
            )}
            <div className="bg-muted/40 border border-border/60 rounded-xl p-3 max-h-[320px] overflow-auto">
              <pre className="text-[11px] font-mono text-foreground whitespace-pre-wrap break-all">
                {formatJsonPreview(selectedPayload?.payload)}
              </pre>
            </div>
          </div>

          <DialogFooter>
            <Button onClick={() => setSelectedPayload(null)} className="rounded-xl text-xs font-bold h-9">
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delivery Log Inspector Dialog */}
      <Dialog open={!!selectedLog} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary" />
              Inspeksi Log Pengiriman: <span className="font-mono">{selectedLog?.event}</span>
            </DialogTitle>
            <DialogDescription className="text-xs font-mono break-all">
              {selectedLog?.webhook.url}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 max-h-[65vh] overflow-y-auto pr-1">
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <Badge variant={selectedLog?.success ? "outline" : "destructive"} className="font-mono text-[10px]">
                HTTP {selectedLog?.statusCode ?? "ERR"}
              </Badge>
              <Badge variant="secondary" className="font-mono text-[10px]">
                {selectedLog?.duration != null ? `${selectedLog.duration}ms` : "-"}
              </Badge>
              <span className="text-muted-foreground text-[11px]">{formatDateTime(selectedLog?.createdAt)}</span>
            </div>

            {selectedLog?.error && (
              <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-xs font-mono text-destructive">
                {selectedLog.error}
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Request Payload</p>
              <div className="bg-muted/40 border border-border/60 rounded-xl p-3 max-h-[200px] overflow-auto">
                <pre className="text-[11px] font-mono text-foreground whitespace-pre-wrap break-all">
                  {formatJsonPreview(selectedLog?.payload)}
                </pre>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Response Body</p>
                {selectedLog?.responseTruncated && (
                  <Badge variant="outline" className="text-[9px]">
                    Dipangkas ke 8 KB
                  </Badge>
                )}
              </div>
              <div className="bg-muted/40 border border-border/60 rounded-xl p-3 max-h-[200px] overflow-auto">
                <pre className="text-[11px] font-mono text-foreground whitespace-pre-wrap break-all">
                  {selectedLog?.response ? formatJsonPreview(selectedLog.response) : "(Kosong)"}
                </pre>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button onClick={() => setSelectedLog(null)} className="rounded-xl text-xs font-bold h-9">
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Safe DLQ Purge Confirmation */}
      <AlertDialog
        open={confirmPurge}
        onOpenChange={(open) => {
          if (!open && !isPurging) {
            setConfirmPurge(false)
            setPurgeIncludePending(false)
          }
        }}
      >
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-xl bg-card max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold">Bersihkan Antrean DLQ?</AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              Secara default, hanya entri berstatus <strong>exhausted</strong> dan <strong>replayed</strong> yang akan
              dihapus sehingga antrean retry aktif (<em>pending / retrying</em>) milik tenant tetap aman.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-destructive/5 border border-destructive/20">
            <Checkbox
              id="purge-include-pending"
              checked={purgeIncludePending}
              onCheckedChange={(checked) => setPurgeIncludePending(Boolean(checked))}
              disabled={isPurging}
            />
            <Label htmlFor="purge-include-pending" className="text-xs leading-snug cursor-pointer">
              <span className="font-bold text-destructive block">Hapus semua termasuk pending &amp; retrying</span>
              <span className="text-[11px] text-muted-foreground font-normal">
                Menghapus seluruh {stats?.deadLetterCount ?? 0} entri DLQ lintas semua workspace secara permanen.
              </span>
            </Label>
          </div>

          <AlertDialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
            <AlertDialogCancel disabled={isPurging} className="rounded-xl text-xs font-bold h-9">
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={isPurging}
              onClick={(e) => {
                e.preventDefault()
                handlePurgeDlq()
              }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-xl text-xs font-bold h-9"
            >
              {isPurging ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
              {purgeIncludePending ? "Hapus Semua DLQ" : "Bersihkan Exhausted & Replayed"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
