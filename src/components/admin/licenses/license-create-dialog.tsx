"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import { Field } from "@/components/admin/proposals/proposal-fields"
import {
  formatStorageGb,
  formatWorkspaceQuota,
  LICENSE_PACKAGES,
  LICENSE_TYPE_LABELS,
  PACKAGE_DAYS,
  type LicensePackageKey,
} from "@/lib/license-packages"
import { rupiah } from "@/lib/proposal-document"
import { errorMessage, requestJson } from "./types"

const DURATIONS = [14, 30, 90, 365, 730]
const EMPTY = {
  customerName: "",
  customerEmail: "",
  organization: "",
  package: "100",
  type: "enterprise",
  days: String(PACKAGE_DAYS),
  maxWorkspaces: "",
  storageGb: "",
  aiCredits: "",
  maxInstances: "1",
  priceIdr: "",
}
const numberOrNull = (value: string) => (value.trim() ? Number(value) : null)

export function LicenseCreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (licenseKey: string) => void
}) {
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const set = (key: keyof typeof EMPTY, value: string) => setForm((prev) => ({ ...prev, [key]: value }))

  const custom = form.package === "custom"
  const days = custom ? Number(form.days) : PACKAGE_DAYS
  const quota = custom
    ? {
        maxWorkspaces: numberOrNull(form.maxWorkspaces),
        storageGb: numberOrNull(form.storageGb),
        aiCredits: numberOrNull(form.aiCredits),
        priceIdr: numberOrNull(form.priceIdr),
      }
    : LICENSE_PACKAGES[form.package as LicensePackageKey]

  const handleSubmit = async () => {
    const ok = await confirm({
      title: `Terbitkan lisensi untuk ${form.customerName.trim()}?`,
      description: `Berlaku ${days} hari mulai hari ini${
        quota.priceIdr ? `, nilai kontrak ${rupiah(quota.priceIdr)}` : ", tanpa biaya"
      }. Kunci langsung dapat dipakai setelah terbit.`,
      confirmLabel: "Terbitkan",
    })
    if (!ok) return
    setSaving(true)
    try {
      const data = await requestJson("/api/admin/license/generate", "POST", {
        customerName: form.customerName.trim(),
        customerEmail: form.customerEmail.trim() || null,
        organization: form.organization.trim() || null,
        type: custom ? form.type : "enterprise",
        maxWorkspaces: quota.maxWorkspaces,
        storageGb: quota.storageGb,
        aiCredits: quota.aiCredits,
        priceIdr: quota.priceIdr,
        maxInstances: custom ? Number(form.maxInstances) || 1 : 1,
        expiresAt: new Date(Date.now() + days * 86_400_000).toISOString(),
      })
      onCreated(data.licenseKey)
      onClose()
    } catch (error) {
      toast({ variant: "destructive", title: "Lisensi Gagal Diterbitkan", description: errorMessage(error) })
    } finally {
      setSaving(false)
    }
  }

  const number = (key: keyof typeof EMPTY, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input type="number" min={0} value={form[key]} onChange={(e) => set(key, e.target.value)} disabled={saving} />
    </Field>
  )

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      {confirmDialog}
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Terbitkan lisensi</DialogTitle>
          <DialogDescription>
            Terbitkan setelah pelanggan menyetujui penawaran. Untuk tahap penawaran, gunakan halaman Penawaran.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nama pelanggan atau narahubung">
            <Input value={form.customerName} onChange={(e) => set("customerName", e.target.value)} disabled={saving} />
          </Field>
          <Field label="Email (opsional)">
            <Input
              type="email"
              value={form.customerEmail}
              onChange={(e) => set("customerEmail", e.target.value)}
              disabled={saving}
            />
          </Field>
          <Field label="Instansi atau usaha (opsional)" hint="Kosongkan untuk perorangan." className="sm:col-span-2">
            <Input value={form.organization} onChange={(e) => set("organization", e.target.value)} disabled={saving} />
          </Field>
          <Field label="Paket" className="sm:col-span-2">
            <Select value={form.package} onValueChange={(v) => set("package", v)} disabled={saving}>
              <SelectTrigger className="w-full font-normal">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(LICENSE_PACKAGES).map(([key, pkg]) => (
                  <SelectItem key={key} value={key}>
                    {pkg.label}, {rupiah(pkg.priceIdr)} per tahun
                  </SelectItem>
                ))}
                <SelectItem value="custom">Atur sendiri (termasuk uji coba dan mitra)</SelectItem>
              </SelectContent>
            </Select>
          </Field>

          {custom ? (
            <>
              <Field label="Jenis lisensi" hint="Database khusus hanya dibuat untuk jenis Enterprise.">
                <Select value={form.type} onValueChange={(v) => set("type", v)} disabled={saving}>
                  <SelectTrigger className="w-full font-normal">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(LICENSE_TYPE_LABELS).map(([key, label]) => (
                      <SelectItem key={key} value={key}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Masa berlaku">
                <Select value={form.days} onValueChange={(v) => set("days", v)} disabled={saving}>
                  <SelectTrigger className="w-full font-normal">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DURATIONS.map((value) => (
                      <SelectItem key={value} value={String(value)}>
                        {value} hari
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {number("maxWorkspaces", "Jumlah workspace", "999999 berarti tanpa batas. Kosong: mengikuti paket akun.")}
              {number("storageGb", "Penyimpanan (GB)", "Kosong: mengikuti paket akun.")}
              {number("aiCredits", "Kredit AI", "Kosong: mengikuti paket akun.")}
              {number("maxInstances", "Jumlah akun")}
              {number("priceIdr", "Nilai kontrak (Rp)", "Kosongkan bila tanpa biaya.")}
            </>
          ) : (
            <p className="text-sm text-muted-foreground sm:col-span-2">
              {formatWorkspaceQuota(quota.maxWorkspaces ?? 0)}, penyimpanan {formatStorageGb(quota.storageGb ?? 0)},{" "}
              {(quota.aiCredits ?? 0).toLocaleString("id-ID")} kredit AI, 1 akun, {PACKAGE_DAYS} hari.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !form.customerName.trim()}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Terbitkan lisensi
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
