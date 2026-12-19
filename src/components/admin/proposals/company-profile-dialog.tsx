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
import { useToast } from "@/hooks/use-toast"
import type { CompanyProfile } from "@/lib/proposal-document"
import { Field } from "./proposal-fields"

const FIELDS: { key: keyof CompanyProfile; label: string; hint?: string; wide?: boolean }[] = [
  { key: "legalName", label: "Nama resmi perusahaan", hint: "Sesuai akta atau NIB.", wide: true },
  { key: "address", label: "Alamat", wide: true },
  { key: "city", label: "Kota penerbitan surat" },
  { key: "phone", label: "Telepon" },
  { key: "email", label: "Email" },
  { key: "website", label: "Website" },
  { key: "nib", label: "NIB (opsional)", hint: "Dicetak di lampiran bila diisi." },
  { key: "npwp", label: "NPWP (opsional)", hint: "Dicetak di lampiran bila diisi." },
  { key: "signerName", label: "Nama penanda tangan" },
  { key: "signerTitle", label: "Jabatan penanda tangan" },
]

export function CompanyProfileDialog({
  profile,
  canEdit,
  onClose,
  onSaved,
}: {
  profile: CompanyProfile
  canEdit: boolean
  onClose: () => void
  onSaved: (profile: CompanyProfile) => void
}) {
  const { toast } = useToast()
  const [form, setForm] = useState(profile)
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch("/api/admin/proposals/company-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast({ variant: "destructive", title: "Gagal Menyimpan", description: body.error })
        return
      }
      onSaved(body.profile)
      toast({ title: "Identitas Perusahaan Tersimpan" })
      onClose()
    } catch {
      toast({ variant: "destructive", title: "Gagal Menyimpan", description: "Periksa koneksi, lalu coba lagi." })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Identitas perusahaan</DialogTitle>
          <DialogDescription>
            Dicetak pada kop, tanda tangan, dan lampiran surat. Surat yang sudah terbit tetap memakai data lama.
            {!canEdit && " Hanya super admin yang dapat mengubahnya."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map(({ key, label, hint, wide }) => (
            <Field key={key} label={label} hint={hint} className={wide ? "sm:col-span-2" : undefined}>
              <Input
                value={form[key]}
                onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                disabled={!canEdit || saving}
              />
            </Field>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Tutup
          </Button>
          {canEdit && (
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Simpan
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
