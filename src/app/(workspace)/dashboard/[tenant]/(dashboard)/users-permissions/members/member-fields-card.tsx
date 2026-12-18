"use client"

import { useState } from "react"
import { ListPlus, Loader2, Plus, Save, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { MemberField, MemberFieldType } from "@/lib/member-fields"
import { toast } from "sonner"

const TYPE_LABELS: Record<MemberFieldType, string> = {
  text: "Teks",
  textarea: "Teks panjang",
  number: "Angka",
  boolean: "Ya / Tidak",
  date: "Tanggal",
  select: "Pilihan",
  email: "Email",
  phone: "Telepon",
  url: "URL",
}

// `key` keeps React rows stable; `optionsText` keeps commas while typing.
type Row = MemberField & { key: number; optionsText: string; autoSlug: boolean }

const toRow = (field: MemberField, key: number): Row => ({ ...field, key, optionsText: field.options?.join(", ") ?? "", autoSlug: false })
const slugify = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[_0-9]+|_+$/g, "").slice(0, 40)

export function MemberFieldsCard({ tenantSlug, initial }: { tenantSlug: string; initial: MemberField[] }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map(toRow))
  const [nextKey, setNextKey] = useState(initial.length)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  const update = (key: number, patch: Partial<Row>) => {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)))
    setDirty(true)
  }

  const add = () => {
    setRows((prev) => [...prev, { key: nextKey, slug: "", name: "", type: "text", required: false, editableBy: "member", optionsText: "", autoSlug: true }])
    setNextKey((k) => k + 1)
    setDirty(true)
  }

  const save = async () => {
    setSaving(true)
    try {
      const memberFields = rows.map(({ slug, name, type, required, editableBy, optionsText }) => ({
        slug,
        name,
        type,
        editableBy,
        // Members cannot fill an admin field, so it cannot be required of them.
        required: editableBy === "member" && required,
        ...(type === "select" ? { options: [...new Set(optionsText.split(",").map((o) => o.trim()).filter(Boolean))] } : {}),
      }))
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberFields }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal menyimpan field")
      setRows((prev) => prev.map((row) => ({ ...row, autoSlug: false })))
      setDirty(false)
      toast.success("Field pengguna disimpan")
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan field")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="text-base flex items-center gap-2">
            <ListPlus className="h-4 w-4 text-primary" /> Field Pengguna
          </CardTitle>
          <CardDescription>
            Data tambahan tiap pengguna, misalnya nomor telepon atau NIK. Setelah ada field di sini, pendaftar hanya bisa mengirim field yang terdaftar.
          </CardDescription>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={add} disabled={rows.length >= 40} className="h-8 text-xs gap-1.5">
          <Plus className="h-3.5 w-3.5" /> Tambah Field
        </Button>
      </CardHeader>
      {(rows.length > 0 || dirty) && (
        <CardContent className="space-y-3">
          {rows.map((row) => (
            <div key={row.key} className="rounded-lg border bg-muted/20 p-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor={`mf-name-${row.key}`} className="text-xs">Nama</Label>
                  <Input
                    id={`mf-name-${row.key}`}
                    value={row.name}
                    placeholder="Nomor Telepon"
                    onChange={(e) => update(row.key, { name: e.target.value, ...(row.autoSlug ? { slug: slugify(e.target.value) } : {}) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`mf-slug-${row.key}`} className="text-xs">Slug</Label>
                  <Input
                    id={`mf-slug-${row.key}`}
                    value={row.slug}
                    placeholder="nomor_telepon"
                    className="font-mono text-xs"
                    onChange={(e) => update(row.key, { slug: e.target.value, autoSlug: false })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`mf-type-${row.key}`} className="text-xs">Tipe</Label>
                  <Select value={row.type} onValueChange={(v) => update(row.key, { type: v as MemberFieldType })}>
                    <SelectTrigger id={`mf-type-${row.key}`} className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(TYPE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`mf-edit-${row.key}`} className="text-xs">Yang mengisi</Label>
                  <Select value={row.editableBy} onValueChange={(v) => update(row.key, { editableBy: v as MemberField["editableBy"] })}>
                    <SelectTrigger id={`mf-edit-${row.key}`} className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">Pengguna &amp; admin</SelectItem>
                      <SelectItem value="admin">Hanya admin</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {row.type === "select" && (
                <div className="space-y-1">
                  <Label htmlFor={`mf-options-${row.key}`} className="text-xs">Opsi (pisahkan dengan koma)</Label>
                  <Input
                    id={`mf-options-${row.key}`}
                    value={row.optionsText}
                    placeholder="Silver, Gold, Platinum"
                    onChange={(e) => update(row.key, { optionsText: e.target.value })}
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                {row.editableBy === "member" ? (
                  <Label className="flex items-center gap-2 text-xs font-normal">
                    <Checkbox checked={row.required} onCheckedChange={(v) => update(row.key, { required: v === true })} />
                    Wajib diisi saat mendaftar
                  </Label>
                ) : (
                  <p className="text-xs text-muted-foreground">Pengguna bisa melihat nilainya di profilnya, tetapi tidak bisa mengubahnya.</p>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs text-destructive hover:text-destructive gap-1"
                  onClick={() => {
                    setRows((prev) => prev.filter((r) => r.key !== row.key))
                    setDirty(true)
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Hapus
                </Button>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">Menghapus field tidak menghapus data yang sudah tersimpan pada pengguna.</p>
            <Button type="button" size="sm" onClick={save} disabled={!dirty || saving} className="gap-1.5">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {saving ? "Menyimpan..." : "Simpan Field"}
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  )
}
