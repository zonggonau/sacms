"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from "@/components/ui/table"
import {
  Loader2, Layers, Search, RefreshCw, AlertCircle,
  Building2, FileSpreadsheet, User
} from "lucide-react"
import { formatRupiah } from "@/lib/utils"
import { downloadSafeCsv } from "@/lib/csv-client"
import { toast } from "sonner"

export default function TenantEconomicsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [data, setData] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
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
        throw new Error(json?.error || `Gagal memuat unit economics tenant (HTTP ${res.status})`)
      }
      setData(json)
    } catch (err) {
      if ((err as Error).name === "AbortError") return
      const message = err instanceof Error ? err.message : "Gagal memuat unit economics tenant"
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

  const tenants = data?.tenantBreakdown || []

  const filteredTenants = tenants.filter((t: any) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      String(t.tenantName || "").toLowerCase().includes(q) ||
      String(t.tenantSlug || "").toLowerCase().includes(q) ||
      String(t.userEmail || "").toLowerCase().includes(q) ||
      String(t.planName || "").toLowerCase().includes(q)
    )
  })

  const exportTenantCSV = () => {
    if (filteredTenants.length === 0) return
    const headers = [
      "Tenant Name",
      "Tenant Slug",
      "Owner Email",
      "Plan Name",
      "Monthly Revenue (IDR)",
      "Monthly COGS (IDR)",
      "Monthly Net Profit (IDR)",
      "Net Margin %",
      "Status",
    ]
    const rows = filteredTenants.map((t: any) => [
      t.tenantName,
      t.tenantSlug,
      t.userEmail,
      t.planName,
      t.monthlyRevenue,
      t.monthlyCogs,
      t.monthlyNetProfit,
      `${t.netMarginPercent}%`,
      t.status,
    ])

    downloadSafeCsv(
      `tenant_unit_economics_sacms_${new Date().toISOString().split("T")[0]}.csv`,
      headers,
      rows,
    )
    toast.success("File CSV Unit Economics per Tenant berhasil diunduh")
  }

  if (status === "loading" || (isAuthorized && loading && !data && !error)) {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center flex-col w-full bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-xs text-muted-foreground mt-3 font-semibold">Memuat Unit Economics Tenant Aktif...</p>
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
            <h1 className="text-2xl font-black tracking-tight text-foreground">Unit Economics per Tenant Workspace</h1>
            <Badge className="bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20 text-[10px] font-bold">
              Account-Level Profitability
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Estimasi laba bersih dan efisiensi biaya infrastruktur per langganan aktif.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" onClick={fetchReports} disabled={loading} className="rounded-xl h-9 text-xs font-bold shadow-xs">
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button onClick={exportTenantCSV} disabled={filteredTenants.length === 0} size="sm" className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs h-9 rounded-xl shadow-xs">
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

      {/* Search Bar */}
      <div className="flex items-center justify-between gap-4">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Cari nama tenant, slug, atau email owner..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs rounded-xl border-border/80"
          />
        </div>
        <div className="text-xs text-muted-foreground font-semibold">
          Total: <span className="text-foreground font-bold">{filteredTenants.length}</span> Langganan Aktif
        </div>
      </div>

      {/* Tenant Profit Table */}
      <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
        <CardHeader className="p-5 pb-4 border-b border-border/60 bg-muted/20">
          <CardTitle className="text-sm font-bold text-foreground">Rincian Finansial Tiap Workspace</CardTitle>
          <CardDescription className="text-[11px] text-muted-foreground">
            Estimasi alokasi biaya server (COGS 15%) & biaya gateway (1.5%) terhadap pendapatan bulanan.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {filteredTenants.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">
              <Layers className="h-10 w-10 mx-auto mb-2 opacity-20" />
              <p className="text-xs font-bold text-foreground">Tidak ada data workspace langganan aktif yang cocok</p>
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="text-xs font-bold text-foreground py-3">Tenant & Pemilik</TableHead>
                  <TableHead className="text-xs font-bold text-foreground py-3">Paket Langganan</TableHead>
                  <TableHead className="text-xs font-bold text-right text-foreground py-3">Pendapatan / Bln</TableHead>
                  <TableHead className="text-xs font-bold text-right text-foreground py-3">Beban Server (COGS)</TableHead>
                  <TableHead className="text-xs font-bold text-right text-foreground py-3">Laba Bersih / Bln</TableHead>
                  <TableHead className="text-xs font-bold text-right text-foreground py-3">Margin</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border/60 text-xs">
                {filteredTenants.map((t: any) => {
                  const netProfit = Number(t.monthlyNetProfit ?? 0)
                  const isPositive = netProfit > 0
                  const isNegative = netProfit < 0
                  const hasSlug = Boolean(t.tenantSlug && t.tenantSlug !== "-")

                  return (
                    <TableRow key={t.id} className="hover:bg-muted/20 transition-colors">
                      <TableCell className="py-3.5">
                        <div className="font-bold text-foreground flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 text-primary shrink-0" />
                          {hasSlug ? (
                            <Link
                              href={`/admin/tenants?search=${encodeURIComponent(t.tenantSlug)}`}
                              className="hover:text-primary hover:underline transition-colors"
                            >
                              {t.tenantName}
                            </Link>
                          ) : (
                            <span>{t.tenantName}</span>
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono flex items-center gap-1 mt-0.5">
                          <User className="h-3 w-3" /> {t.userEmail} ({t.tenantSlug})
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] font-bold rounded-full border-border/80">
                          {t.planName}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold text-foreground">
                        {formatRupiah(t.monthlyRevenue)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-rose-500">
                        {formatRupiah(t.monthlyCogs)}
                      </TableCell>
                      <TableCell
                        className={`text-right font-mono font-bold ${
                          isPositive
                            ? "text-emerald-600 dark:text-emerald-400"
                            : isNegative
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-muted-foreground"
                        }`}
                      >
                        {formatRupiah(netProfit)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant="outline"
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            isPositive
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                              : isNegative
                                ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                                : "bg-muted text-muted-foreground border-border"
                          }`}
                        >
                          {t.netMarginPercent}%
                        </Badge>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
