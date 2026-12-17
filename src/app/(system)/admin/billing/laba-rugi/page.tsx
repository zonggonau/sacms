"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from "@/components/ui/table"
import {
  Loader2, TrendingUp, TrendingDown,
  RefreshCw, ShieldCheck, AlertCircle, FileSpreadsheet
} from "lucide-react"
import { formatRupiah } from "@/lib/utils"
import { downloadSafeCsv } from "@/lib/csv-client"
import { toast } from "sonner"

export default function LabaRugiPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [data, setData] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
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
        throw new Error(json?.error || `Gagal memuat laporan laba rugi (HTTP ${res.status})`)
      }
      setData(json)
    } catch (err) {
      if ((err as Error).name === "AbortError") return
      const message = err instanceof Error ? err.message : "Gagal memuat laporan laba rugi"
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

  const exportFinancialStatement = () => {
    if (!data) return
    const s = data.summary || {}
    const cloudMrr = data.categoryStats?.cloud?.mrr || 0
    const accountMrr = data.categoryStats?.account?.mrr || 0

    const headers = ["KOMPONEN LAPORAN LABA RUGI", "BULANAN (IDR)", "TAHUNAN PROYEKSI (IDR)"]
    const rows = [
      ["1. PENDAPATAN KOTOR (GROSS REVENUE)", s.mrr ?? 0, s.arr ?? 0],
      ["   - Shared Cloud SaaS (Workspace Plans)", cloudMrr, cloudMrr * 12],
      ["   - Account Plans (Personal / Multi-Workspace)", accountMrr, accountMrr * 12],
      ["", "", ""],
      ["2. ESTIMASI BEBAN POKOK INFRASTRUKTUR (COGS 15%)", s.estimatedMonthlyCogs ?? 0, s.estimatedYearlyCogs ?? 0],
      ["   - Estimasi biaya infrastruktur server & storage", s.estimatedMonthlyCogs ?? 0, s.estimatedYearlyCogs ?? 0],
      ["", "", ""],
      ["3. LABA KOTOR (GROSS PROFIT)", s.monthlyGrossProfit ?? 0, s.yearlyGrossProfit ?? 0],
      ["   - Gross Profit Margin (%)", `${s.grossMarginPercent ?? 0}%`, `${s.grossMarginPercent ?? 0}%`],
      ["", "", ""],
      ["4. ESTIMASI BIAYA GATEWAY (MIDTRANS ~1.5%)", s.estimatedMonthlyGatewayFees ?? 0, s.estimatedYearlyGatewayFees ?? 0],
      ["", "", ""],
      ["5. LABA BERSIH OPERASIONAL (NET PROFIT)", s.monthlyNetProfit ?? 0, s.yearlyNetProfit ?? 0],
      ["   - Net Profit Margin (%)", `${s.netMarginPercent ?? 0}%`, `${s.netMarginPercent ?? 0}%`],
    ]

    downloadSafeCsv(
      `laporan_laba_rugi_sacms_${new Date().toISOString().split("T")[0]}.csv`,
      headers,
      rows,
    )
    toast.success("File CSV Laporan Laba Rugi berhasil diunduh")
  }

  if (status === "loading" || (isAuthorized && loading && !data && !error)) {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center flex-col w-full bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-xs text-muted-foreground mt-3 font-semibold">Menghitung Laporan Laba Rugi...</p>
      </div>
    )
  }

  if (!isAuthorized) {
    return null
  }

  const s = data?.summary || {}
  const cloudMrr = data?.categoryStats?.cloud?.mrr || 0
  const accountMrr = data?.categoryStats?.account?.mrr || 0

  return (
    <div className="p-4 md:p-6 lg:p-8 w-full max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/70 pb-5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-black tracking-tight text-foreground">Laporan Laba & Rugi (Income Statement)</h1>
            <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 text-[10px] font-bold">
              Estimasi Operasional (COGS 15% & Gateway 1.5%)
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Pendapatan MRR berjalan, estimasi beban pokok infrastruktur, dan proyeksi laba bersih.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" onClick={fetchReports} disabled={loading} className="rounded-xl h-9 text-xs font-bold shadow-xs">
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button onClick={exportFinancialStatement} disabled={!data} size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-9 rounded-xl shadow-xs">
            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Unduh Laporan (CSV)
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

      {/* P&L Statement Card */}
      <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
        <CardHeader className="p-5 pb-4 border-b border-border/60 bg-muted/20">
          <CardTitle className="text-sm font-bold text-foreground">Laporan Laba Rugi Komprehensif Platform SaCMS</CardTitle>
          <CardDescription className="text-[11px] text-muted-foreground">
            Kurs Acuan Perhitungan: € 1 = Rp {s.eurExchangeRate?.toLocaleString("id-ID") || "-"} · Nilai COGS dan biaya gateway merupakan estimasi manajerial.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="text-xs font-bold text-foreground py-3">Uraian / Akun Finansial</TableHead>
                <TableHead className="text-xs font-bold text-right text-foreground py-3">Bulan Berjalan</TableHead>
                <TableHead className="text-xs font-bold text-right text-foreground py-3">Proyeksi Tahunan</TableHead>
                <TableHead className="text-xs font-bold text-right text-foreground py-3">Rasio Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border/60 text-xs">
              {/* Gross Revenue */}
              <TableRow className="bg-muted/10 font-bold">
                <TableCell className="py-3 text-foreground flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-emerald-500" />
                  1. PENDAPATAN KOTOR (GROSS REVENUE / MRR)
                </TableCell>
                <TableCell className="text-right font-mono text-foreground font-black">{formatRupiah(s.mrr || 0)}</TableCell>
                <TableCell className="text-right font-mono text-foreground font-black">{formatRupiah(s.arr || 0)}</TableCell>
                <TableCell className="text-right font-bold text-emerald-600">{s.mrr > 0 ? "100.0%" : "0.0%"}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="pl-8 text-muted-foreground">- Shared Cloud SaaS (Workspace Plans)</TableCell>
                <TableCell className="text-right font-mono text-muted-foreground">{formatRupiah(cloudMrr)}</TableCell>
                <TableCell className="text-right font-mono text-muted-foreground">{formatRupiah(cloudMrr * 12)}</TableCell>
                <TableCell className="text-right text-muted-foreground">
                  {s.mrr > 0 ? `${((cloudMrr / s.mrr) * 100).toFixed(1)}%` : "-"}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="pl-8 text-muted-foreground">- Account Plans (Personal / Multi-Workspace)</TableCell>
                <TableCell className="text-right font-mono text-muted-foreground">{formatRupiah(accountMrr)}</TableCell>
                <TableCell className="text-right font-mono text-muted-foreground">{formatRupiah(accountMrr * 12)}</TableCell>
                <TableCell className="text-right text-muted-foreground">
                  {s.mrr > 0 ? `${((accountMrr / s.mrr) * 100).toFixed(1)}%` : "-"}
                </TableCell>
              </TableRow>

              {/* COGS */}
              <TableRow className="bg-rose-500/[0.03] font-bold text-rose-600 dark:text-rose-400">
                <TableCell className="py-3 flex items-center gap-2">
                  <TrendingDown className="h-4 w-4 text-rose-500" />
                  2. ESTIMASI BEBAN POKOK INFRASTRUKTUR (COGS ~15%)
                </TableCell>
                <TableCell className="text-right font-mono font-black">({formatRupiah(s.estimatedMonthlyCogs || 0)})</TableCell>
                <TableCell className="text-right font-mono font-black">({formatRupiah(s.estimatedYearlyCogs || 0)})</TableCell>
                <TableCell className="text-right font-bold text-rose-600">
                  {s.mrr > 0 ? ((s.estimatedMonthlyCogs / s.mrr) * 100).toFixed(1) : "0.0"}%
                </TableCell>
              </TableRow>

              {/* Gross Profit */}
              <TableRow className="bg-emerald-500/[0.06] font-black text-emerald-700 dark:text-emerald-300 text-sm">
                <TableCell className="py-3.5">
                  3. LABA KOTOR (GROSS PROFIT)
                </TableCell>
                <TableCell className="text-right font-mono">{formatRupiah(s.monthlyGrossProfit || 0)}</TableCell>
                <TableCell className="text-right font-mono">{formatRupiah(s.yearlyGrossProfit || 0)}</TableCell>
                <TableCell className="text-right font-black text-emerald-600 dark:text-emerald-400">
                  {s.grossMarginPercent ?? 0}%
                </TableCell>
              </TableRow>

              {/* Operating Expenses */}
              <TableRow className="bg-muted/10 font-bold">
                <TableCell className="py-3 text-muted-foreground">
                  4. ESTIMASI BIAYA GATEWAY (MIDTRANS FEE ~1.5%)
                </TableCell>
                <TableCell className="text-right font-mono text-rose-500">
                  ({formatRupiah(s.estimatedMonthlyGatewayFees || 0)})
                </TableCell>
                <TableCell className="text-right font-mono text-rose-500">
                  ({formatRupiah(s.estimatedYearlyGatewayFees || 0)})
                </TableCell>
                <TableCell className="text-right text-muted-foreground">
                  {s.mrr > 0 ? `${((s.estimatedMonthlyGatewayFees / s.mrr) * 100).toFixed(1)}%` : "0.0%"}
                </TableCell>
              </TableRow>

              {/* Net Profit */}
              <TableRow className="bg-emerald-500/[0.12] font-black text-emerald-800 dark:text-emerald-200 text-base">
                <TableCell className="py-4">
                  5. LABA BERSIH OPERASIONAL (NET PROFIT)
                </TableCell>
                <TableCell className="text-right font-mono text-emerald-600 dark:text-emerald-400">{formatRupiah(s.monthlyNetProfit || 0)}</TableCell>
                <TableCell className="text-right font-mono text-emerald-600 dark:text-emerald-400">{formatRupiah(s.yearlyNetProfit || 0)}</TableCell>
                <TableCell className="text-right font-black text-emerald-600 dark:text-emerald-400">
                  {s.netMarginPercent ?? 0}%
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Financial Health Insights */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="rounded-2xl border border-border/80 shadow-xs bg-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-emerald-600">
            <ShieldCheck className="h-5 w-5" />
            <h3 className="text-sm font-bold text-foreground">Analisis Efisiensi Biaya Pokok</h3>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Estimasi margin laba kotor saat ini <strong className="text-foreground">{s.grossMarginPercent ?? 0}%</strong> dengan estimasi margin bersih <strong className="text-foreground">{s.netMarginPercent ?? 0}%</strong>.
          </p>
        </Card>

        <Card className="rounded-2xl border border-border/80 shadow-xs bg-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-primary">
            <AlertCircle className="h-5 w-5" />
            <h3 className="text-sm font-bold text-foreground">Rekomendasi Manajemen Kas</h3>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Alokasikan <strong className="text-foreground">10-15% dari Net Profit</strong> untuk cadangan kurs EUR/USD dan rekonsiliasi berkala dengan tagihan aktual provider cloud.
          </p>
        </Card>
      </div>
    </div>
  )
}
