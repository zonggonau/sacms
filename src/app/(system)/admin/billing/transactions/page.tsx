"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import {
  AlertCircle, Loader2, CreditCard, Search, Filter, RefreshCw,
  ArrowLeft, Building2, Download, ChevronLeft, ChevronRight,
  ExternalLink, MoreHorizontal, Check, Copy, X
} from "lucide-react"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription
} from "@/components/ui/dialog"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { cn, formatRupiah } from "@/lib/utils"
import { copyToClipboard } from "@/lib/clipboard"
import { PURCHASE_CATEGORIES, type PurchaseCategory } from "@/lib/billing/purchase-category"

interface Transaction {
  id: string
  orderId: string
  amount: number
  status: string
  fulfillmentStatus: string | null
  paymentType: string | null
  createdAt: string
  transactionId: string | null
  category: PurchaseCategory
  productLabel: string
  subscription?: {
    user?: { name: string | null; email: string | null } | null
    tenantNameSnapshot?: string | null
    userNameSnapshot?: string | null
    tenant: {
      name: string
      slug: string
    } | null
  } | null
}

function canSyncTransaction(tx: Transaction): boolean {
  const s = tx.status.toLowerCase()
  if (s === "pending") return true
  if (tx.fulfillmentStatus === "needs_review") return true
  if (s === "success" && tx.fulfillmentStatus && tx.fulfillmentStatus !== "completed") return true
  return false
}

export default function AdminTransactionsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()

  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  // Filters
  const [statusFilter, setStatusFilter] = useState("all")
  const [categoryFilter, setCategoryFilter] = useState("all")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")
  const searchInput = useRef<HTMLInputElement>(null)
  const activeRequest = useRef<AbortController | null>(null)
  const appliedFilters = useRef(new URLSearchParams())
  const [exporting, setExporting] = useState(false)
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null)
  const canViewTransactions = session?.user?.role === "super_admin" || session?.user?.role === "finance"

  // Details Modal
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null)
  const [copied, setCopied] = useState(false)

  const fetchTransactions = useCallback(async (p: number = 1) => {
    activeRequest.current?.abort()
    const request = new AbortController()
    activeRequest.current = request
    setRefreshing(true)
    setLoadError(false)
    try {
      const params = new URLSearchParams({ page: String(p), limit: "20" })
      if (statusFilter !== "all") params.set("status", statusFilter)
      if (categoryFilter !== "all") params.set("category", categoryFilter)
      if (fromDate) params.set("from", fromDate)
      if (toDate) params.set("to", toDate)
      const search = searchInput.current?.value.trim()
      if (search) params.set("search", search)

      const response = await fetch(`/api/admin/billing/transactions?${params}`, { signal: request.signal })
      if (!response.ok) throw new Error(`Transaction request failed with HTTP ${response.status}`)
      const data = await response.json()
      if (request.signal.aborted) return

      params.delete("page")
      params.delete("limit")
      appliedFilters.current = params
      setTransactions(data.transactions)
      setTotalPages(Math.max(1, data.pagination.totalPages))
      setPage(data.pagination.page)
    } catch (error) {
      if (!request.signal.aborted) {
        console.error("Failed to fetch transactions:", error)
        setLoadError(true)
      }
    } finally {
      if (!request.signal.aborted) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [statusFilter, categoryFilter, fromDate, toDate])

  useEffect(() => {
    if (status === "unauthenticated") router.push("/auth/login")
    if (status === "authenticated" && !canViewTransactions) router.push("/dashboard")
  }, [status, canViewTransactions, router])

  useEffect(() => {
    if (canViewTransactions) void fetchTransactions(1)
    return () => activeRequest.current?.abort()
  }, [canViewTransactions, fetchTransactions])

  const exportCSV = async () => {
    setExporting(true)
    try {
      const params = new URLSearchParams(appliedFilters.current)
      params.set("format", "csv")
      const response = await fetch("/api/admin/billing/transactions?" + params)
      if (!response.ok) {
        const err = await response.json().catch(() => null)
        throw new Error(err?.error || "CSV export failed")
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement("a")
      link.href = url
      link.download = "transaksi_sacms.csv"
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast({ title: "Ekspor Berhasil", description: "Seluruh transaksi yang cocok dengan filter telah diunduh." })
    } catch (err) {
      toast({
        title: "Gagal Mengekspor Transaksi",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setExporting(false)
    }
  }

  const handleSync = async (orderId: string) => {
    if (syncingOrderId) return
    setSyncingOrderId(orderId)
    toast({ title: "Menyinkronkan status..." })
    try {
      const res = await fetch("/api/admin/billing/transactions/" + encodeURIComponent(orderId) + "/sync", { method: "POST" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast({ variant: "destructive", title: "Gagal Sinkronisasi", description: data.error || "Gagal memeriksa status transaksi ke Midtrans" })
        return
      }
      await fetchTransactions(page)
      toast({
        title: data.status === "pending" ? "Status Belum Berubah" : "Status Berhasil Disinkronkan",
        description: `Status transaksi saat ini: ${data.status}${data.fulfillmentStatus ? ` (${data.fulfillmentStatus})` : ""}`,
      })
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan saat sinkronisasi" })
    } finally {
      setSyncingOrderId(null)
    }
  }

  const resetDateFilters = () => {
    setFromDate("")
    setToDate("")
  }

  const getStatusBadge = (txStatus: string) => {
    const s = txStatus.toLowerCase()
    if (s === "success" || s === "settlement" || s === "capture") {
      return <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[9px] font-bold px-2 py-0.5 rounded-full border shadow-none">Sukses</Badge>
    }
    if (s === "pending") {
      return <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[9px] font-bold px-2 py-0.5 rounded-full border shadow-none">Menunggu</Badge>
    }
    if (s === "failed" || s === "expire" || s === "deny" || s === "cancel") {
      return <Badge className="bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20 text-[9px] font-bold px-2 py-0.5 rounded-full border shadow-none">Gagal</Badge>
    }
    return <Badge variant="outline" className="text-[9px] font-bold px-2 py-0.5 rounded-full border-border/60 text-muted-foreground">{txStatus}</Badge>
  }

  if (status === "loading" || (canViewTransactions && loading)) {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center flex-col w-full bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-xs text-muted-foreground mt-3 font-semibold">Memuat Transaksi Pembayaran...</p>
      </div>
    )
  }

  if (!canViewTransactions) return null

  return (
    <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => router.push("/admin/billing")} className="rounded-xl h-9 w-9" aria-label="Kembali ke Billing">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">Riwayat Transaksi</h1>
              <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold rounded-full">
                Gateway Midtrans
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">Riwayat pembayaran, rekonsiliasi status, dan ekspor CSV.</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80" disabled={refreshing} onClick={() => fetchTransactions(page)}>
            <RefreshCw className={cn("h-3.5 w-3.5 mr-1.5", refreshing && "animate-spin")} /> Refresh
          </Button>
          <Button onClick={exportCSV} disabled={exporting || refreshing || loadError} className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs h-9 rounded-xl shadow-xs">
            <Download className="h-3.5 w-3.5 mr-1.5" /> Ekspor CSV
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="border border-border/80 shadow-xs bg-card rounded-2xl overflow-hidden">
        <CardContent className="p-3 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Cari berdasarkan Order ID, Transaction ID, atau workspace, atau email pembeli..."
              ref={searchInput}
              onKeyDown={(e) => e.key === "Enter" && fetchTransactions(1)}
              className="pl-9 h-9 rounded-xl text-xs bg-background border-border/80"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              aria-label="Dari tanggal"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9 w-[140px] rounded-xl text-xs bg-background border-border/80"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <Input
              type="date"
              aria-label="Sampai tanggal"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9 w-[140px] rounded-xl text-xs bg-background border-border/80"
            />
            {(fromDate || toDate) && (
              <Button variant="ghost" size="icon" onClick={resetDateFilters} className="h-9 w-9 rounded-xl" aria-label="Reset rentang tanggal">
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger aria-label="Jenis pembelian" className="w-full sm:w-[195px] h-9 rounded-xl text-xs bg-background border-border/80">
                <SelectValue placeholder="Semua Jenis" />
              </SelectTrigger>
              <SelectContent className="rounded-xl border-border bg-card">
                <SelectItem value="all" className="text-xs rounded-lg">Semua Jenis</SelectItem>
                {Object.entries(PURCHASE_CATEGORIES).filter(([key]) => key !== "other").map(([key, label]) => (
                  <SelectItem key={key} value={key} className="text-xs rounded-lg">{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-[175px] h-9 rounded-xl text-xs bg-background border-border/80">
                <Filter className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue placeholder="Semua Status" />
              </SelectTrigger>
              <SelectContent className="rounded-xl border-border bg-card">
                <SelectItem value="all" className="text-xs rounded-lg">Semua Status</SelectItem>
                <SelectItem value="success" className="text-xs rounded-lg">Sukses / Lunas</SelectItem>
                <SelectItem value="pending" className="text-xs rounded-lg">Menunggu</SelectItem>
                <SelectItem value="failed" className="text-xs rounded-lg">Gagal / Kadaluarsa</SelectItem>
                <SelectItem value="needs_review" className="text-xs rounded-lg">Perlu Ditinjau</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Transactions Table */}
      <Card className="border border-border/80 shadow-xs overflow-hidden bg-card rounded-2xl">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/30">
              <TableRow className="border-b border-border/60">
                <TableHead className="font-bold text-xs uppercase pl-5">Info Order</TableHead>
                <TableHead className="font-bold text-xs uppercase">Produk</TableHead>
                <TableHead className="font-bold text-xs uppercase">Workspace / Pembeli</TableHead>
                <TableHead className="font-bold text-xs uppercase">Metode Bayar</TableHead>
                <TableHead className="font-bold text-xs uppercase">Jumlah</TableHead>
                <TableHead className="font-bold text-xs uppercase">Status</TableHead>
                <TableHead className="text-right font-bold text-xs uppercase">Tanggal</TableHead>
                <TableHead className="text-right font-bold text-xs uppercase pr-5">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {refreshing ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-12 text-center text-muted-foreground">
                    <span role="status">Memuat transaksi…</span>
                  </TableCell>
                </TableRow>
              ) : loadError ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-12 text-center">
                    <div role="alert">
                      <AlertCircle aria-hidden="true" className="mx-auto mb-2 h-7 w-7 text-destructive" />
                      <p className="text-sm font-semibold">Riwayat transaksi gagal dimuat</p>
                      <p className="mt-1 text-xs text-muted-foreground">Coba muat ulang daftar transaksi.</p>
                    </div>
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => fetchTransactions(page)}>
                      Coba lagi
                    </Button>
                  </TableCell>
                </TableRow>
              ) : transactions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-20 text-muted-foreground">
                    <CreditCard className="h-10 w-10 mx-auto mb-2 opacity-20" />
                    <p className="font-bold text-xs text-foreground">Tidak ada transaksi ditemukan</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Sesuaikan filter atau kata kunci pencarian Anda.</p>
                  </TableCell>
                </TableRow>
              ) : (
                transactions.map((tx) => {
                  const syncable = canSyncTransaction(tx)
                  const isSyncing = syncingOrderId === tx.orderId
                  return (
                    <TableRow key={tx.id} className="hover:bg-muted/20 transition-colors border-b border-border/40 last:border-0">
                      <TableCell className="pl-5 py-3">
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-foreground font-mono">{tx.orderId}</span>
                          <span className="text-[10px] text-muted-foreground font-mono mt-0.5 truncate max-w-[180px]">TX: {tx.transactionId || "not-started"}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className="text-xs font-bold text-foreground">{tx.productLabel}</span>
                          <span className="text-[10px] text-muted-foreground">{PURCHASE_CATEGORIES[tx.category]}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {tx.subscription?.tenant ? (
                          <Link
                            href={`/admin/tenants?search=${encodeURIComponent(tx.subscription.tenant.slug)}`}
                            className="flex items-center gap-2 hover:opacity-80 transition-opacity w-fit"
                          >
                            <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center text-primary border border-primary/20">
                              <Building2 className="h-3.5 w-3.5" />
                            </div>
                            <div className="flex flex-col">
                              <span className="text-xs font-bold truncate max-w-[150px]">{tx.subscription.tenant.name}</span>
                              <span className="text-[10px] text-muted-foreground font-mono">/{tx.subscription.tenant.slug}</span>
                            </div>
                          </Link>
                        ) : (
                          <div className="flex items-center gap-2 opacity-50">
                            <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center text-muted-foreground border border-border/60">
                              <Building2 className="h-3.5 w-3.5" />
                            </div>
                            <span className="text-xs font-bold text-muted-foreground">{tx.subscription?.tenantNameSnapshot || (tx.category === "ai_credits" || tx.category === "account_plan" ? "Akun" : "Sistem")}</span>
                          </div>
                        )}
                        {(tx.subscription?.user?.email || tx.subscription?.userNameSnapshot) && (
                          <p className="text-[10px] text-muted-foreground mt-1">{tx.subscription?.user?.email || tx.subscription?.userNameSnapshot}</p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] font-bold uppercase rounded-full border-border/60 text-muted-foreground">
                          {tx.paymentType || "Midtrans"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs font-black text-foreground font-mono">{formatRupiah(tx.amount)}</span>
                      </TableCell>
                      <TableCell>
                        {getStatusBadge(tx.status)}
                        {tx.fulfillmentStatus === "needs_review" && (
                          <Badge variant="destructive" className="ml-1 text-[9px]">Perlu Ditinjau</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground font-mono">
                        <div>{new Date(tx.createdAt).toLocaleDateString("id-ID")}</div>
                        <div className="text-[10px] opacity-70">{new Date(tx.createdAt).toLocaleTimeString("id-ID")}</div>
                      </TableCell>
                      <TableCell className="text-right pr-5">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg hover:bg-muted" aria-label="Menu aksi transaksi">
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48 rounded-xl border-border bg-card">
                            <DropdownMenuItem className="cursor-pointer text-xs rounded-lg" onClick={() => setSelectedTx(tx)}>
                              <ExternalLink className="mr-2 h-3.5 w-3.5 text-primary" /> Lihat Detail
                            </DropdownMenuItem>
                            {syncable && (
                              <DropdownMenuItem
                                className="cursor-pointer text-xs rounded-lg"
                                disabled={Boolean(syncingOrderId)}
                                onClick={() => handleSync(tx.orderId)}
                              >
                                <RefreshCw className={cn("mr-2 h-3.5 w-3.5 text-amber-500", isSyncing && "animate-spin")} />
                                {tx.fulfillmentStatus === "needs_review" ? "Coba Ulang Pemenuhan" : "Sinkronkan Status"}
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        {!refreshing && !loadError && totalPages > 1 && (
          <div className="p-3 bg-muted/20 border-t border-border/60 flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              Halaman <span className="font-bold text-foreground">{page}</span> dari <span className="font-bold text-foreground">{totalPages}</span>
            </p>
            <div className="flex gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchTransactions(page - 1)}
                disabled={page <= 1 || refreshing}
                className="h-8 rounded-lg text-xs font-bold"
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Sebelumnya
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchTransactions(page + 1)}
                disabled={page >= totalPages || refreshing}
                className="h-8 rounded-lg text-xs font-bold"
              >
                Berikutnya <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Transaction Details Modal */}
      <Dialog open={!!selectedTx} onOpenChange={(open) => !open && setSelectedTx(null)}>
        <DialogContent className="rounded-2xl border-border/80 shadow-xl max-w-xl bg-card">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" /> Detail Transaksi
            </DialogTitle>
            <DialogDescription className="text-xs font-mono">
              Order ID: {selectedTx?.orderId}
            </DialogDescription>
          </DialogHeader>
          {selectedTx && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-3 p-4 bg-muted/20 border border-border/60 rounded-xl text-xs">
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Jumlah Tagihan</p>
                  <p className="text-base font-black text-foreground font-mono">{formatRupiah(selectedTx.amount)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Status Pembayaran</p>
                  <div className="mt-0.5">{getStatusBadge(selectedTx.status)}</div>
                </div>
                {selectedTx.fulfillmentStatus && (
                  <div>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Pemenuhan Pesanan</p>
                    <p className="font-bold">{
                      selectedTx.fulfillmentStatus === "needs_review" ? "Perlu ditinjau" :
                      selectedTx.fulfillmentStatus === "completed" ? "Selesai" : "Sedang diproses"
                    }</p>
                  </div>
                )}
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Metode Pembayaran</p>
                  <p className="font-bold text-foreground uppercase">{selectedTx.paymentType || "Midtrans"}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">ID Transaksi Gateway</p>
                  <p className="font-mono text-muted-foreground truncate">{selectedTx.transactionId || "-"}</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">Payload JSON Transaksi</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[10px] text-muted-foreground hover:text-foreground px-1.5"
                    onClick={() => {
                      copyToClipboard(JSON.stringify(selectedTx, null, 2))
                      setCopied(true)
                      setTimeout(() => setCopied(false), 1500)
                    }}
                  >
                    {copied ? <Check className="h-3 w-3 mr-1 text-emerald-500" /> : <Copy className="h-3 w-3 mr-1" />}
                    {copied ? "Tersalin" : "Salin JSON"}
                  </Button>
                </div>
                <pre className="bg-muted/40 p-3 rounded-xl border border-border/60 text-[10px] font-mono text-foreground overflow-auto max-h-48">
                  {JSON.stringify(selectedTx, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
