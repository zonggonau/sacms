"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Lock,
  Plus,
  Trash2,
  Save,
  Loader2,
  Eye,
  EyeOff,
  Variable,
  ClipboardPaste,
  ShieldAlert,
  Rocket,
  Globe,
} from "lucide-react"
import { toast } from "sonner"

const ENV_SECRET_MASK = "••••••••"

interface CustomVarRow {
  id: string
  key: string
  value: string
  isSecret?: boolean
  hasValue?: boolean
}

export function EnvironmentView({
  tenantSlug,
  onCountChange,
  onNavigateHosting,
}: {
  tenantSlug: string
  onCountChange?: (count: number) => void
  onNavigateHosting?: () => void
}) {
  const nextId = useRef(1)
  const makeId = () => `env-row-${nextId.current++}`

  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)
  const [saving, setSaving] = useState(false)
  const [systemVars, setSystemVars] = useState<{ key: string; note: string }[]>([])
  const [vars, setVars] = useState<CustomVarRow[]>([])
  const [reveal, setReveal] = useState<Record<string, boolean>>({})
  const [editingSecret, setEditingSecret] = useState<Record<string, boolean>>({})
  const [dirty, setDirty] = useState(false)
  const [needsRedeploy, setNeedsRedeploy] = useState(false)

  // Bulk .env paste modal
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState("")

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/environment`)
      if (res.status === 403) {
        setForbidden(true)
        return
      }
      if (res.ok) {
        const data = await res.json()
        setSystemVars(data.systemVars || [])
        const rows: CustomVarRow[] = (data.customVars || []).map(
          (v: { key: string; value: string; isSecret?: boolean; hasValue?: boolean }) => ({
            id: makeId(),
            key: v.key,
            value: v.value,
            isSecret: v.isSecret ?? !v.key.startsWith("NEXT_PUBLIC_"),
            hasValue: v.hasValue ?? Boolean(v.value),
          }),
        )
        setVars(rows)
        setReveal({})
        setEditingSecret({})
        onCountChange?.(rows.length)
        setDirty(false)
      } else {
        toast.error("Gagal memuat environment variables")
      }
    } catch {
      toast.error("Kesalahan jaringan saat memuat environment")
    } finally {
      setLoading(false)
    }
  }, [tenantSlug, onCountChange])

  useEffect(() => {
    load()
  }, [load])

  const systemKeySet = new Set(systemVars.map((s) => s.key))

  const update = (rowId: string, patch: Partial<CustomVarRow>) => {
    setVars((prev) =>
      prev.map((v) => {
        if (v.id !== rowId) return v
        const merged = { ...v, ...patch }
        if (patch.key !== undefined) {
          merged.isSecret = !patch.key.startsWith("NEXT_PUBLIC_")
        }
        return merged
      }),
    )
    setDirty(true)
  }

  const addRow = () => {
    setVars((prev) => [...prev, { id: makeId(), key: "", value: "", isSecret: true, hasValue: false }])
    setDirty(true)
  }

  const removeRow = (rowId: string) => {
    setVars((prev) => prev.filter((v) => v.id !== rowId))
    setReveal((prev) => {
      const next = { ...prev }
      delete next[rowId]
      return next
    })
    setDirty(true)
  }

  const handleBulkImport = () => {
    const lines = pasteText.split(/\r?\n/)
    const parsed: Array<{ key: string; value: string }> = []
    let skippedSystem = 0
    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line || line.startsWith("#")) continue
      const eq = line.indexOf("=")
      if (eq <= 0) continue
      const key = line.slice(0, eq).replace(/^export\s+/i, "").trim().toUpperCase()
      let value = line.slice(eq + 1).trim()
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1)
      }
      if (!/^[A-Z_][A-Z0-9_]*$/.test(key)) continue
      if (systemKeySet.has(key)) {
        skippedSystem++
        continue
      }
      parsed.push({ key, value })
    }
    if (parsed.length === 0) {
      toast.error("Tidak ditemukan pasangan KEY=VALUE yang valid.")
      return
    }

    setVars((prev) => {
      const map = new Map(prev.map((r) => [r.key, r]))
      for (const item of parsed) {
        const existing = map.get(item.key)
        if (existing) {
          map.set(item.key, { ...existing, value: item.value, hasValue: Boolean(item.value) })
        } else {
          map.set(item.key, {
            id: makeId(),
            key: item.key,
            value: item.value,
            isSecret: !item.key.startsWith("NEXT_PUBLIC_"),
            hasValue: Boolean(item.value),
          })
        }
      }
      return [...map.values()]
    })
    setDirty(true)
    setPasteOpen(false)
    setPasteText("")
    toast.success(
      `${parsed.length} variabel berhasil dimuat${skippedSystem > 0 ? ` (${skippedSystem} variabel sistem dilewati)` : ""}. Klik Simpan untuk menerapkan.`,
    )
  }

  const save = async () => {
    const cleaned = vars.map((v) => ({ key: v.key.trim(), value: v.value })).filter((v) => v.key)
    const bad = cleaned.find((v) => !/^[A-Z_][A-Z0-9_]*$/.test(v.key))
    if (bad) {
      toast.error(`Nama variabel tidak valid: "${bad.key}". Gunakan HURUF_BESAR dan _.`)
      return
    }
    const reserved = cleaned.find((v) => systemKeySet.has(v.key))
    if (reserved) {
      toast.error(`"${reserved.key}" adalah variabel sistem dan tidak bisa ditimpa.`)
      return
    }
    const seen = new Set<string>()
    for (const v of cleaned) {
      if (seen.has(v.key)) {
        toast.error(`Variabel duplikat ditemukan: "${v.key}". Hapus salah satunya sebelum menyimpan.`)
        return
      }
      seen.add(v.key)
    }

    setSaving(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/environment`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vars: cleaned }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success("Environment variables disimpan. Redeploy situs agar perubahan diterapkan.")
        const rows: CustomVarRow[] = (data.customVars || cleaned).map(
          (v: { key: string; value: string; isSecret?: boolean; hasValue?: boolean }) => ({
            id: makeId(),
            key: v.key,
            value: v.value,
            isSecret: v.isSecret ?? !v.key.startsWith("NEXT_PUBLIC_"),
            hasValue: v.hasValue ?? Boolean(v.value),
          }),
        )
        setVars(rows)
        setReveal({})
        setEditingSecret({})
        onCountChange?.(rows.length)
        setDirty(false)
        setNeedsRedeploy(true)
      } else {
        toast.error(data.error || "Gagal menyimpan")
      }
    } catch {
      toast.error("Kesalahan jaringan saat menyimpan")
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
    )
  }

  if (forbidden) {
    return (
      <Card className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6">
        <div className="flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-foreground">Akses Environment Variables Dibatasi</h3>
            <p className="text-xs text-muted-foreground">
              Anda memerlukan izin <strong>Pengaturan Workspace (settings.update)</strong> untuk melihat dan mengelola environment variables frontend. Hubungi pemilik atau admin workspace.
            </p>
          </div>
        </div>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {needsRedeploy && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">
            Environment variables berhasil diperbarui. Perubahan baru aktif setelah Anda melakukan <strong>Redeploy Production</strong>.
          </p>
          {onNavigateHosting && (
            <Button
              size="sm"
              variant="outline"
              onClick={onNavigateHosting}
              className="rounded-xl h-8 text-xs font-bold border-amber-500/40 bg-background shrink-0 cursor-pointer"
            >
              <Rocket className="h-3.5 w-3.5 mr-1.5 text-primary" />
              Buka Hosting untuk Redeploy
            </Button>
          )}
        </div>
      )}

      <Card className="rounded-2xl border border-border/80 shadow-xs">
        <CardHeader className="p-5 pb-3">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Lock className="h-4 w-4 text-muted-foreground" /> Variabel Sistem
          </CardTitle>
          <CardDescription className="text-xs">
            Di-inject otomatis ke build setiap kali situs di-deploy. Tidak bisa diubah di sini.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-5 pt-2 space-y-2">
          {systemVars.map((v) => (
            <div key={v.key} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/40 border">
              <code className="text-[11px] font-mono font-bold text-foreground">{v.key}</code>
              <span className="text-[11px] text-muted-foreground text-right">{v.note}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="rounded-2xl border border-border/80 shadow-xs">
        <CardHeader className="p-5 pb-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Variable className="h-4 w-4 text-primary" /> Variabel Kustom ({vars.length}/50)
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Untuk <strong>frontend</strong> saja (mis. API key pihak ketiga). Nilai variabel <strong>Secret</strong> (non-<code className="font-mono">NEXT_PUBLIC_</code>) disamarkan permanen setelah disimpan — ketik nilai baru hanya jika ingin menggantinya.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPasteOpen(true)}
              className="rounded-xl h-9 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <ClipboardPaste className="h-3.5 w-3.5" /> Tempel .env
            </Button>
            <Button
              size="sm"
              onClick={save}
              disabled={saving || !dirty}
              className="rounded-xl h-9 text-xs font-bold gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Simpan
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-5 pt-2 space-y-2.5">
          {vars.length === 0 && (
            <p className="text-xs text-muted-foreground py-4 text-center">
              Belum ada variabel kustom. Tambah baris atau klik <strong>Tempel .env</strong> untuk impor cepat.
            </p>
          )}
          {vars.map((v) => {
            const isPublic = v.key.startsWith("NEXT_PUBLIC_")
            const isMaskedStored = !isPublic && v.value === ENV_SECRET_MASK && !editingSecret[v.id]
            return (
              <div key={v.id} className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex items-center gap-1.5 sm:w-2/5">
                  <Input
                    aria-label="Nama variabel environment"
                    value={v.key}
                    onChange={(e) => update(v.id, { key: e.target.value.toUpperCase() })}
                    placeholder="NAMA_VARIABEL"
                    className="h-9 text-xs rounded-lg font-mono flex-1"
                  />
                  {v.key.trim() && (
                    <Badge
                      variant="outline"
                      className={
                        isPublic
                          ? "text-[9px] font-bold shrink-0 border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400"
                          : "text-[9px] font-bold shrink-0 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                      }
                    >
                      {isPublic ? (
                        <>
                          <Globe className="h-2.5 w-2.5 mr-0.5" /> Public
                        </>
                      ) : (
                        <>
                          <Lock className="h-2.5 w-2.5 mr-0.5" /> Secret
                        </>
                      )}
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-1">
                  {isMaskedStored ? (
                    <div className="flex items-center justify-between gap-2 flex-1 h-9 px-3 rounded-lg border border-border/80 bg-muted/30">
                      <span className="text-xs font-mono text-muted-foreground tracking-widest">
                        {ENV_SECRET_MASK} <span className="font-sans tracking-normal text-[11px] ml-1">(tersimpan aman)</span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingSecret((prev) => ({ ...prev, [v.id]: true }))
                          setVars((prev) => prev.map((row) => (row.id === v.id ? { ...row, value: "" } : row)))
                        }}
                        className="h-6 px-2 text-[11px] font-semibold text-primary hover:bg-primary/10 rounded-md cursor-pointer"
                      >
                        Ubah
                      </Button>
                    </div>
                  ) : (
                    <div className="relative flex-1">
                      <Input
                        aria-label={`Nilai variabel ${v.key || "baru"}`}
                        value={v.value}
                        type={isPublic || reveal[v.id] ? "text" : "password"}
                        onBlur={() => {
                          if (!isPublic && editingSecret[v.id] && v.value === "" && v.hasValue) {
                            setEditingSecret((prev) => {
                              const next = { ...prev }
                              delete next[v.id]
                              return next
                            })
                            setVars((prev) =>
                              prev.map((row) => (row.id === v.id ? { ...row, value: ENV_SECRET_MASK } : row)),
                            )
                          }
                        }}
                        onChange={(e) => update(v.id, { value: e.target.value })}
                        placeholder="Masukkan nilai..."
                        className="h-9 text-xs rounded-lg font-mono pr-9"
                      />
                      {!isPublic && (
                        <button
                          type="button"
                          aria-label={reveal[v.id] ? "Sembunyikan nilai" : "Tampilkan nilai"}
                          onClick={() => setReveal((r) => ({ ...r, [v.id]: !r[v.id] }))}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                          title={reveal[v.id] ? "Sembunyikan" : "Tampilkan"}
                        >
                          {reveal[v.id] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      )}
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={`Hapus variabel ${v.key || ""}`}
                    className="h-9 w-9 rounded-lg shrink-0 cursor-pointer"
                    onClick={() => removeRow(v.id)}
                    title="Hapus variabel"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                  </Button>
                </div>
              </div>
            )
          })}
          <Button variant="outline" size="sm" onClick={addRow} className="h-8 text-xs font-bold gap-1.5 mt-1 cursor-pointer">
            <Plus className="h-3.5 w-3.5" /> Tambah Variabel
          </Button>
        </CardContent>
      </Card>

      {/* Bulk .env Paste Dialog */}
      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent className="rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <ClipboardPaste className="h-4 w-4 text-primary" /> Impor Massal dari .env
            </DialogTitle>
            <DialogDescription className="text-xs">
              Tempel isi file <code className="font-mono">.env</code> Anda (satu <code className="font-mono">KEY=VALUE</code> per baris). Baris komentar <code className="font-mono">#</code> dan variabel sistem otomatis dilewati.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={7}
            placeholder={"NEXT_PUBLIC_SITE_URL=https://domain.com\nMIDTRANS_SERVER_KEY=SB-Mid-server-xxx"}
            className="font-mono text-xs rounded-xl"
          />
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPasteOpen(false)} className="rounded-xl text-xs cursor-pointer">
              Batal
            </Button>
            <Button size="sm" onClick={handleBulkImport} disabled={!pasteText.trim()} className="rounded-xl text-xs font-bold cursor-pointer">
              Muat ke Form
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
