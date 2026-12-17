"use client"

import { PURCHASE_CATEGORIES } from "@/lib/billing/purchase-category"
import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Loader2, DollarSign, TrendingUp, Users, RefreshCw,
  CreditCard, ArrowRight, TrendingDown, AlertCircle,
  PieChart, Layers, Receipt, ArrowUpRight
} from "lucide-react"
import Link from "next/link"
import { formatRupiah } from "@/lib/utils"
import { toast } from "sonner"
import { useConfirm } from "@/components/ui/confirm-dialog"

interface BillingPreviewResponse {
  totalActiveSubscriptions: number
  totalPendingInvoices: number
  totalRevenue: number
  totalRevenueFormatted: string
}

export default function AdminBillingOverviewPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [data, setData] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const { confirm, dialog: confirmDialog } = useConfirm()
  const abortRef = useRef<AbortController | null>(null)

  const isAuthorized = session?.user?.role === "super_admin" || session?.user?.role === "finance"

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login")
    } else if (status === "authenticated" && !isAuthorized) {
      router.push("/dashboard")
    }
  }, [status, isAuthorized, router])

  const fetchReports = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    try {
      setLoading(true)
      setError(null)
      const res = await fetch("/api/admin/billing/reports", { signal: controller.signal })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        throw new Error(json?.error || `Gagal memuat laporan keuangan (HTTP ${res.status})`)
      }
      setData(json)
    } catch (err) {
      if ((err as Error).name === "AbortError") return
      const message = err instanceof Error ? err.message : "Gagal memuat laporan keuangan"
      setError(message)
      toast.error(message)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isAuthorized) {
      fetchReports()
    }
    return () => {
      abortRef.current?.abort()
    }
  }, [isAuthorized, fetchReports])

  const handleGenerateInvoices = async () => {
    setGenerating(true)
    try {
      const previewRes = await fetch("/api/admin/billing/generate-invoices")
      const rawPreview = await previewRes.json().catch(() => null)
      if (!previewRes.ok || !rawPreview || typeof rawPreview.totalPendingInvoices !== "number") {
        toast.error(rawPreview?.error || "Gagal memeriksa antrean faktur tertunda")
        return
      }
      const previewJson = rawPreview as BillingPreviewResponse

      const pendingCount = previewJson.totalPendingInvoices ?? 0
      const description =
        pendingCount > 0
          ? `Ditemukan ${pendingCount} langganan jatuh tempo dari ${previewJson.totalActiveSubscriptions} langganan aktif dengan estimasi total ${previewJson.totalRevenueFormatted}. Lanjutkan pembuatan faktur?`
          : `Saat ini tidak ada langganan jatuh tempo (0 dari ${previewJson.totalActiveSubscriptions} langganan aktif). Tetap jalankan pengecekan siklus tagihan?`

      const approved = await confirm({
        title: "Konfirmasi Siklus Tagihan Bulanan",
        description,
        confirmLabel: pendingCount > 0 ? `Buat ${pendingCount} Faktur` : "Tetap Jalankan",
      })
      if (!approved) return

      const res = await fetch("/api/admin/billing/generate-invoices", {
        method: "POST",
      })
      const body = await res.json().catch(() => null)
      if (res.ok) {
        const processed = body?.results?.processed ?? body?.processed ?? 0
        const skipped = body?.results?.skipped ?? body?.skipped ?? 0
        const failed = body?.results?.failed ?? body?.failed ?? 0
        toast.success(
          `Siklus tagihan selesai: ${processed} faktur dibuat, ${skipped} dilewati${failed > 0 ? `, ${failed} gagal` : ""}.`
        )
        fetchReports()
      } else {
        toast.error(body?.error || "Gagal memproses faktur tagihan")
      }
    } catch (err) {
      console.error("Failed to generate invoices:", err)
      toast.error("Gagal memproses faktur tagihan")
    } finally {
      setGenerating(false)
    }
  }

  if (status === "loading" || (isAuthorized && loading && !data && !error)) {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center flex-col w-full bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-xs text-muted-foreground mt-3 font-semibold">Memuat Ringkasan Keuangan Platform...</p>
      </div>
    )
  }

  if (!isAuthorized) {
    return null
  }

  const s = data?.summary || {}
  const growth = s.revenueGrowthPercent ?? 0

  return (
    <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
      {confirmDialog}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/70 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">Ringkasan Eksekutif Keuangan</h1>
            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold rounded-full">
              P&L & Margin Live
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Pendapatan, margin kotor, dan arus kas langganan.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            onClick={fetchReports}
            disabled={loading}
            size="sm"
            className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80"
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Data
          </Button>
          <Button
            variant="outline"
            onClick={handleGenerateInvoices}
            disabled={generating}
            size="sm"
            className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80"
          >
            {generating ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <CreditCard className="mr-1.5 h-3.5 w-3.5" />}
            Siklus Tagihan
          </Button>
          <Button className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs h-9 rounded-xl shadow-xs" asChild>
            <Link href="/admin/billing/laba-rugi">
              Laporan Laba Rugi <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-destructive font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button variant="outline" size="sm" onClick={fetchReports} className="h-7 text-xs font-bold rounded-lg">
            Coba Lagi
          </Button>
        </div>
      )}

      {/* Top Level Metric Cards (4 Pillars) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* 1. Monthly Revenue */}
        <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
            <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Pendapatan Bulan Ini</CardTitle>
            <div className="w-8 h-8 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="p-5 pt-0">
            <div className="text-2xl font-black text-foreground tracking-tight">{formatRupiah(s.thisMonthRevenue || 0)}</div>
            <div className="flex items-center mt-1">
              {growth >= 0 ? (
                <TrendingUp className="h-3.5 w-3.5 text-emerald-500 mr-1" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5 text-rose-500 mr-1" />
              )}
              <span className={`text-xs font-bold ${growth >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                {Math.abs(growth)}%
              </span>
              <span className="text-[10px] text-muted-foreground ml-1">vs bulan lalu ({formatRupiah(s.lastMonthRevenue || 0)})</span>
            </div>
          </CardContent>
        </Card>

        {/* 2. MRR (Monthly Recurring Revenue) */}
        <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
            <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">MRR Berjalan</CardTitle>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <DollarSign className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="p-5 pt-0">
            <div className="text-2xl font-black text-foreground tracking-tight">{formatRupiah(s.mrr || 0)}</div>
            <p className="text-[10px] text-muted-foreground mt-1 font-medium">ARR Proyeksi: {formatRupiah(s.arr || 0)} / thn</p>
          </CardContent>
        </Card>

        {/* 3. Estimasi Laba Kotor & Margin */}
        <Card className="rounded-2xl border border-emerald-500/30 bg-gradient-to-b from-card to-emerald-500/[0.03] shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
            <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Laba Kotor Bulanan (Gross)</CardTitle>
            <div className="min-w-8 h-8 px-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xs whitespace-nowrap shrink-0">
              {s.grossMarginPercent ?? 0}%
            </div>
          </CardHeader>
          <CardContent className="p-5 pt-0">
            <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight">{formatRupiah(s.monthlyGrossProfit || 0)}</div>
            <p className="text-[10px] text-muted-foreground mt-1 font-medium">
              Margin Laba: <span className="font-bold text-emerald-600 dark:text-emerald-400">{s.grossMarginPercent ?? 0}%</span> (COGS: {formatRupiah(s.estimatedMonthlyCogs || 0)})
            </p>
          </CardContent>
        </Card>

        {/* 4. Active Subscriptions */}
        <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
            <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Langganan Aktif</CardTitle>
            <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Users className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="p-5 pt-0">
            <div className="text-2xl font-black text-foreground tracking-tight">{s.activeSubCount || 0} Langganan</div>
            <p className="text-[10px] text-muted-foreground mt-1 font-medium">Total Akumulasi: {formatRupiah(s.totalLifetimeRevenue || 0)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Money received per kind of purchase */}
      <Card className="rounded-2xl border border-border/80 shadow-xs bg-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-foreground">Penjualan per Jenis (transaksi sukses, sepanjang waktu)</h3>
          <Button variant="ghost" size="sm" asChild className="h-7 text-xs font-bold text-primary p-0">
            <Link href="/admin/billing/transactions">Lihat Transaksi</Link>
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(PURCHASE_CATEGORIES).map(([key, label]) => {
            const total = data?.revenueByCategory?.[key]
            if (key === "other" && !total) return null
            return (
              <div key={key} className="rounded-xl border border-border/70 bg-muted/20 p-3">
                <p className="text-[11px] font-bold text-muted-foreground">{label}</p>
                <p className="text-sm font-black text-foreground">{formatRupiah(total?.amount || 0)}</p>
                <p className="text-[10px] text-muted-foreground">{total?.count || 0} transaksi</p>
              </div>
            )
          })}
        </div>
      </Card>

      {/* Category Breakdown & Navigation Cards */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Category Contribution */}
        <Card className="rounded-2xl border border-border/80 shadow-xs bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border/60 pb-3">
            <div className="flex items-center gap-2">
              <PieChart className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-bold text-foreground">Kontribusi Lini Produk</h3>
            </div>
            <Button variant="ghost" size="sm" asChild className="h-7 text-xs font-bold text-primary p-0">
              <Link href="/admin/billing/margin-keuntungan">Lihat Semua</Link>
            </Button>
          </div>

          <div className="space-y-3">
            {/* Cloud Shared */}
            <div className="p-3 rounded-xl border border-border/70 bg-muted/20 space-y-1.5">
              <div className="flex justify-between items-center text-xs font-bold">
                <span className="flex items-center gap-1.5 text-foreground">
                  <Layers className="h-3.5 w-3.5 text-blue-500" /> Cloud Shared SaaS
                </span>
                <span className="text-foreground">{formatRupiah(data?.categoryStats?.cloud?.mrr || 0)}/bln</span>
              </div>
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>{data?.categoryStats?.cloud?.count || 0} Tenant Workspace</span>
                <span className="text-emerald-600 font-bold">Laba: {formatRupiah(data?.categoryStats?.cloud?.profit || 0)}</span>
              </div>
            </div>

            {(data?.categoryStats?.account?.count || 0) > 0 && (
              <div className="p-3 rounded-xl border border-border/70 bg-muted/20 space-y-1.5">
                <div className="flex justify-between items-center text-xs font-bold">
                  <span className="flex items-center gap-1.5 text-foreground">
                    <Users className="h-3.5 w-3.5 text-violet-500" /> Account Plans
                  </span>
                  <span className="text-foreground">{formatRupiah(data?.categoryStats?.account?.mrr || 0)}/bln</span>
                </div>
                <div className="flex justify-between text-[10px] text-muted-foreground">
                  <span>{data?.categoryStats?.account?.count || 0} Akun</span>
                  <span className="text-emerald-600 font-bold">Laba: {formatRupiah(data?.categoryStats?.account?.profit || 0)}</span>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Quick Report Access Cards */}
        <div className="lg:col-span-2 grid gap-4 sm:grid-cols-2">
          <Link href="/admin/billing/laba-rugi" className="group">
            <Card className="rounded-2xl border border-border/80 shadow-xs bg-card p-5 h-full flex flex-col justify-between hover:border-primary/60 transition-all">
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                  <TrendingUp className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5">
                  Laporan Laba & Rugi (P&L) <ArrowUpRight className="h-4 w-4 opacity-50 group-hover:opacity-100" />
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Rincian pendapatan, estimasi biaya server, dan laba bersih.
                </p>
              </div>
              <span className="text-[11px] font-bold text-primary mt-4 inline-block">Buka Laporan P&L &rarr;</span>
            </Card>
          </Link>

          <Link href="/admin/billing/margin-keuntungan" className="group">
            <Card className="rounded-2xl border border-border/80 shadow-xs bg-card p-5 h-full flex flex-col justify-between hover:border-primary/60 transition-all">
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                  <PieChart className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5">
                  Katalog Margin Paket <ArrowUpRight className="h-4 w-4 opacity-50 group-hover:opacity-100" />
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Margin tiap paket workspace & akun berdasarkan kurs EUR/IDR.
                </p>
              </div>
              <span className="text-[11px] font-bold text-primary mt-4 inline-block">Buka Katalog Margin &rarr;</span>
            </Card>
          </Link>

          <Link href="/admin/billing/tenant-economics" className="group">
            <Card className="rounded-2xl border border-border/80 shadow-xs bg-card p-5 h-full flex flex-col justify-between hover:border-primary/60 transition-all">
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-600 flex items-center justify-center">
                  <Layers className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5">
                  Unit Economics per Tenant <ArrowUpRight className="h-4 w-4 opacity-50 group-hover:opacity-100" />
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Margin profit dan efisiensi estimasi biaya server per workspace.
                </p>
              </div>
              <span className="text-[11px] font-bold text-primary mt-4 inline-block">Buka Laporan Tenant &rarr;</span>
            </Card>
          </Link>

          <Link href="/admin/billing/transactions" className="group">
            <Card className="rounded-2xl border border-border/80 shadow-xs bg-card p-5 h-full flex flex-col justify-between hover:border-primary/60 transition-all">
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                  <Receipt className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5">
                  Log Transaksi Midtrans <ArrowUpRight className="h-4 w-4 opacity-50 group-hover:opacity-100" />
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Transaksi Midtrans, rekonsiliasi status, dan ekspor CSV.
                </p>
              </div>
              <span className="text-[11px] font-bold text-primary mt-4 inline-block">Buka Transaksi &rarr;</span>
            </Card>
          </Link>
        </div>
      </div>
    </div>
  )
}
