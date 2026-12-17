"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from "@/components/ui/table"
import {
  Loader2, Search, RefreshCw, AlertCircle,
  Layers, FileSpreadsheet, Users
} from "lucide-react"
import { formatRupiah } from "@/lib/utils"
import { downloadSafeCsv } from "@/lib/csv-client"
import { toast } from "sonner"

export default function MarginKeuntunganPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [data, setData] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [categoryFilter, setCategoryFilter] = useState<"all" | "cloud" | "account">("all")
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
        throw new Error(json?.error || `Gagal memuat katalog margin (HTTP ${res.status})`)
      }
      setData(json)
    } catch (err) {
      if ((err as Error).name === "AbortError") return
      const message = err instanceof Error ? err.message : "Gagal memuat katalog margin"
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

  const catalog = data?.unitEconomicsCatalog || []
  const cloudCount = catalog.filter((i: any) => i.category === "cloud").length
  const accountCount = catalog.filter((i: any) => i.category === "account").length

  const filteredCatalog = catalog.filter((item: any) => {
    const q = search.trim().toLowerCase()
    const matchesSearch =
      !q ||
      String(item.name || "").toLowerCase().includes(q) ||
      String(item.slug || "").toLowerCase().includes(q)
    const matchesCategory = categoryFilter === "all" || item.category === categoryFilter
    return matchesSearch && matchesCategory
  })

  const exportMarginCSV = () => {
    if (filteredCatalog.length === 0) return
    const headers = [
      "Nama Paket",
      "Slug",
      "Kategori",
      "Harga Bulanan (IDR)",
      "Harga Tahunan (IDR)",
      "Estimasi Modal EUR",
      "Estimasi Modal IDR",
      "Laba Kotor IDR",
      "Gross Margin %",
      "Net Margin %",
    ]
    const rows = filteredCatalog.map((i: any) => [
      i.name,
      i.slug,
      i.category,
      i.monthlyPrice,
      i.yearlyPrice,
      i.estimatedMonthlyCogsEur,
      i.estimatedMonthlyCogsIdr,
      i.monthlyGrossProfitIdr,
      `${i.grossProfitMarginPercent}%`,
      `${i.netProfitMarginPercent}%`,
    ])

    downloadSafeCsv(
      `katalog_margin_keuntungan_sacms_${new Date().toISOString().split("T")[0]}.csv`,
      headers,
      rows,
    )
    toast.success("File CSV katalog margin unit economics berhasil diunduh")
  }

  if (status === "loading" || (isAuthorized && loading && !data && !error)) {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center flex-col w-full bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-xs text-muted-foreground mt-3 font-semibold">Memuat Unit Economics Seluruh Paket...</p>
      </div>
    )
  }

  if (!isAuthorized) {
    return null
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/70 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-black tracking-tight text-foreground">Margin Keuntungan per Paket Layanan</h1>
            <Badge className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20 text-[10px] font-bold">
              Unit Economics Catalog
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Estimasi biaya pokok, kurs konversi, dan margin laba per tier paket.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" onClick={fetchReports} disabled={loading} className="rounded-xl h-9 text-xs font-bold shadow-xs">
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button onClick={exportMarginCSV} disabled={filteredCatalog.length === 0} size="sm" className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs h-9 rounded-xl shadow-xs">
            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Unduh CSV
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

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant={categoryFilter === "all" ? "default" : "outline"}
            size="sm"
            onClick={() => setCategoryFilter("all")}
            className="rounded-xl text-xs font-bold h-8"
          >
            Semua ({catalog.length})
          </Button>
          <Button
            variant={categoryFilter === "cloud" ? "default" : "outline"}
            size="sm"
            onClick={() => setCategoryFilter("cloud")}
            className="rounded-xl text-xs font-bold h-8"
          >
            <Layers className="h-3.5 w-3.5 mr-1 text-blue-400" /> Cloud SaaS ({cloudCount})
          </Button>
          <Button
            variant={categoryFilter === "account" ? "default" : "outline"}
            size="sm"
            onClick={() => setCategoryFilter("account")}
            className="rounded-xl text-xs font-bold h-8"
          >
            <Users className="h-3.5 w-3.5 mr-1 text-violet-400" /> Account Plans ({accountCount})
          </Button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Cari nama paket..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs rounded-xl border-border/80"
          />
        </div>
      </div>

      {/* Pricing & Margin Table */}
      <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
        <CardHeader className="p-5 pb-4 border-b border-border/60 bg-muted/20">
          <CardTitle className="text-sm font-bold text-foreground">Daftar Lengkap Harga Jual & Struktur Biaya Modal</CardTitle>
          <CardDescription className="text-[11px] text-muted-foreground">
            Harga bulanan & tahunan diambil langsung dari konfigurasi harga live di CMS — rasio diskon tahunan bisa berbeda-beda per paket.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="text-xs font-bold text-foreground py-3">Nama Paket & Tier</TableHead>
                <TableHead className="text-xs font-bold text-foreground py-3">Kategori</TableHead>
                <TableHead className="text-xs font-bold text-right text-foreground py-3">Harga Jual / Bln</TableHead>
                <TableHead className="text-xs font-bold text-right text-foreground py-3">Harga Tahunan</TableHead>
                <TableHead className="text-xs font-bold text-right text-foreground py-3">Modal Server (COGS)</TableHead>
                <TableHead className="text-xs font-bold text-right text-foreground py-3">Laba Kotor / Bln</TableHead>
                <TableHead className="text-xs font-bold text-right text-foreground py-3">Gross Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border/60 text-xs">
              {filteredCatalog.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-12 text-center text-muted-foreground text-xs">
                    Tidak ada paket yang cocok dengan filter saat ini.
                  </TableCell>
                </TableRow>
              ) : (
                filteredCatalog.map((item: any) => {
                  const isAccount = item.category === "account"
                  const isProfitPositive = (item.monthlyGrossProfitIdr ?? 0) > 0
                  const isProfitNegative = (item.monthlyGrossProfitIdr ?? 0) < 0
                  return (
                    <TableRow key={`${item.category}-${item.slug}`} className="hover:bg-muted/20 transition-colors">
                      <TableCell className="py-3.5">
                        <div className="font-bold text-foreground">{item.name}</div>
                        <div className="text-[10px] text-muted-foreground font-mono">{item.slug}</div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-bold rounded-full uppercase ${
                            isAccount
                              ? "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/30"
                              : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                          }`}
                        >
                          {isAccount ? "Account" : "Cloud SaaS"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold text-foreground">
                        {formatRupiah(item.monthlyPrice)}
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold text-foreground">
                        {formatRupiah(item.yearlyPrice)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-rose-500">
                        <div>{formatRupiah(item.estimatedMonthlyCogsIdr)}</div>
                        {item.estimatedMonthlyCogsEur > 0 && (
                          <div className="text-[10px] text-muted-foreground">€ {item.estimatedMonthlyCogsEur.toFixed(2)}/bln</div>
                        )}
                      </TableCell>
                      <TableCell
                        className={`text-right font-mono font-bold ${
                          isProfitPositive
                            ? "text-emerald-600 dark:text-emerald-400"
                            : isProfitNegative
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-muted-foreground"
                        }`}
                      >
                        {formatRupiah(item.monthlyGrossProfitIdr)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant="outline"
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            isProfitPositive
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                              : isProfitNegative
                                ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                                : "bg-muted text-muted-foreground border-border"
                          }`}
                        >
                          {item.grossProfitMarginPercent}%
                        </Badge>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
