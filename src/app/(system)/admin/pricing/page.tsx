"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Loader2, Plus, Pencil, Trash2, Tag, Building2, Sparkles, Puzzle, RefreshCw, Info } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { formatRupiah } from "@/lib/utils"

type FieldType = "text" | "textarea" | "number" | "decimal" | "boolean" | "features"

interface FieldDef {
  key: string
  label: string
  type: FieldType
  required?: boolean
  /** Omit empty string instead of sending null (e.g., optional non-nullable int like `order`). */
  omitWhenEmpty?: boolean
  placeholder?: string
  helperText?: string
  showInTable?: boolean
  formatValue?: (value: unknown, item?: Record<string, unknown>) => string
}

interface CategoryConfig {
  key: string
  title: string
  icon: React.ElementType
  apiPath: string
  listKey: string
  fields: FieldDef[]
}

const formatPriceIdr = (v: unknown) => {
  if (v === null || v === undefined || v === "") return "-"
  const num = Number(v)
  if (!Number.isFinite(num)) return "-"
  if (num === 0) return "Gratis"
  return formatRupiah(num)
}

const formatYearlyIdr = (v: unknown, item?: Record<string, unknown>) => {
  if (v === null || v === undefined || v === "") {
    const monthly = Number(item?.price ?? 0)
    if (monthly > 0) return `Otomatis (${formatRupiah(monthly * 10)})`
    return "Otomatis (10×)"
  }
  const num = Number(v)
  if (!Number.isFinite(num)) return "-"
  if (num === 0) return "Gratis"
  return formatRupiah(num)
}

const formatAddonPrice = (v: unknown, item?: Record<string, unknown>) => {
  if (v === null || v === undefined || v === "") {
    const label = typeof item?.priceLabel === "string" ? item.priceLabel.trim() : ""
    return label || "-"
  }
  const num = Number(v)
  if (!Number.isFinite(num)) return "-"
  if (num === 0) return "Gratis"
  return formatRupiah(num)
}

const formatBytesHuman = (bytesVal: unknown): string | null => {
  const num = Number(bytesVal)
  if (!Number.isFinite(num) || num <= 0) return null
  const units = ["B", "KB", "MB", "GB", "TB"]
  let value = num
  let unitIdx = 0
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024
    unitIdx++
  }
  const formatted = Number.isInteger(value) ? value.toString() : value.toFixed(2)
  return `${formatted} ${units[unitIdx]} (${num.toLocaleString("id-ID")} bytes)`
}

const CATEGORIES: CategoryConfig[] = [
  {
    key: "account-plans",
    title: "Akun (Personal)",
    icon: Tag,
    apiPath: "/api/admin/pricing/account-plans",
    listKey: "plans",
    fields: [
      { key: "order", label: "Urutan", type: "number", omitWhenEmpty: true, showInTable: true, placeholder: "0" },
      { key: "slug", label: "Slug", type: "text", required: true, showInTable: true, placeholder: "contoh: pro" },
      { key: "name", label: "Nama Paket", type: "text", required: true, showInTable: true },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "price", label: "Harga Bulanan (IDR)", type: "number", required: true, showInTable: true, formatValue: formatPriceIdr },
      {
        key: "yearlyPrice",
        label: "Harga Tahunan (IDR)",
        type: "number",
        showInTable: true,
        formatValue: formatYearlyIdr,
        placeholder: "Kosongkan untuk otomatis 10× bulanan",
      },
      { key: "maxWorkspaces", label: "Maks Workspace", type: "number", required: true, showInTable: true },
      { key: "features", label: "Fitur (satu per baris)", type: "features" },
      { key: "isPopular", label: "Tandai Populer", type: "boolean" },
      { key: "ctaText", label: "Teks CTA", type: "text" },
      { key: "ctaHref", label: "URL CTA", type: "text", placeholder: "/register atau https://..." },
      { key: "isActive", label: "Aktif", type: "boolean", showInTable: true },
    ],
  },
  {
    key: "workspace-plans",
    title: "Workspace",
    icon: Building2,
    apiPath: "/api/admin/pricing/workspace-plans",
    listKey: "plans",
    fields: [
      { key: "order", label: "Urutan", type: "number", omitWhenEmpty: true, showInTable: true, placeholder: "0" },
      { key: "slug", label: "Slug", type: "text", required: true, showInTable: true, placeholder: "contoh: business" },
      { key: "name", label: "Nama Paket", type: "text", required: true, showInTable: true },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "price", label: "Harga Bulanan (IDR)", type: "number", required: true, showInTable: true, formatValue: formatPriceIdr },
      {
        key: "yearlyPrice",
        label: "Harga Tahunan (IDR)",
        type: "number",
        showInTable: true,
        formatValue: formatYearlyIdr,
        placeholder: "Kosongkan untuk otomatis 10× bulanan",
      },
      { key: "maxContentTypes", label: "Maks Content Type", type: "number", required: true },
      { key: "maxContentEntries", label: "Maks Entri Konten", type: "number", required: true, showInTable: true },
      { key: "maxTeamMembers", label: "Maks Anggota Tim", type: "number", required: true, showInTable: true },
      { key: "maxStorageMb", label: "Maks Storage (MB)", type: "number", required: true },
      { key: "maxApiCalls", label: "Maks API Calls/bulan", type: "number", required: true },
      { key: "fairUseBandwidthGb", label: "Fair-Use Bandwidth (GB)", type: "number" },
      { key: "features", label: "Fitur (satu per baris)", type: "features" },
      { key: "isActive", label: "Aktif", type: "boolean", showInTable: true },
    ],
  },
  {
    key: "ai-credit-packs",
    title: "Kredit AI",
    icon: Sparkles,
    apiPath: "/api/admin/pricing/ai-credit-packs",
    listKey: "packs",
    fields: [
      { key: "order", label: "Urutan", type: "number", omitWhenEmpty: true, showInTable: true, placeholder: "0" },
      { key: "slug", label: "Slug", type: "text", required: true, showInTable: true, placeholder: "contoh: starter_50" },
      { key: "name", label: "Nama Paket", type: "text", required: true, showInTable: true },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "credits", label: "Jumlah Kredit", type: "number", required: true, showInTable: true },
      { key: "priceUsd", label: "Harga (USD)", type: "decimal", required: true, showInTable: true, formatValue: (v) => (v !== null && v !== undefined ? `$${Number(v)}` : "-") },
      { key: "price", label: "Harga (IDR)", type: "number", required: true, showInTable: true, formatValue: formatPriceIdr },
      { key: "badge", label: "Badge", type: "text", placeholder: "Hemat 20%" },
      { key: "features", label: "Fitur (satu per baris)", type: "features" },
      { key: "isActive", label: "Aktif", type: "boolean", showInTable: true },
    ],
  },
  {
    key: "addons",
    title: "Addons",
    icon: Puzzle,
    apiPath: "/api/admin/pricing/addons",
    listKey: "addons",
    fields: [
      { key: "order", label: "Urutan", type: "number", omitWhenEmpty: true, showInTable: true, placeholder: "0" },
      { key: "slug", label: "Slug", type: "text", required: true, showInTable: true },
      { key: "name", label: "Nama", type: "text", required: true, showInTable: true },
      { key: "description", label: "Deskripsi", type: "textarea" },
      { key: "icon", label: "Icon (nama Lucide)", type: "text", placeholder: "HardDrive" },
      { key: "price", label: "Harga (IDR)", type: "number", showInTable: true, formatValue: formatAddonPrice },
      { key: "priceLabel", label: "Label Harga (opsional jika harga custom)", type: "text", placeholder: "Hubungi Sales" },
      { key: "unit", label: "Unit", type: "text", placeholder: "/bulan atau sekali bayar" },
      { key: "featureKey", label: "Feature Key", type: "text" },
      { key: "checkoutAlias", label: "Checkout Alias (plan slug)", type: "text", placeholder: "contoh: storage_10gb" },
      { key: "yearlyPrice", label: "Harga Tahunan (IDR)", type: "number", formatValue: formatYearlyIdr },
      { key: "isTopup", label: "Top-up (kuota bertambah)", type: "boolean", showInTable: true },
      { key: "quotaType", label: "Tipe Kuota", type: "text", placeholder: "storage / bandwidth / api" },
      { key: "amountUnits", label: "Jumlah Unit (bytes)", type: "number", placeholder: "Gunakan tombol bantu MB/GB/TB di bawah" },
      { key: "billingPeriod", label: "Periode Billing", type: "text", placeholder: "monthly / one_time" },
      { key: "features", label: "Fitur (satu per baris)", type: "features" },
      { key: "isActive", label: "Aktif", type: "boolean", showInTable: true },
    ],
  },
]

function emptyFormFromFields(fields: FieldDef[]) {
  const form: Record<string, any> = {}
  for (const f of fields) {
    if (f.type === "boolean") form[f.key] = f.key === "isActive"
    else if (f.type === "features") form[f.key] = ""
    else form[f.key] = ""
  }
  return form
}

function itemToForm(item: Record<string, any>, fields: FieldDef[]) {
  const form: Record<string, any> = {}
  for (const f of fields) {
    const v = item[f.key]
    if (f.type === "features") form[f.key] = Array.isArray(v) ? v.join("\n") : ""
    else if (f.type === "boolean") form[f.key] = Boolean(v)
    else form[f.key] = v ?? ""
  }
  return form
}

function formToPayload(form: Record<string, any>, fields: FieldDef[]) {
  const payload: Record<string, unknown> = {}
  for (const f of fields) {
    const v = form[f.key]
    if (f.type === "number" || f.type === "decimal") {
      if (v === "" || v === null || v === undefined) {
        if (!f.omitWhenEmpty) payload[f.key] = null
      } else {
        const num = Number(v)
        payload[f.key] = Number.isFinite(num) ? num : NaN
      }
    } else if (f.type === "boolean") {
      payload[f.key] = Boolean(v)
    } else if (f.type === "features") {
      payload[f.key] = String(v || "")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
    } else {
      const str = typeof v === "string" ? v.trim() : v
      if (str === "" || str === undefined) {
        if (!f.omitWhenEmpty) payload[f.key] = null
      } else {
        payload[f.key] = str
      }
    }
  }
  return payload
}

async function safeParseJson(res: Response): Promise<any> {
  try {
    return await res.json()
  } catch {
    return null
  }
}

interface CategoryManagerProps {
  config: CategoryConfig
  canEdit: boolean
  items: any[] | undefined
  loading: boolean
  error?: string | null
  onReload: () => Promise<void>
}

function CategoryManager({ config, canEdit, items = [], loading, error, onReload }: CategoryManagerProps) {
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<Record<string, any>>(() => emptyFormFromFields(config.fields))
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const [isSaving, setIsSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  // Quick byte-multiplier helper for Addon.amountUnits
  const [unitQty, setUnitQty] = useState("10")

  const openCreate = () => {
    setEditingId(null)
    setFieldErrors({})
    setForm(emptyFormFromFields(config.fields))
    setIsDialogOpen(true)
  }

  const openEdit = (item: any) => {
    setEditingId(item.id)
    setFieldErrors({})
    setForm(itemToForm(item, config.fields))
    setIsDialogOpen(true)
  }

  const updateField = (key: string, value: any) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setFieldErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const validateClientSide = (): boolean => {
    const errors: Record<string, string[]> = {}
    for (const f of config.fields) {
      const val = form[f.key]
      if (f.required && (val === "" || val === null || val === undefined)) {
        errors[f.key] = [`${f.label} wajib diisi`]
        continue
      }
      if ((f.type === "number" || f.type === "decimal") && val !== "" && val !== null && val !== undefined) {
        const num = Number(val)
        if (!Number.isFinite(num) || num < 0) {
          errors[f.key] = ["Harus berupa angka ≥ 0"]
        } else if (f.type === "number" && !Number.isInteger(num)) {
          errors[f.key] = ["Harus berupa bilangan bulat"]
        }
      }
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return false
    }
    return true
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSaving) return
    if (!validateClientSide()) {
      toast({ variant: "destructive", title: "Periksa Form", description: "Beberapa field wajib diisi dengan nilai yang valid." })
      return
    }

    setIsSaving(true)
    setFieldErrors({})
    try {
      const payload = formToPayload(form, config.fields)
      const url = editingId ? `${config.apiPath}/${editingId}` : config.apiPath
      const method = editingId ? "PATCH" : "POST"
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await safeParseJson(res)
      if (!res.ok) {
        if (data?.details && typeof data.details === "object") {
          setFieldErrors(data.details as Record<string, string[]>)
        }
        throw new Error(data?.error || `Gagal menyimpan (HTTP ${res.status})`)
      }
      toast({ title: editingId ? "Berhasil Diperbarui" : "Berhasil Dibuat" })
      setIsDialogOpen(false)
      await onReload()
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Menyimpan", description: err.message })
    } finally {
      setIsSaving(false)
    }
  }

  const handleQuickToggleActive = async (item: any, nextActive: boolean) => {
    if (!canEdit || togglingId) return
    if (!nextActive) {
      const ok = await confirm({
        title: `Nonaktifkan paket "${item.name}"?`,
        description: "Paket yang dinonaktifkan tidak lagi muncul di halaman harga publik maupun checkout pelanggan baru. Pelanggan aktif saat ini tidak terputus otomatis.",
        confirmLabel: "Nonaktifkan Paket",
        variant: "destructive",
      })
      if (!ok) return
    }
    setTogglingId(item.id)
    try {
      const res = await fetch(`${config.apiPath}/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      })
      const data = await safeParseJson(res)
      if (!res.ok) {
        throw new Error(data?.error || `Gagal mengubah status (HTTP ${res.status})`)
      }
      toast({
        title: nextActive ? "Paket Diaktifkan" : "Paket Dinonaktifkan",
        description: `"${item.name}" sekarang ${nextActive ? "aktif" : "nonaktif"}.`,
      })
      await onReload()
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Mengubah Status", description: err.message })
    } finally {
      setTogglingId(null)
    }
  }

  const handleDelete = async (item: any) => {
    if (deletingId) return
    if (
      !(await confirm({
        title: `Hapus "${item.name}"?`,
        description: "Jika paket ini sudah pernah dipakai pelanggan, penghapusan akan ditolak. Gunakan toggle Aktif untuk menonaktifkan.",
        confirmLabel: "Hapus",
        variant: "destructive",
      }))
    ) {
      return
    }
    setDeletingId(item.id)
    try {
      const res = await fetch(`${config.apiPath}/${item.id}`, { method: "DELETE" })
      const data = await safeParseJson(res)
      if (!res.ok) throw new Error(data?.error || `Gagal menghapus (HTTP ${res.status})`)
      toast({ title: "Berhasil Dihapus" })
      await onReload()
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Menghapus", description: err.message })
    } finally {
      setDeletingId(null)
    }
  }

  const tableFields = useMemo(() => config.fields.filter((f) => f.showInTable), [config.fields])

  // Yearly savings preview in the dialog
  const yearlySavingsInfo = useMemo(() => {
    const monthly = Number(form.price)
    if (!Number.isFinite(monthly) || monthly <= 0) return null
    const rawYearly = form.yearlyPrice
    const effectiveYearly =
      rawYearly === "" || rawYearly === null || rawYearly === undefined ? monthly * 10 : Number(rawYearly)
    if (!Number.isFinite(effectiveYearly) || effectiveYearly <= 0) return null
    const fullYear = monthly * 12
    const savingsPct = Math.round(((fullYear - effectiveYearly) / fullYear) * 100)
    return {
      isAuto: rawYearly === "" || rawYearly === null || rawYearly === undefined,
      effectiveYearly,
      savingsPct,
    }
  }, [form.price, form.yearlyPrice])

  return (
    <Card className="rounded-2xl border-border/80 shadow-xs">
      {confirmDialog}
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div>
          <CardTitle className="text-sm font-bold">{config.title}</CardTitle>
          <CardDescription className="text-xs">{items.length} entri terdaftar</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs rounded-xl gap-1.5"
            onClick={onReload}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canEdit && (
            <Button size="sm" className="h-8 text-xs font-bold rounded-xl gap-1.5" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> Tambah
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        {error && items.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <p className="text-xs font-bold text-destructive">Gagal memuat data {config.title}</p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">{error}</p>
            <Button variant="outline" size="sm" className="h-8 text-xs rounded-xl gap-1.5" onClick={onReload}>
              <RefreshCw className="h-3.5 w-3.5" /> Coba Lagi
            </Button>
          </div>
        ) : loading && items.length === 0 ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-xs text-muted-foreground">Belum ada data.</div>
        ) : (
          <Table>
            <TableHeader className="bg-muted/30">
              <TableRow>
                {tableFields.map((f) => (
                  <TableHead key={f.key} className="text-[10px] font-bold uppercase text-muted-foreground whitespace-nowrap">
                    {f.label}
                  </TableHead>
                ))}
                {canEdit && (
                  <TableHead className="text-right text-[10px] font-bold uppercase text-muted-foreground">
                    Aksi
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody className="text-xs">
              {items.map((item) => (
                <TableRow key={item.id}>
                  {tableFields.map((f) => (
                    <TableCell key={f.key} className="whitespace-nowrap">
                      {f.key === "isActive" && canEdit ? (
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={Boolean(item.isActive)}
                            disabled={togglingId === item.id}
                            onCheckedChange={(checked) => handleQuickToggleActive(item, checked)}
                            aria-label={`Aktifkan ${item.name}`}
                          />
                          <span className="text-[11px] text-muted-foreground">
                            {item.isActive ? "Aktif" : "Nonaktif"}
                          </span>
                        </div>
                      ) : f.type === "boolean" ? (
                        <Badge variant={item[f.key] ? "default" : "outline"} className="text-[10px]">
                          {item[f.key] ? "Ya" : "Tidak"}
                        </Badge>
                      ) : f.formatValue ? (
                        f.formatValue(item[f.key], item)
                      ) : f.key === "slug" ? (
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{String(item[f.key] ?? "-")}</code>
                      ) : (
                        String(item[f.key] ?? "-")
                      )}
                    </TableCell>
                  ))}
                  {canEdit && (
                    <TableCell className="text-right whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={`Edit ${item.name}`}
                        onClick={() => openEdit(item)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                        aria-label={`Hapus ${item.name}`}
                        disabled={deletingId === item.id}
                        onClick={() => handleDelete(item)}
                      >
                        {deletingId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={isDialogOpen} onOpenChange={(open) => { if (!isSaving) setIsDialogOpen(open) }}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold">
              {editingId ? `Edit ${config.title}` : `Tambah ${config.title}`}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Perubahan berlaku langsung ke halaman harga publik dan checkout setelah disimpan.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3 py-2" noValidate>
            {config.fields.map((f) => {
              const fieldId = `pricing-${config.key}-${f.key}`
              const errors = fieldErrors[f.key]
              const hasError = Boolean(errors && errors.length > 0)

              return (
                <div key={f.key} className="space-y-1.5">
                  {f.type !== "boolean" && (
                    <Label htmlFor={fieldId} className="text-[11px] font-bold">
                      {f.label}
                      {f.required && <span className="text-destructive"> *</span>}
                    </Label>
                  )}

                  {f.type === "textarea" || f.type === "features" ? (
                    <Textarea
                      id={fieldId}
                      value={form[f.key] ?? ""}
                      onChange={(e) => updateField(f.key, e.target.value)}
                      className={`text-xs rounded-lg min-h-[70px] ${hasError ? "border-destructive" : ""}`}
                      placeholder={f.placeholder ?? (f.type === "features" ? "Satu fitur per baris" : undefined)}
                      disabled={isSaving}
                    />
                  ) : f.type === "boolean" ? (
                    <div className="flex items-center justify-between rounded-lg border border-border/70 px-3 py-2">
                      <Label htmlFor={fieldId} className="text-[11px] font-bold cursor-pointer">
                        {f.label}
                      </Label>
                      <Switch
                        id={fieldId}
                        checked={Boolean(form[f.key])}
                        onCheckedChange={(checked) => updateField(f.key, checked)}
                        disabled={isSaving}
                      />
                    </div>
                  ) : (
                    <Input
                      id={fieldId}
                      type={f.type === "number" || f.type === "decimal" ? "number" : "text"}
                      min={f.type === "number" || f.type === "decimal" ? 0 : undefined}
                      step={f.type === "decimal" ? "0.01" : f.type === "number" ? "1" : undefined}
                      value={form[f.key] ?? ""}
                      onChange={(e) => updateField(f.key, e.target.value)}
                      placeholder={f.placeholder}
                      className={`h-9 text-xs rounded-lg ${hasError ? "border-destructive" : ""} ${editingId && f.key === "slug" ? "bg-muted/60 font-mono opacity-80" : ""}`}
                      disabled={isSaving || (Boolean(editingId) && f.key === "slug")}
                      required={f.required}
                    />
                  )}
                  {editingId && f.key === "slug" && (
                    <p className="text-[10px] text-muted-foreground">
                      Slug dikunci pada paket yang sudah ada agar referensi langganan &amp; checkout tetap konsisten.
                    </p>
                  )}

                  {f.key === "yearlyPrice" && yearlySavingsInfo && (
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Info className="h-3 w-3 shrink-0 text-primary" />
                      {yearlySavingsInfo.isAuto
                        ? `Otomatis 10× bulanan = ${formatRupiah(yearlySavingsInfo.effectiveYearly)}/tahun (hemat ${yearlySavingsInfo.savingsPct}%)`
                        : `Preview tahunan: ${formatRupiah(yearlySavingsInfo.effectiveYearly)}/tahun (${yearlySavingsInfo.savingsPct >= 0 ? `hemat ${yearlySavingsInfo.savingsPct}%` : `lebih mahal ${Math.abs(yearlySavingsInfo.savingsPct)}%`} vs 12× bulanan)`}
                    </p>
                  )}

                  {f.key === "amountUnits" && (
                    <div className="rounded-lg border border-border/60 bg-muted/30 p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-semibold text-muted-foreground">Konversi cepat:</span>
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          value={unitQty}
                          onChange={(e) => setUnitQty(e.target.value)}
                          className="h-6 w-16 text-[11px] px-2 rounded-md bg-background"
                          aria-label="Jumlah kapasitas"
                        />
                        {(
                          [
                            { label: "MB", mult: 1024 ** 2 },
                            { label: "GB", mult: 1024 ** 3 },
                            { label: "TB", mult: 1024 ** 4 },
                          ] as const
                        ).map((u) => (
                          <Button
                            key={u.label}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-[10px] rounded-md"
                            onClick={() => {
                              const qty = Math.max(1, Math.floor(Number(unitQty) || 1))
                              updateField("amountUnits", String(qty * u.mult))
                            }}
                          >
                            × {u.label}
                          </Button>
                        ))}
                      </div>
                      {formatBytesHuman(form.amountUnits) && (
                        <p className="text-[11px] font-mono text-foreground">
                          ≈ {formatBytesHuman(form.amountUnits)}
                        </p>
                      )}
                    </div>
                  )}

                  {hasError && (
                    <p className="text-[11px] font-medium text-destructive">{errors.join(", ")}</p>
                  )}
                </div>
              )
            })}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg"
                onClick={() => setIsDialogOpen(false)}
                disabled={isSaving}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" className="rounded-lg gap-1.5" disabled={isSaving}>
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export default function AdminPricingPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()

  const role = session?.user?.role
  const isAuthorized = role === "super_admin" || role === "employee" || role === "finance"
  const canEdit = role === "super_admin" || role === "finance"

  const [activeTab, setActiveTab] = useState(CATEGORIES[0].key)
  const [cache, setCache] = useState<Record<string, any[]>>({})
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({})
  const [errorMap, setErrorMap] = useState<Record<string, string | null>>({})
  const attemptedKeysRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/auth/login")
    } else if (status === "authenticated" && !isAuthorized) {
      router.replace("/dashboard")
    }
  }, [status, isAuthorized, router])

  const loadCategory = useCallback(
    async (config: CategoryConfig) => {
      attemptedKeysRef.current.add(config.key)
      setLoadingMap((prev) => ({ ...prev, [config.key]: true }))
      setErrorMap((prev) => ({ ...prev, [config.key]: null }))
      try {
        const res = await fetch(config.apiPath)
        const data = await safeParseJson(res)
        if (!res.ok) throw new Error(data?.error || `Gagal memuat data (HTTP ${res.status})`)
        setCache((prev) => ({ ...prev, [config.key]: data?.[config.listKey] || [] }))
      } catch (err: any) {
        const msg = err?.message || "Gagal memuat data"
        setErrorMap((prev) => ({ ...prev, [config.key]: msg }))
        toast({ variant: "destructive", title: "Gagal Memuat", description: msg })
      } finally {
        setLoadingMap((prev) => ({ ...prev, [config.key]: false }))
      }
    },
    [toast],
  )

  // Load active tab lazily only once until manually refreshed — prevents infinite retry/toast spam on error
  useEffect(() => {
    if (status !== "authenticated" || !isAuthorized) return
    const cfg = CATEGORIES.find((c) => c.key === activeTab)
    if (!cfg) return
    if (!attemptedKeysRef.current.has(cfg.key)) {
      loadCategory(cfg)
    }
  }, [activeTab, status, isAuthorized, loadCategory])

  if (status === "loading" || (status === "authenticated" && !isAuthorized)) {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center flex-col w-full bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 w-full max-w-6xl mx-auto space-y-6">
      <div className="border-b border-border/70 pb-5">
        <h1 className="text-xl font-black text-foreground">Pricing &amp; Plans</h1>
        <p className="text-xs text-muted-foreground mt-1">
          Kelola harga akun, workspace, paket kredit AI, dan addon secara langsung — sumber kebenaran tunggal yang dipakai checkout, halaman harga publik, dan dashboard.
          {!canEdit && " Role Anda (Staf Internal) hanya bisa melihat — perubahan harga hanya bisa dilakukan Bendahara atau Super Admin."}
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex-wrap h-auto">
          {CATEGORIES.map((c) => (
            <TabsTrigger key={c.key} value={c.key} className="text-xs font-bold gap-1.5">
              <c.icon className="h-3.5 w-3.5" /> {c.title}
              {cache[c.key] && (
                <Badge variant="secondary" className="ml-1 text-[10px] h-4 px-1.5">
                  {cache[c.key].length}
                </Badge>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        {CATEGORIES.map((c) => (
          <TabsContent key={c.key} value={c.key} className="pt-4">
            <CategoryManager
              config={c}
              canEdit={canEdit}
              items={cache[c.key]}
              loading={Boolean(loadingMap[c.key])}
              error={errorMap[c.key]}
              onReload={() => loadCategory(c)}
            />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
