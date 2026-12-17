"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { useSession } from "next-auth/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { AdminPageSkeleton } from "@/components/admin/admin-page-skeleton"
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import {
  Gem,
  Plus,
  Copy,
  Check,
  Search,
  Trash2,
  Loader2,
  Key,
  ChevronLeft,
  ChevronRight,
  ShieldOff,
  ShieldCheck,
  HardDrive,
  FileText,
  RefreshCw,
  Clock,
  Wallet,
  X,
  Eye,
  Unlink,
  AlertTriangle,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { copyToClipboard } from "@/lib/clipboard"
import { generateLicenseContractPDF } from "@/lib/pdf-generator"

const LICENSE_PACKAGES: Record<
  string,
  { label: string; maxWorkspaces: number; storageGb: number; aiCredits: number; priceIdr: number }
> = {
  "100": { label: "100 Workspace", maxWorkspaces: 100, storageGb: 100, aiCredits: 5000, priceIdr: 200_000_000 },
  "500": { label: "500 Workspace", maxWorkspaces: 500, storageGb: 500, aiCredits: 5000, priceIdr: 500_000_000 },
  unlimited: {
    label: "Unlimited Workspace",
    maxWorkspaces: 999999,
    storageGb: 1024,
    aiCredits: 15000,
    priceIdr: 1_000_000_000,
  },
}

const DURATION_OPTIONS = [
  { value: "14", label: "14 Hari (Trial)" },
  { value: "30", label: "30 Hari (1 Bulan)" },
  { value: "90", label: "90 Hari (3 Bulan)" },
  { value: "365", label: "1 Tahun (365 Hari)" },
  { value: "730", label: "2 Tahun (730 Hari)" },
] as const

function formatRupiah(n: number) {
  return `Rp ${n.toLocaleString("id-ID")}`
}

async function safeJson(res: Response): Promise<any> {
  try {
    return await res.json()
  } catch {
    return {}
  }
}

interface License {
  id: string
  displayKey?: string
  customerName: string
  customerEmail: string | null
  organization: string | null
  type: string
  storageGb: number | null
  aiCredits: number | null
  maxWorkspaces: number | null
  priceIdr: number | null
  maxInstances: number
  activationCount: number
  expiresAt: string
  isExpired: boolean
  daysRemaining: number
  status: string
  lastValidatedAt: string | null
  validatedCount: number
  createdBy?: string | null
  createdAt: string
}

interface LicenseActivationRow {
  id: string
  userId: string
  userEmail: string | null
  activatedAt: string
}

interface LicenseSummary {
  activeCount: number
  expiringSoonCount: number
  revokedCount: number
  expiredCount: number
  activeContractValueIdr: number
}

export default function EnterpriseLicensesPage() {
  const { data: session, status } = useSession()
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()
  const isSuperAdmin = session?.user?.role === "super_admin"

  const [licenses, setLicenses] = useState<License[]>([])
  const [summary, setSummary] = useState<LicenseSummary>({
    activeCount: 0,
    expiringSoonCount: 0,
    revokedCount: 0,
    expiredCount: 0,
    activeContractValueIdr: 0,
  })
  const [initialLoaded, setInitialLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [showGenerate, setShowGenerate] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalLicenses, setTotalLicenses] = useState(0)

  // Generate form (supports preset bundles + custom/trial mode)
  const [form, setForm] = useState({
    customerName: "",
    customerEmail: "",
    organization: "",
    packageTier: "100", // "100" | "500" | "unlimited" | "custom"
    type: "enterprise" as "enterprise" | "partner" | "trial",
    durationDays: "365",
    customMaxWorkspaces: "50",
    customStorageGb: "50",
    customAiCredits: "1000",
    customMaxInstances: "1",
    customPriceIdr: "0",
  })

  const [generatedKey, setGeneratedKey] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState(false)
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null)
  const [confirmGenerate, setConfirmGenerate] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [pendingRevoke, setPendingRevoke] = useState<License | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [togglingRevokeId, setTogglingRevokeId] = useState<string | null>(null)

  // Quota Edit Modal
  const [editingQuotaFor, setEditingQuotaFor] = useState<License | null>(null)
  const [storageGbInput, setStorageGbInput] = useState("")
  const [aiCreditsInput, setAiCreditsInput] = useState("")
  const [maxWorkspacesInput, setMaxWorkspacesInput] = useState("")
  const [maxInstancesInput, setMaxInstancesInput] = useState("1")
  const [priceIdrInput, setPriceIdrInput] = useState("")
  const [savingQuota, setSavingQuota] = useState(false)

  // Detail & Activations Drawer
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailLicense, setDetailLicense] = useState<License | null>(null)
  const [detailActivations, setDetailActivations] = useState<LicenseActivationRow[]>([])
  const [releasingActivationId, setReleasingActivationId] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(handler)
  }, [searchQuery])

  const fetchLicenses = useCallback(async () => {
    if (!isSuperAdmin) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), limit: "20" })
      if (debouncedSearch) params.set("search", debouncedSearch)
      if (statusFilter !== "all") params.set("status", statusFilter)

      const res = await fetch(`/api/admin/license/list?${params.toString()}`, { signal: controller.signal })
      const data = await safeJson(res)
      if (!res.ok) {
        throw new Error(data.error || `Gagal memuat daftar lisensi (HTTP ${res.status})`)
      }
      setLicenses(data.licenses || [])
      setTotalPages(data.totalPages || 1)
      setTotalLicenses(data.total || 0)
      if (data.summary) setSummary(data.summary)
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        toast({
          title: "Gagal Memuat",
          description: err.message || "Gagal memuat daftar lisensi enterprise",
          variant: "destructive",
        })
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false)
        setInitialLoaded(true)
      }
    }
  }, [isSuperAdmin, page, debouncedSearch, statusFilter, toast])

  useEffect(() => {
    if (isSuperAdmin) {
      void fetchLicenses()
    }
    return () => abortRef.current?.abort()
  }, [isSuperAdmin, fetchLicenses])

  const openDetailDrawer = async (lic: License) => {
    setDetailOpen(true)
    setDetailLicense(lic)
    setDetailActivations([])
    setDetailLoading(true)
    try {
      const res = await fetch(`/api/admin/license/${lic.id}?include=detail`)
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || `Gagal memuat detail (HTTP ${res.status})`)
      if (data.license) setDetailLicense(data.license)
      setDetailActivations(data.activations || [])
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Memuat Detail", description: err.message })
    } finally {
      setDetailLoading(false)
    }
  }

  const handleReleaseActivation = async (licenseId: string, activation: LicenseActivationRow) => {
    const ok = await confirm({
      title: `Lepas slot aktivasi ${activation.userEmail || activation.userId}?`,
      description: "Akun tersebut tidak lagi memakai kuota lisensi Enterprise ini dan slot aktivasi akan tersedia kembali.",
      confirmLabel: "Lepas Slot",
      variant: "destructive",
    })
    if (!ok) return
    setReleasingActivationId(activation.id)
    try {
      const res = await fetch(`/api/admin/license/${licenseId}/activations/${activation.id}`, {
        method: "DELETE",
      })
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || "Gagal melepas slot aktivasi")
      toast({ title: "Slot Dilepas", description: data.message })
      setDetailActivations((prev) => prev.filter((a) => a.id !== activation.id))
      setDetailLicense((prev) =>
        prev ? { ...prev, activationCount: Math.max(0, prev.activationCount - 1) } : prev,
      )
      void fetchLicenses()
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal", description: err.message })
    } finally {
      setReleasingActivationId(null)
    }
  }

  const handleCopyKey = async (key: string, rowId?: string) => {
    try {
      await Promise.resolve(copyToClipboard(key))
      if (rowId) {
        setCopiedRowId(rowId)
        setTimeout(() => setCopiedRowId((prev) => (prev === rowId ? null : prev)), 2000)
      } else {
        setCopiedKey(true)
        setTimeout(() => setCopiedKey(false), 2000)
      }
      toast({ title: "Tersalin!", description: "Serial lisensi berhasil disalin ke clipboard." })
    } catch {
      toast({ variant: "destructive", title: "Gagal", description: "Gagal menyalin ke clipboard." })
    }
  }

  const handleCopyLicenseById = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/license/${id}`)
      const data = await safeJson(res)
      if (!res.ok || !data.licenseKey) throw new Error(data.error || "reveal failed")
      await handleCopyKey(data.licenseKey, id)
    } catch (err: any) {
      toast({
        title: "Gagal menyalin",
        description: err.message || "Silakan coba lagi.",
        variant: "destructive",
      })
    }
  }

  const resolveGenerateParams = () => {
    const isCustom = form.packageTier === "custom"
    const pkg = LICENSE_PACKAGES[form.packageTier] || LICENSE_PACKAGES["100"]
    const days = isCustom ? Math.max(1, Number(form.durationDays) || 365) : 365
    const expiresAt = new Date(Date.now() + days * 86_400_000)

    return {
      label: isCustom ? `Kustom (${form.type.toUpperCase()}, ${days} hari)` : pkg.label,
      type: isCustom ? form.type : ("enterprise" as const),
      storageGb: isCustom ? (form.customStorageGb.trim() ? Number(form.customStorageGb) : null) : pkg.storageGb,
      aiCredits: isCustom ? (form.customAiCredits.trim() ? Number(form.customAiCredits) : null) : pkg.aiCredits,
      maxWorkspaces: isCustom ? (form.customMaxWorkspaces.trim() ? Number(form.customMaxWorkspaces) : null) : pkg.maxWorkspaces,
      maxInstances: isCustom ? Math.max(1, Number(form.customMaxInstances) || 1) : 1,
      priceIdr: isCustom ? (form.customPriceIdr.trim() ? Number(form.customPriceIdr) : 0) : pkg.priceIdr,
      expiresAt,
      days,
    }
  }

  const handleGenerate = async () => {
    setGenerating(true)
    setGeneratedKey(null)
    setConfirmGenerate(false)

    const resolved = resolveGenerateParams()

    try {
      const res = await fetch("/api/admin/license/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: form.customerName.trim(),
          customerEmail: form.customerEmail.trim() || null,
          organization: form.organization.trim() || null,
          type: resolved.type,
          storageGb: resolved.storageGb,
          aiCredits: resolved.aiCredits,
          maxInstances: resolved.maxInstances,
          maxWorkspaces: resolved.maxWorkspaces,
          priceIdr: resolved.priceIdr,
          expiresAt: resolved.expiresAt.toISOString(),
        }),
      })

      const data = await safeJson(res)
      if (res.ok && data.licenseKey) {
        const customerLabel = form.customerName.trim()
        setGeneratedKey(data.licenseKey)
        setShowGenerate(false)
        setForm({
          customerName: "",
          customerEmail: "",
          organization: "",
          packageTier: "100",
          type: "enterprise",
          durationDays: "365",
          customMaxWorkspaces: "50",
          customStorageGb: "50",
          customAiCredits: "1000",
          customMaxInstances: "1",
          customPriceIdr: "0",
        })
        toast({
          title: "Lisensi Dibuat",
          description: `Lisensi aktif berhasil diterbitkan untuk ${customerLabel}.`,
        })
        void fetchLicenses()
      } else {
        toast({
          title: "Gagal Generate",
          description: data.error || "Terjadi kesalahan validasi.",
          variant: "destructive",
        })
      }
    } catch {
      toast({ title: "Terjadi Kesalahan", description: "Gagal menghubungi server.", variant: "destructive" })
    } finally {
      setGenerating(false)
    }
  }

  const handleDelete = async (id: string) => {
    setIsDeleting(true)
    try {
      const res = await fetch(`/api/admin/license/${id}`, { method: "DELETE" })
      const data = await safeJson(res)
      if (res.ok) {
        toast({ title: "Lisensi Dihapus", description: "Lisensi berhasil dihapus dari sistem." })
        setDeletingId(null)
        if (detailLicense?.id === id) setDetailOpen(false)
        void fetchLicenses()
      } else {
        toast({
          title: "Tidak Dapat Dihapus",
          description: data.error || "Terjadi kesalahan",
          variant: "destructive",
        })
      }
    } catch {
      toast({ title: "Terjadi Kesalahan", description: "Gagal menghapus lisensi.", variant: "destructive" })
    } finally {
      setIsDeleting(false)
    }
  }

  const handleDownloadContract = (lic: License) => {
    generateLicenseContractPDF({
      licenseId: lic.id,
      displayKey: lic.displayKey,
      customerName: lic.customerName,
      customerEmail: lic.customerEmail || "",
      organization: lic.organization || "",
      type: lic.type,
      storageGb: lic.storageGb,
      aiCredits: lic.aiCredits,
      maxWorkspaces: lic.maxWorkspaces,
      priceIdr: lic.priceIdr,
      issuedAt: lic.createdAt,
      expiresAt: lic.expiresAt,
    })
  }

  const openEditQuota = (lic: License) => {
    setEditingQuotaFor(lic)
    setStorageGbInput(lic.storageGb != null ? String(lic.storageGb) : "")
    setAiCreditsInput(lic.aiCredits != null ? String(lic.aiCredits) : "")
    setMaxWorkspacesInput(lic.maxWorkspaces != null ? String(lic.maxWorkspaces) : "")
    setMaxInstancesInput(String(lic.maxInstances || 1))
    setPriceIdrInput(lic.priceIdr != null ? String(lic.priceIdr) : "")
  }

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingQuotaFor) return

    const gb = storageGbInput.trim() === "" ? null : Number(storageGbInput)
    const credits = aiCreditsInput.trim() === "" ? null : Number(aiCreditsInput)
    const maxWorkspaces = maxWorkspacesInput.trim() === "" ? null : Number(maxWorkspacesInput)
    const maxInstances = Number(maxInstancesInput)
    const priceIdr = priceIdrInput.trim() === "" ? null : Number(priceIdrInput)

    if (gb !== null && (!Number.isInteger(gb) || gb <= 0)) {
      toast({ title: "Nilai tidak valid", description: "Storage (GB) harus bilangan bulat positif.", variant: "destructive" })
      return
    }
    if (credits !== null && (!Number.isInteger(credits) || credits <= 0)) {
      toast({ title: "Nilai tidak valid", description: "AI credits harus bilangan bulat positif.", variant: "destructive" })
      return
    }
    if (maxWorkspaces !== null && (!Number.isInteger(maxWorkspaces) || maxWorkspaces <= 0)) {
      toast({ title: "Nilai tidak valid", description: "Maks. workspace harus bilangan bulat positif.", variant: "destructive" })
      return
    }
    if (!Number.isInteger(maxInstances) || maxInstances < 1 || maxInstances > 1000) {
      toast({ title: "Nilai tidak valid", description: "Maks. akun aktivasi harus antara 1 sampai 1000.", variant: "destructive" })
      return
    }
    if (priceIdr !== null && (!Number.isInteger(priceIdr) || priceIdr < 0)) {
      toast({ title: "Nilai tidak valid", description: "Nilai kontrak harus bilangan bulat ≥ 0.", variant: "destructive" })
      return
    }

    setSavingQuota(true)
    try {
      const res = await fetch(`/api/admin/license/${editingQuotaFor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storageGb: gb, aiCredits: credits, maxInstances, maxWorkspaces, priceIdr }),
      })
      const data = await safeJson(res)
      if (res.ok) {
        toast({
          title: "Kuota Diperbarui",
          description: `Kuota untuk ${editingQuotaFor.customerName} berhasil disimpan.`,
        })
        setEditingQuotaFor(null)
        void fetchLicenses()
      } else {
        toast({ title: "Gagal", description: data.error || "Terjadi kesalahan", variant: "destructive" })
      }
    } catch {
      toast({ title: "Terjadi Kesalahan", description: "Gagal memperbarui kuota.", variant: "destructive" })
    } finally {
      setSavingQuota(false)
    }
  }

  const handleToggleRevoke = async (lic: License) => {
    const nextStatus = lic.status === "revoked" ? "active" : "revoked"
    setTogglingRevokeId(lic.id)
    try {
      const res = await fetch(`/api/admin/license/${lic.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      })
      const data = await safeJson(res)
      if (res.ok) {
        toast({
          title: nextStatus === "revoked" ? "Lisensi Dicabut" : "Lisensi Diaktifkan Kembali",
          description:
            nextStatus === "revoked"
              ? `Lisensi untuk ${lic.customerName} tidak akan lolos validasi lagi.`
              : `Lisensi untuk ${lic.customerName} kini dapat divalidasi kembali.`,
        })
        if (detailLicense?.id === lic.id) {
          setDetailLicense((prev) => (prev ? { ...prev, status: nextStatus } : prev))
        }
        void fetchLicenses()
      } else {
        toast({ title: "Gagal", description: data.error || "Terjadi kesalahan", variant: "destructive" })
      }
    } catch {
      toast({ title: "Terjadi Kesalahan", description: "Gagal mengubah status lisensi.", variant: "destructive" })
    } finally {
      setTogglingRevokeId(null)
    }
  }

  if (status === "loading" || (isSuperAdmin && !initialLoaded && loading)) {
    return (
      <div className="flex flex-1 flex-col w-full">
        <AdminPageSkeleton layout="table" cardsCount={4} />
      </div>
    )
  }

  if (!isSuperAdmin) {
    return (
      <div className="flex flex-1 flex-col w-full">
        <div className="flex-1 min-h-[60vh] flex items-center justify-center p-6">
          <Card className="max-w-md w-full rounded-2xl border-border/80 shadow-xs">
            <CardHeader className="text-center p-6">
              <Gem className="w-10 h-10 mx-auto text-primary mb-2" />
              <CardTitle className="text-base font-bold">Akses Dibatasi</CardTitle>
              <CardDescription className="text-xs">
                Hanya Super Administrator yang dapat mengelola lisensi enterprise.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      </div>
    )
  }

  const previewGen = resolveGenerateParams()

  return (
    <TooltipProvider>
      {confirmDialog}
      <div className="flex flex-1 flex-col w-full">
        <div className="flex-1 bg-background text-foreground flex flex-col w-full">
          <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground flex items-center gap-2">
                    <Gem className="w-6 h-6 text-primary" />
                    Lisensi Enterprise
                  </h1>
                  <Badge variant="outline" className="bg-primary/10 text-primary border-primary/25 text-[10px] font-bold rounded-full">
                    RSA-SHA256
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Terbitkan, pantau aktivasi, sesuaikan kuota, dan cabut kunci lisensi RSA pelanggan Enterprise, Partner, maupun Trial.
                </p>
              </div>

              <Dialog open={showGenerate} onOpenChange={(open) => { if (!generating) setShowGenerate(open) }}>
                <DialogTrigger asChild>
                  <Button className="font-bold text-xs h-9 rounded-xl shadow-xs">
                    <Plus className="w-3.5 h-3.5 mr-1.5" />
                    Generate Serial Baru
                  </Button>
                </DialogTrigger>
                <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[580px] max-h-[88vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle className="text-base font-bold flex items-center gap-2">
                      <Key className="h-4 w-4 text-primary" /> Generate Lisensi Enterprise
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                      Pilih paket preset atau mode Kustom/Trial untuk menandatangani serial key RSA baru.
                    </DialogDescription>
                  </DialogHeader>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (!form.customerName.trim()) return
                      setConfirmGenerate(true)
                    }}
                    className="space-y-3 py-2"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label htmlFor="customerName" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Nama Pelanggan / PIC *
                        </Label>
                        <Input
                          id="customerName"
                          required
                          value={form.customerName}
                          onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                          placeholder="Pemerintah Kab. Jayawijaya"
                          className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="email" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Email Kontak
                        </Label>
                        <Input
                          id="email"
                          type="email"
                          value={form.customerEmail}
                          onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                          placeholder="admin@jayawijaya.go.id"
                          className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="org" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Organisasi / Instansi
                        </Label>
                        <Input
                          id="org"
                          value={form.organization}
                          onChange={(e) => setForm({ ...form, organization: e.target.value })}
                          placeholder="Pemkab Jayawijaya"
                          className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="packageTier" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Paket Lisensi
                        </Label>
                        <Select
                          value={form.packageTier}
                          onValueChange={(v) => setForm({ ...form, packageTier: v })}
                        >
                          <SelectTrigger id="packageTier" className="h-9 rounded-xl text-xs bg-muted/20 border-border/80">
                            <SelectValue placeholder="Pilih paket" />
                          </SelectTrigger>
                          <SelectContent className="rounded-xl border-border bg-card">
                            {Object.entries(LICENSE_PACKAGES).map(([key, pkg]) => (
                              <SelectItem key={key} value={key} className="text-xs rounded-lg">
                                {pkg.label} — {formatRupiah(pkg.priceIdr)}/thn
                              </SelectItem>
                            ))}
                            <SelectItem value="custom" className="text-xs rounded-lg font-bold text-primary">
                              Kustom / Trial / Partner (Atur Kuota &amp; Durasi Sendiri)
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {form.packageTier === "custom" && (
                      <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/20 p-3">
                        <div className="space-y-1">
                          <Label htmlFor="customType" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Tipe Lisensi
                          </Label>
                          <Select
                            value={form.type}
                            onValueChange={(v) => setForm({ ...form, type: v as "enterprise" | "partner" | "trial" })}
                          >
                            <SelectTrigger id="customType" className="h-8 rounded-lg text-xs bg-card">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="enterprise" className="text-xs">Enterprise</SelectItem>
                              <SelectItem value="partner" className="text-xs">Partner</SelectItem>
                              <SelectItem value="trial" className="text-xs">Trial</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="customDuration" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Durasi Berlaku
                          </Label>
                          <Select
                            value={form.durationDays}
                            onValueChange={(v) => setForm({ ...form, durationDays: v })}
                          >
                            <SelectTrigger id="customDuration" className="h-8 rounded-lg text-xs bg-card">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {DURATION_OPTIONS.map((d) => (
                                <SelectItem key={d.value} value={d.value} className="text-xs">
                                  {d.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="customMaxWs" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Maks. Workspace
                          </Label>
                          <Input
                            id="customMaxWs"
                            type="number"
                            min={1}
                            value={form.customMaxWorkspaces}
                            onChange={(e) => setForm({ ...form, customMaxWorkspaces: e.target.value })}
                            placeholder="999999 = Unlimited"
                            className="h-8 rounded-lg text-xs bg-card"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="customStorage" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Storage Pool (GB)
                          </Label>
                          <Input
                            id="customStorage"
                            type="number"
                            min={1}
                            value={form.customStorageGb}
                            onChange={(e) => setForm({ ...form, customStorageGb: e.target.value })}
                            className="h-8 rounded-lg text-xs bg-card"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="customAi" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            AI Credits
                          </Label>
                          <Input
                            id="customAi"
                            type="number"
                            min={1}
                            value={form.customAiCredits}
                            onChange={(e) => setForm({ ...form, customAiCredits: e.target.value })}
                            className="h-8 rounded-lg text-xs bg-card"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="customInstances" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Maks. Akun Aktivasi
                          </Label>
                          <Input
                            id="customInstances"
                            type="number"
                            min={1}
                            max={1000}
                            value={form.customMaxInstances}
                            onChange={(e) => setForm({ ...form, customMaxInstances: e.target.value })}
                            className="h-8 rounded-lg text-xs bg-card"
                          />
                        </div>
                        <div className="space-y-1 col-span-2">
                          <Label htmlFor="customPrice" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Nilai Kontrak (Rp)
                          </Label>
                          <Input
                            id="customPrice"
                            type="number"
                            min={0}
                            value={form.customPriceIdr}
                            onChange={(e) => setForm({ ...form, customPriceIdr: e.target.value })}
                            className="h-8 rounded-lg text-xs font-mono bg-card"
                          />
                        </div>
                      </div>
                    )}

                    <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5 space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Ringkasan Lisensi yang Akan Diterbitkan
                      </p>
                      <ul className="text-xs text-foreground space-y-1">
                        <li>• Tipe lisensi: <span className="font-bold uppercase">{previewGen.type}</span></li>
                        <li>
                          • Workspace:{" "}
                          <span className="font-bold">
                            {previewGen.maxWorkspaces == null
                              ? "Ikuti paket akun"
                              : previewGen.maxWorkspaces >= 999999
                                ? "Unlimited"
                                : `Maks. ${previewGen.maxWorkspaces.toLocaleString("id-ID")}`}
                          </span>
                        </li>
                        <li>
                          • Storage gabungan:{" "}
                          <span className="font-bold">
                            {previewGen.storageGb == null
                              ? "Default"
                              : previewGen.storageGb >= 1024
                                ? `${(previewGen.storageGb / 1024).toFixed(previewGen.storageGb % 1024 === 0 ? 0 : 1)} TB`
                                : `${previewGen.storageGb} GB`}
                          </span>
                        </li>
                        <li>
                          • AI credits:{" "}
                          <span className="font-bold">
                            {previewGen.aiCredits != null ? previewGen.aiCredits.toLocaleString("id-ID") : "Default"}
                          </span>
                        </li>
                        <li>• Masa berlaku: <span className="font-bold">{previewGen.days} hari</span></li>
                        <li>• Maks. akun aktivasi: <span className="font-bold">{previewGen.maxInstances} akun</span></li>
                        <li className="pt-1 border-t border-border/60 mt-1.5">
                          • Nilai kontrak: <span className="font-bold text-primary">{formatRupiah(previewGen.priceIdr || 0)}</span>
                        </li>
                      </ul>
                    </div>

                    <DialogFooter className="gap-2 sm:gap-0 pt-3 border-t border-border/60">
                      <Button type="button" variant="outline" onClick={() => setShowGenerate(false)} disabled={generating} className="rounded-xl text-xs font-bold h-9">
                        Batal
                      </Button>
                      <Button type="submit" disabled={!form.customerName.trim() || generating} className="font-bold text-xs h-9 rounded-xl shadow-xs">
                        {generating ? "Memproses..." : "Generate Serial Key"}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => { setStatusFilter("active"); setPage(1) }}
                className="text-left"
              >
                <Card className={cn("rounded-2xl border bg-card shadow-xs h-full transition-colors hover:border-primary/50", statusFilter === "active" ? "border-primary bg-primary/5" : "border-border/80")}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                    <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Lisensi Aktif</CardTitle>
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                      <ShieldCheck className="h-4 w-4" />
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 pt-0">
                    <div className="text-2xl font-black text-foreground">{summary.activeCount}</div>
                    <p className="text-xs text-muted-foreground mt-0.5">Lolos validasi saat ini</p>
                  </CardContent>
                </Card>
              </button>

              <button
                type="button"
                onClick={() => { setStatusFilter(statusFilter === "expiring_soon" ? "all" : "expiring_soon"); setPage(1) }}
                className="text-left"
              >
                <Card className={cn("rounded-2xl border bg-card shadow-xs h-full transition-colors hover:border-primary/50", statusFilter === "expiring_soon" ? "border-primary bg-primary/5" : "border-border/80")}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                    <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Segera Kadaluarsa</CardTitle>
                    <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                      <Clock className="h-4 w-4" />
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 pt-0">
                    <div className="text-2xl font-black text-foreground">{summary.expiringSoonCount}</div>
                    <p className="text-xs text-muted-foreground mt-0.5">Berakhir dalam ≤ 30 hari</p>
                  </CardContent>
                </Card>
              </button>

              <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
                <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                  <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Nilai Kontrak Aktif</CardTitle>
                  <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <Wallet className="h-4 w-4" />
                  </div>
                </CardHeader>
                <CardContent className="p-5 pt-0">
                  <div className="text-xl font-black text-foreground font-mono truncate">
                    {formatRupiah(summary.activeContractValueIdr)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">Total kontrak aktif tercatat</p>
                </CardContent>
              </Card>

              <button
                type="button"
                onClick={() => { setStatusFilter("inactive"); setPage(1) }}
                className="text-left"
              >
                <Card className={cn("rounded-2xl border bg-card shadow-xs h-full transition-colors hover:border-destructive/50", statusFilter === "inactive" ? "border-destructive bg-destructive/5" : "border-border/80")}>
                  <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                    <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Dicabut / Kadaluarsa</CardTitle>
                    <div className="w-8 h-8 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center">
                      <ShieldOff className="h-4 w-4" />
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 pt-0">
                    <div className="text-2xl font-black text-foreground">{summary.revokedCount + summary.expiredCount}</div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {summary.revokedCount} dicabut • {summary.expiredCount} kadaluarsa
                    </p>
                  </CardContent>
                </Card>
              </button>
            </div>

            {/* Generated Key Success */}
            {generatedKey && (
              <Card className="border border-emerald-500/30 bg-emerald-500/5 rounded-2xl shadow-xs">
                <CardHeader className="p-5 pb-3 flex flex-row items-start justify-between gap-4">
                  <div>
                    <CardTitle className="text-sm font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                      <Check className="w-4 h-4" />
                      Serial Lisensi Berhasil Dibuat
                    </CardTitle>
                    <CardDescription className="text-xs text-muted-foreground mt-0.5">
                      Salin dan kirim kunci ini ke pelanggan secara rahasia.
                    </CardDescription>
                  </div>
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setGeneratedKey(null)} aria-label="Tutup banner kunci">
                    <X className="h-4 w-4" />
                  </Button>
                </CardHeader>
                <CardContent className="p-5 pt-0 space-y-3">
                  <div className="relative">
                    <pre className="bg-muted/40 p-3 pr-24 rounded-xl font-mono text-[10px] break-all select-all border border-border/80 overflow-x-auto text-foreground">
                      {generatedKey}
                    </pre>
                    <Button
                      size="sm"
                      variant="outline"
                      className="absolute top-2 right-2 rounded-lg text-xs font-bold h-7"
                      onClick={() => handleCopyKey(generatedKey)}
                    >
                      {copiedKey ? (
                        <><Check className="w-3 h-3 mr-1 text-emerald-500" /> Tersalin</>
                      ) : (
                        <><Copy className="w-3 h-3 mr-1" /> Salin</>
                      )}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    <strong>Aktivasi Akun SaaS:</strong> Pelanggan menempelkan kunci ini di menu <code className="bg-muted px-1 py-0.5 rounded font-mono text-[11px] text-foreground">/dashboard/billing</code>.{" "}
                    <strong>Self-Hosted:</strong> Masukkan ke variabel <code className="bg-muted px-1 py-0.5 rounded font-mono text-[11px] text-foreground">LICENSE_KEY</code> di file <code className="bg-muted px-1 py-0.5 rounded font-mono text-[11px] text-foreground">.env</code> server.
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <Input
                  placeholder="Cari berdasarkan pelanggan, email, atau instansi..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 pr-8 h-9 rounded-xl text-xs bg-card border-border/80"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1) }}>
                <SelectTrigger className="w-full sm:w-[190px] h-9 rounded-xl text-xs bg-card border-border/80">
                  <SelectValue placeholder="Semua Status" />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-border bg-card">
                  <SelectItem value="all" className="text-xs rounded-lg">Semua Status</SelectItem>
                  <SelectItem value="active" className="text-xs rounded-lg">Aktif</SelectItem>
                  <SelectItem value="expiring_soon" className="text-xs rounded-lg">Segera Kadaluarsa (≤30h)</SelectItem>
                  <SelectItem value="expired" className="text-xs rounded-lg">Kadaluarsa</SelectItem>
                  <SelectItem value="revoked" className="text-xs rounded-lg">Dicabut</SelectItem>
                  <SelectItem value="inactive" className="text-xs rounded-lg">Dicabut / Kadaluarsa</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-xl shrink-0"
                onClick={fetchLicenses}
                disabled={loading}
                aria-label="Muat ulang daftar lisensi"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              </Button>
            </div>

            {/* Licenses Table */}
            <Card className="border border-border/80 shadow-xs bg-card rounded-2xl overflow-hidden">
              <CardContent className="p-0 overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/30">
                    <TableRow className="border-b border-border/60">
                      <TableHead className="font-bold text-xs uppercase pl-5">Pelanggan</TableHead>
                      <TableHead className="font-bold text-xs uppercase">Organisasi</TableHead>
                      <TableHead className="font-bold text-xs uppercase">Tipe &amp; Kuota</TableHead>
                      <TableHead className="font-bold text-xs uppercase">Harga</TableHead>
                      <TableHead className="font-bold text-xs uppercase">Masa Berlaku</TableHead>
                      <TableHead className="font-bold text-xs uppercase">Status</TableHead>
                      <TableHead className="font-bold text-xs uppercase">Validasi</TableHead>
                      <TableHead className="text-right font-bold text-xs uppercase pr-5">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading && licenses.length === 0 ? (
                      Array.from({ length: 4 }).map((_, i) => (
                        <TableRow key={i}>
                          {Array.from({ length: 8 }).map((_, j) => (
                            <TableCell key={j} className="p-4">
                              <Skeleton className="h-4 w-full rounded-md" />
                            </TableCell>
                          ))}
                        </TableRow>
                      ))
                    ) : licenses.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="py-20 text-center">
                          <div className="flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
                            <Gem className="w-8 h-8 opacity-20 mb-1" />
                            {searchQuery || statusFilter !== "all" ? (
                              <p className="text-xs font-bold text-foreground">Tidak ada lisensi yang sesuai dengan filter.</p>
                            ) : (
                              <>
                                <p className="text-xs font-bold text-foreground">Belum ada lisensi enterprise</p>
                                <p className="text-[11px] text-muted-foreground">
                                  Klik &ldquo;Generate Serial Baru&rdquo; untuk menerbitkan lisensi pertama.
                                </p>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      licenses.map((lic) => (
                        <TableRow key={lic.id} className="hover:bg-muted/20 transition-colors border-b border-border/40 last:border-0">
                          <TableCell className="pl-5 py-3.5">
                            <button
                              type="button"
                              onClick={() => openDetailDrawer(lic)}
                              className="text-left group"
                            >
                              <div className="font-bold text-xs text-foreground group-hover:text-primary transition-colors">
                                {lic.customerName}
                              </div>
                              {lic.customerEmail && (
                                <div className="text-[10px] text-muted-foreground font-mono mt-0.5">{lic.customerEmail}</div>
                              )}
                              {lic.displayKey && (
                                <div className="text-[10px] text-muted-foreground/70 font-mono mt-0.5" title="Serial lisensi (disamarkan)">
                                  {lic.displayKey}
                                </div>
                              )}
                            </button>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{lic.organization || "-"}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[9px] uppercase font-bold rounded-full border-border/60">
                              {lic.type}
                            </Badge>
                            {lic.storageGb ? (
                              <div className="text-[10px] text-muted-foreground mt-1 font-mono">
                                {lic.storageGb >= 1024 ? `${(lic.storageGb / 1024).toFixed(lic.storageGb % 1024 === 0 ? 0 : 1)} TB` : `${lic.storageGb} GB`} pool
                              </div>
                            ) : null}
                            {lic.aiCredits ? (
                              <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                                {lic.aiCredits.toLocaleString("id-ID")} AI credits
                              </div>
                            ) : null}
                            {lic.maxWorkspaces ? (
                              <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">
                                {lic.maxWorkspaces >= 999999 ? "Unlimited" : `${lic.maxWorkspaces} workspace`}
                              </div>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => openDetailDrawer(lic)}
                              className={cn(
                                "text-[10px] mt-0.5 font-mono underline-offset-2 hover:underline",
                                lic.activationCount >= lic.maxInstances
                                  ? "text-amber-600 dark:text-amber-400 font-bold"
                                  : "text-muted-foreground",
                              )}
                              title="Klik untuk melihat atau melepas akun pengaktif"
                            >
                              {lic.activationCount}/{lic.maxInstances} akun
                            </button>
                          </TableCell>
                          <TableCell className="text-xs font-mono text-foreground font-bold whitespace-nowrap">
                            {lic.priceIdr != null ? formatRupiah(lic.priceIdr) : "-"}
                          </TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            <div className="text-foreground">{new Date(lic.expiresAt).toLocaleDateString("id-ID")}</div>
                            <div className={cn("text-[10px]", lic.daysRemaining > 0 && lic.daysRemaining <= 30 ? "text-amber-600 dark:text-amber-400 font-semibold" : "text-muted-foreground")}>
                              {lic.daysRemaining > 0 ? `${lic.daysRemaining} hari tersisa` : "Kadaluarsa"}
                            </div>
                          </TableCell>
                          <TableCell>
                            {lic.status === "revoked" ? (
                              <Badge variant="outline" className="bg-muted text-muted-foreground border-border text-[9px] font-bold rounded-full">
                                Dicabut
                              </Badge>
                            ) : lic.status === "active" && !lic.isExpired ? (
                              <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25 text-[9px] font-bold rounded-full">
                                Aktif
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/25 text-[9px] font-bold rounded-full">
                                {lic.isExpired ? "Kadaluarsa" : lic.status}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-mono text-muted-foreground">{lic.validatedCount}x</TableCell>
                          <TableCell className="text-right pr-5">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                                onClick={() => openDetailDrawer(lic)}
                                title="Lihat detail & akun aktivasi"
                                aria-label={`Detail lisensi ${lic.customerName}`}
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                                onClick={() => handleCopyLicenseById(lic.id)}
                                title="Salin kunci lisensi"
                                aria-label={`Salin kunci lisensi ${lic.customerName}`}
                              >
                                {copiedRowId === lic.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                                onClick={() => openEditQuota(lic)}
                                title="Atur kuota, maks akun & harga"
                                aria-label={`Atur kuota ${lic.customerName}`}
                              >
                                <HardDrive className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                                onClick={() => handleDownloadContract(lic)}
                                title="Unduh dokumen kontrak PDF"
                                aria-label={`Unduh kontrak PDF ${lic.customerName}`}
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </Button>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span tabIndex={0} className="inline-flex">
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      disabled={togglingRevokeId === lic.id}
                                      aria-label={lic.status === "revoked" ? `Aktifkan kembali ${lic.customerName}` : `Cabut lisensi ${lic.customerName}`}
                                      className={cn(
                                        "h-8 w-8 rounded-lg",
                                        lic.status === "revoked"
                                          ? "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
                                          : "text-amber-600 dark:text-amber-400 hover:bg-amber-500/10",
                                      )}
                                      onClick={() => (lic.status === "revoked" ? handleToggleRevoke(lic) : setPendingRevoke(lic))}
                                    >
                                      {togglingRevokeId === lic.id ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : lic.status === "revoked" ? (
                                        <ShieldCheck className="w-3.5 h-3.5" />
                                      ) : (
                                        <ShieldOff className="w-3.5 h-3.5" />
                                      )}
                                    </Button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {lic.status === "revoked"
                                    ? "Aktifkan kembali lisensi"
                                    : "Cabut lisensi (langsung berhenti lolos validasi)"}
                                </TooltipContent>
                              </Tooltip>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10"
                                onClick={() => setDeletingId(lic.id)}
                                title="Hapus lisensi"
                                aria-label={`Hapus lisensi ${lic.customerName}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>

                {totalPages > 1 && (
                  <div className="flex items-center justify-between p-4 border-t border-border/60">
                    <span className="text-xs text-muted-foreground">
                      Halaman {page} dari {totalPages} &bull; {totalLicenses} lisensi total
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page <= 1 || loading}
                        className="rounded-lg h-8 text-xs font-bold"
                      >
                        <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Sebelumnya
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        disabled={page >= totalPages || loading}
                        className="rounded-lg h-8 text-xs font-bold"
                      >
                        Berikutnya <ChevronRight className="h-3.5 w-3.5 ml-1" />
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Detail & Activations Drawer */}
            <Sheet open={detailOpen} onOpenChange={setDetailOpen}>
              <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
                <SheetHeader>
                  <SheetTitle className="text-base font-bold">
                    {detailLicense?.customerName || "Detail Lisensi"}
                  </SheetTitle>
                  <SheetDescription className="text-xs font-mono">
                    {detailLicense?.displayKey}
                  </SheetDescription>
                </SheetHeader>

                {detailLicense && (
                  <div className="mt-5 space-y-5 text-xs">
                    <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Organisasi</span>
                        <span className="font-semibold text-foreground">{detailLicense.organization || "-"}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Email Kontak</span>
                        <span className="font-mono text-foreground">{detailLicense.customerEmail || "-"}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Tipe / Status</span>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="text-[9px] uppercase font-bold">{detailLicense.type}</Badge>
                          <Badge variant="secondary" className="text-[9px] uppercase font-bold">{detailLicense.status}</Badge>
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Nilai Kontrak</span>
                        <span className="font-mono font-bold text-foreground">
                          {detailLicense.priceIdr != null ? formatRupiah(detailLicense.priceIdr) : "-"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Validasi Terakhir</span>
                        <span className="font-mono text-foreground">
                          {detailLicense.lastValidatedAt
                            ? new Date(detailLicense.lastValidatedAt).toLocaleString("id-ID")
                            : "Belum pernah"}
                        </span>
                      </div>
                    </div>

                    {/* Bound Account Activations */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Akun Aktivasi ({detailActivations.length}/{detailLicense.maxInstances})
                        </h4>
                      </div>

                      {detailLoading ? (
                        <div className="py-6 flex justify-center">
                          <Loader2 className="h-5 w-5 animate-spin text-primary" />
                        </div>
                      ) : detailActivations.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted-foreground">
                          Belum ada akun yang mengaktifkan kunci ini.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {detailActivations.map((act) => (
                            <div
                              key={act.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
                            >
                              <div className="min-w-0">
                                <p className="font-mono font-bold text-foreground truncate">
                                  {act.userEmail || act.userId}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">
                                  Diaktifkan: {new Date(act.activatedAt).toLocaleString("id-ID")}
                                </p>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={releasingActivationId === act.id}
                                onClick={() => handleReleaseActivation(detailLicense.id, act)}
                                className="h-7 px-2.5 text-[11px] rounded-lg gap-1 text-destructive border-destructive/30 hover:bg-destructive/10 shrink-0"
                              >
                                {releasingActivationId === act.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Unlink className="h-3 w-3" />
                                )}
                                Lepas Slot
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Quick Actions */}
                    <div className="pt-3 border-t border-border space-y-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full justify-start gap-2 rounded-xl h-9 text-xs"
                        onClick={() => handleCopyLicenseById(detailLicense.id)}
                      >
                        <Copy className="h-3.5 w-3.5 text-primary" />
                        Salin Kunci Lisensi (Diaudit)
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full justify-start gap-2 rounded-xl h-9 text-xs"
                        onClick={() => handleDownloadContract(detailLicense)}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Unduh Dokumen Kontrak PDF
                      </Button>
                    </div>
                  </div>
                )}
              </SheetContent>
            </Sheet>

            {/* Generate Confirmation AlertDialog (decoupled from form DialogFooter) */}
            <AlertDialog open={confirmGenerate} onOpenChange={(open) => { if (!generating) setConfirmGenerate(open) }}>
              <AlertDialogContent className="rounded-2xl border-border/80 shadow-xl bg-card max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-base font-bold">Konfirmasi Penerbitan Lisensi</AlertDialogTitle>
                  <AlertDialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    Sistem akan menandatangani serial RSA untuk{" "}
                    <strong className="text-foreground">{form.customerName}</strong>
                    {form.organization ? ` (${form.organization})` : ""} dengan paket{" "}
                    <strong className="text-foreground">{previewGen.label}</strong>, aktif selama{" "}
                    <strong className="text-foreground">{previewGen.days} hari</strong> dengan nilai kontrak{" "}
                    <strong className="text-foreground">{formatRupiah(previewGen.priceIdr || 0)}</strong>.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
                  <AlertDialogCancel disabled={generating} className="rounded-xl text-xs font-bold h-9">
                    Batal
                  </AlertDialogCancel>
                  <AlertDialogAction onClick={handleGenerate} disabled={generating} className="font-bold text-xs h-9 rounded-xl shadow-xs">
                    {generating ? "Memproses..." : "Ya, Terbitkan Lisensi"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            {/* Delete Confirmation */}
            <AlertDialog open={!!deletingId} onOpenChange={(open) => { if (!open && !isDeleting) setDeletingId(null) }}>
              <AlertDialogContent className="rounded-2xl border-border/80 shadow-xl bg-card max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-base font-bold text-foreground flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-destructive" />
                    Hapus Lisensi Enterprise?
                  </AlertDialogTitle>
                  <AlertDialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    Baris lisensi akan dihapus permanen. Demi keamanan kriptografi, lisensi yang pernah diaktifkan atau berstatus <strong>Dicabut</strong> sebelum masa kadaluarsa (+7 hari grace) tidak dapat dihapus agar kunci RSA tetap terblokir.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
                  <AlertDialogCancel disabled={isDeleting} className="rounded-xl text-xs font-bold h-9">
                    Batal
                  </AlertDialogCancel>
                  <Button
                    variant="destructive"
                    onClick={() => deletingId && handleDelete(deletingId)}
                    disabled={isDeleting}
                    className="rounded-xl text-xs font-bold h-9"
                  >
                    {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                    {isDeleting ? "Menghapus..." : "Hapus Lisensi"}
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            {/* Revoke Confirmation */}
            <AlertDialog open={!!pendingRevoke} onOpenChange={(open) => !open && setPendingRevoke(null)}>
              <AlertDialogContent className="rounded-2xl border-border/80 shadow-xl bg-card max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-base font-bold text-foreground">
                    Cabut Lisensi &ldquo;{pendingRevoke?.customerName}&rdquo;?
                  </AlertDialogTitle>
                  <AlertDialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    Lisensi ini akan langsung berhenti lolos validasi, walau sedang dipakai aktif oleh pelanggan. Bisa diaktifkan kembali kapan saja dari halaman ini.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
                  <AlertDialogCancel className="rounded-xl text-xs font-bold h-9">Batal</AlertDialogCancel>
                  <Button
                    variant="destructive"
                    onClick={() => {
                      if (pendingRevoke) void handleToggleRevoke(pendingRevoke)
                      setPendingRevoke(null)
                    }}
                    className="rounded-xl text-xs font-bold h-9"
                  >
                    Ya, Cabut Lisensi
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            {/* Edit Quota & Max Instances Dialog */}
            <Dialog open={!!editingQuotaFor} onOpenChange={(open) => { if (!open && !savingQuota) setEditingQuotaFor(null) }}>
              <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card max-w-sm">
                <DialogHeader>
                  <DialogTitle className="text-base font-bold">Kuota Lisensi — {editingQuotaFor?.customerName}</DialogTitle>
                  <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
                    Perubahan berlaku langsung tanpa perlu menerbitkan ulang kunci RSA. Kosongkan field opsional untuk kembali ke default.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSaveQuota} className="space-y-3 py-2">
                  <div className="space-y-1">
                    <Label htmlFor="storageGbEdit" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Storage Gabungan (GB)
                    </Label>
                    <Input
                      id="storageGbEdit"
                      type="number"
                      min={1}
                      value={storageGbInput}
                      onChange={(e) => setStorageGbInput(e.target.value)}
                      placeholder="contoh: 100, 500, 1024"
                      className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="aiCreditsEdit" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      AI Credits
                    </Label>
                    <Input
                      id="aiCreditsEdit"
                      type="number"
                      min={1}
                      value={aiCreditsInput}
                      onChange={(e) => setAiCreditsInput(e.target.value)}
                      placeholder="contoh: 5000, 15000"
                      className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="maxWorkspacesEdit" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Maks. Workspace
                    </Label>
                    <Input
                      id="maxWorkspacesEdit"
                      type="number"
                      min={1}
                      value={maxWorkspacesInput}
                      onChange={(e) => setMaxWorkspacesInput(e.target.value)}
                      placeholder="contoh: 100, 500, atau 999999 untuk Unlimited"
                      className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="maxInstancesEdit" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Maks. Akun Aktivasi
                    </Label>
                    <Input
                      id="maxInstancesEdit"
                      type="number"
                      min={1}
                      max={1000}
                      required
                      value={maxInstancesInput}
                      onChange={(e) => setMaxInstancesInput(e.target.value)}
                      className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="priceIdrEdit" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Nilai Kontrak (Rp)
                    </Label>
                    <Input
                      id="priceIdrEdit"
                      type="number"
                      min={0}
                      value={priceIdrInput}
                      onChange={(e) => setPriceIdrInput(e.target.value)}
                      placeholder="contoh: 200000000"
                      className="h-9 rounded-xl text-xs bg-muted/20 border-border/80 font-mono"
                    />
                  </div>
                  <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
                    <Button type="button" variant="outline" onClick={() => setEditingQuotaFor(null)} disabled={savingQuota} className="rounded-xl text-xs font-bold h-9">
                      Batal
                    </Button>
                    <Button type="submit" disabled={savingQuota} className="font-bold text-xs h-9 rounded-xl shadow-xs">
                      {savingQuota ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                      Simpan
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>
    </TooltipProvider>
  )
}
