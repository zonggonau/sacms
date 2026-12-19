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
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { ClientTypeSelect, Field } from "./proposal-fields"
import type { Proposal } from "./types"

interface ProposalCreateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (proposal: Proposal) => void
}

const EMPTY = {
  institutionName: "",
  institutionType: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  estimatedValueIdr: "",
  notes: "",
}

export function ProposalCreateDialog({ open, onOpenChange, onCreated }: ProposalCreateDialogProps) {
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const set = (key: keyof typeof EMPTY, value: string) => setForm((prev) => ({ ...prev, [key]: value }))

  const handleSubmit = async () => {
    setSaving(true)
    try {
      const { estimatedValueIdr, ...text } = form
      const filled = Object.entries(text).filter(([, value]) => value.trim())
      const res = await fetch("/api/admin/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...Object.fromEntries(filled),
          ...(estimatedValueIdr ? { estimatedValueIdr: Number(estimatedValueIdr) } : {}),
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast({ variant: "destructive", title: "Gagal Membuat Penawaran", description: body.error })
        return
      }
      onCreated(body.proposal)
      setForm(EMPTY)
      onOpenChange(false)
    } catch {
      toast({ variant: "destructive", title: "Gagal Membuat Penawaran", description: "Periksa koneksi, lalu coba lagi." })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Penawaran baru</DialogTitle>
          <DialogDescription>Isi data klien dulu. Rincian harga dan surat dilengkapi setelah ini.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nama klien" hint="Instansi, usaha, atau perorangan.">
            <Input value={form.institutionName} onChange={(e) => set("institutionName", e.target.value)} disabled={saving} />
          </Field>
          <Field label="Jenis klien">
            <ClientTypeSelect value={form.institutionType} onChange={(v) => set("institutionType", v)} disabled={saving} />
          </Field>
          <Field label="Nama narahubung">
            <Input value={form.contactName} onChange={(e) => set("contactName", e.target.value)} disabled={saving} />
          </Field>
          <Field label="Telepon">
            <Input value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} disabled={saving} />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} disabled={saving} />
          </Field>
          <Field label="Perkiraan nilai (Rp)">
            <Input
              type="number"
              min={0}
              value={form.estimatedValueIdr}
              onChange={(e) => set("estimatedValueIdr", e.target.value)}
              disabled={saving}
            />
          </Field>
          <Field label="Catatan internal" hint="Hanya untuk tim, tidak dicetak di surat." className="sm:col-span-2">
            <Textarea rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} disabled={saving} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Batal
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !form.institutionName.trim()}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
