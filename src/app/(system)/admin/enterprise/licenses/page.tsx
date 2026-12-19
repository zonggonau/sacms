"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { Plus, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AdminPageSkeleton } from "@/components/admin/admin-page-skeleton"
import { CompanyProfileDialog } from "@/components/admin/proposals/company-profile-dialog"
import { LicenseCreateDialog } from "@/components/admin/licenses/license-create-dialog"
import { LicenseDetailDialog } from "@/components/admin/licenses/license-detail-dialog"
import { errorMessage, licenseStatusLabel, requestJson, type License } from "@/components/admin/licenses/types"
import { useToast } from "@/hooks/use-toast"
import { copyToClipboard } from "@/lib/clipboard"
import { formatStorageGb, formatWorkspaceQuota, LICENSE_TYPE_LABELS } from "@/lib/license-packages"
import { EMPTY_COMPANY_PROFILE, formatLetterDate, rupiah, type CompanyProfile } from "@/lib/proposal-document"

const STATUS_FILTERS = {
  all: "Semua status",
  active: "Aktif",
  expiring_soon: "Berakhir dalam 30 hari",
  expired: "Berakhir",
  revoked: "Dicabut",
}

const EMPTY_SUMMARY = {
  activeCount: 0,
  expiringSoonCount: 0,
  revokedCount: 0,
  expiredCount: 0,
  activeContractValueIdr: 0,
}

export default function EnterpriseLicensesPage() {
  const { data: session, status } = useSession()
  const { toast } = useToast()
  const isSuperAdmin = session?.user?.role === "super_admin"

  const [licenses, setLicenses] = useState<License[]>([])
  const [summary, setSummary] = useState(EMPTY_SUMMARY)
  const [company, setCompany] = useState<CompanyProfile>(EMPTY_COMPANY_PROFILE)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState("all")
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [reload, setReload] = useState(0)
  const [createOpen, setCreateOpen] = useState(false)
  const [companyOpen, setCompanyOpen] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [newKey, setNewKey] = useState<string | null>(null)
  const refresh = useCallback(() => setReload((value) => value + 1), [])

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (!isSuperAdmin) return
    let active = true
    const params = new URLSearchParams({ page: String(page), limit: "20" })
    if (query) params.set("search", query)
    if (filter !== "all") params.set("status", filter)
    setLoading(true)
    requestJson(`/api/admin/license/list?${params}`)
      .then((data) => {
        if (!active) return
        setLicenses(data.licenses)
        setTotalPages(data.totalPages)
        setSummary(data.summary)
      })
      .catch((error) => {
        if (active) toast({ variant: "destructive", title: "Gagal Memuat Lisensi", description: errorMessage(error) })
      })
      .finally(() => {
        if (!active) return
        setLoading(false)
        setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [isSuperAdmin, page, query, filter, reload, toast])

  useEffect(() => {
    if (!isSuperAdmin) return
    requestJson("/api/admin/proposals/company-profile")
      .then((data) => setCompany(data.profile))
      .catch(() => {})
  }, [isSuperAdmin])

  if (status === "loading" || (isSuperAdmin && !loaded)) return <AdminPageSkeleton layout="table" cardsCount={4} />
  if (!isSuperAdmin) {
    return <p className="p-8 text-sm">Hanya super admin yang dapat mengelola lisensi Enterprise.</p>
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Lisensi Enterprise</h1>
          <p className="text-sm text-muted-foreground">
            Urutannya:{" "}
            <Link href="/admin/proposals" className="underline underline-offset-4">
              kirim penawaran
            </Link>
            , terbitkan lisensi setelah disetujui, lalu terbitkan perjanjian.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="icon" onClick={refresh} disabled={loading} aria-label="Muat ulang">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
          <Button variant="outline" onClick={() => setCompanyOpen(true)}>
            Identitas perusahaan
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Terbitkan lisensi
          </Button>
        </div>
      </div>

      {newKey && (
        <div className="space-y-3 rounded-md border p-4 text-sm">
          <p className="font-medium">Lisensi terbit. Kirim kunci ini kepada pelanggan secara pribadi.</p>
          <code className="block max-h-28 overflow-y-auto break-all rounded bg-muted p-3 text-xs">{newKey}</code>
          <p className="text-muted-foreground">
            Pelanggan memasukkannya di menu Billing akun. Untuk pemasangan di server sendiri, isi variabel LICENSE_KEY.
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={async () => {
                await Promise.resolve(copyToClipboard(newKey))
                toast({ title: "Kunci Tersalin" })
              }}
            >
              Salin kunci
            </Button>
            <Button size="sm" variant="outline" onClick={() => setNewKey(null)}>
              Tutup
            </Button>
          </div>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-8 gap-y-3 border-y py-4 lg:grid-cols-4">
        <Stat label="Lisensi aktif" value={summary.activeCount} />
        <Stat label="Berakhir dalam 30 hari" value={summary.expiringSoonCount} />
        <Stat label="Dicabut atau berakhir" value={summary.revokedCount + summary.expiredCount} />
        <Stat label="Nilai kontrak aktif" value={rupiah(summary.activeContractValueIdr)} />
      </dl>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Input
          type="search"
          aria-label="Cari lisensi"
          placeholder="Cari pelanggan, email, atau instansi"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:max-w-sm"
        />
        <Select
          value={filter}
          onValueChange={(value) => {
            setFilter(value)
            setPage(1)
          }}
        >
          <SelectTrigger className="w-full sm:w-56" aria-label="Status lisensi">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(STATUS_FILTERS).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Pelanggan</TableHead>
              <TableHead>Jenis dan kuota</TableHead>
              <TableHead>Nilai kontrak</TableHead>
              <TableHead>Berlaku sampai</TableHead>
              <TableHead>Perjanjian</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {licenses.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                  {query || filter !== "all" ? "Tidak ada lisensi yang cocok." : "Belum ada lisensi."}
                </TableCell>
              </TableRow>
            )}
            {licenses.map((license) => (
              <TableRow key={license.id}>
                <TableCell>
                  <span className="block font-medium">{license.organization || license.customerName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[license.organization && license.customerName, license.customerEmail].filter(Boolean).join(", ")}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="block">{LICENSE_TYPE_LABELS[license.type] || license.type}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[
                      license.maxWorkspaces && formatWorkspaceQuota(license.maxWorkspaces),
                      license.storageGb && formatStorageGb(license.storageGb),
                      license.aiCredits && `${license.aiCredits.toLocaleString("id-ID")} kredit AI`,
                    ]
                      .filter(Boolean)
                      .join(", ") || "Mengikuti paket akun"}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">
                  {license.priceIdr ? rupiah(license.priceIdr) : "Tanpa biaya"}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <span className="block">{formatLetterDate(license.expiresAt)}</span>
                  {!license.isExpired && (
                    <span className="block text-xs text-muted-foreground">{license.daysRemaining} hari lagi</span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">{license.contractNumber || "Belum ada"}</TableCell>
                <TableCell>{licenseStatusLabel(license)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDetailId(license.id)}
                    aria-label={`Buka lisensi ${license.organization || license.customerName}`}
                  >
                    Buka
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span>
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page <= 1 || loading}>
              Sebelumnya
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page >= totalPages || loading}>
              Berikutnya
            </Button>
          </div>
        </div>
      )}

      {createOpen && (
        <LicenseCreateDialog
          onClose={() => setCreateOpen(false)}
          onCreated={(key) => {
            setNewKey(key)
            refresh()
          }}
        />
      )}
      {companyOpen && (
        <CompanyProfileDialog profile={company} canEdit onClose={() => setCompanyOpen(false)} onSaved={setCompany} />
      )}
      {detailId && (
        <LicenseDetailDialog
          key={detailId}
          licenseId={detailId}
          company={company}
          onClose={() => setDetailId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  )
}
