"use client"

import { useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Loader2,
  Save,
  Plus,
  Trash2,
  ExternalLink,
  Newspaper,
  BookOpen,
  Monitor,
  Download,
  Upload,
  FileJson,
  Sparkles,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import {
  getCmsLandingDataAction,
  updateCmsLandingSectionAction,
  updateAllCmsLandingSectionsAction,
} from "@/actions/cms-frontend"
import { CMS_SECTIONS } from "./cms-section-config"
import { CmsFieldInput } from "./cms-field-input"
import { DEFAULT_CMS_LANDING_JSON, buildCompleteLandingJson } from "./default-cms-landing"

type SectionData = Record<string, any>

export default function AdminCmsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<SectionData>({})
  const [activeKey, setActiveKey] = useState(CMS_SECTIONS[0].key)
  const [saving, setSaving] = useState(false)
  const [savingAll, setSavingAll] = useState(false)
  const [dirtySections, setDirtySections] = useState<Set<string>>(() => new Set())
  const importInputRef = useRef<HTMLInputElement>(null)
  const hasUnsavedChanges = dirtySections.size > 0

  const markSectionDirty = (sectionKey: string) => {
    setDirtySections((prev) => {
      if (prev.has(sectionKey)) return prev
      const next = new Set(prev)
      next.add(sectionKey)
      return next
    })
  }

  const isAdmin = session?.user?.role === "super_admin"

  useEffect(() => {
    if (status === "unauthenticated") router.push("/auth/login")
  }, [status, router])

  useEffect(() => {
    if (!isAdmin) {
      if (status === "authenticated") setLoading(false)
      return
    }
    let active = true
    ;(async () => {
      const res = await getCmsLandingDataAction()
      if (!active) return
      if ("error" in res) {
        toast({ variant: "destructive", title: "Gagal", description: res.error })
      } else {
        setData(res.data)
      }
      setLoading(false)
    })()
    return () => {
      active = false
    }
  }, [status, isAdmin, toast])

  useEffect(() => {
    if (!hasUnsavedChanges) return
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [hasUnsavedChanges])

  const activeSection = CMS_SECTIONS.find((s) => s.key === activeKey)!

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await updateCmsLandingSectionAction(activeKey, data[activeKey])
      if ("error" in res && res.error) {
        toast({ variant: "destructive", title: "Gagal Menyimpan", description: res.error })
      } else {
        setDirtySections((prev) => {
          const next = new Set(prev)
          next.delete(activeKey)
          return next
        })
        toast({
          title: "Berhasil",
          description: `Section "${activeSection.label}" tersimpan dan langsung tampil di website.`,
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setSaving(false)
    }
  }

  const updateObjectField = (fieldKey: string, value: unknown) => {
    markSectionDirty(activeKey)
    setData((prev) => ({ ...prev, [activeKey]: { ...prev[activeKey], [fieldKey]: value } }))
  }

  const updateArrayItemField = (index: number, fieldKey: string, value: unknown) => {
    markSectionDirty(activeKey)
    setData((prev) => {
      const items = [...(prev[activeKey] || [])]
      items[index] = { ...items[index], [fieldKey]: value }
      return { ...prev, [activeKey]: items }
    })
  }

  const addArrayItem = () => {
    markSectionDirty(activeKey)
    setData((prev) => ({ ...prev, [activeKey]: [...(prev[activeKey] || []), {}] }))
  }

  const removeArrayItem = (index: number) => {
    markSectionDirty(activeKey)
    setData((prev) => {
      const items = [...(prev[activeKey] || [])]
      items.splice(index, 1)
      return { ...prev, [activeKey]: items }
    })
  }

  const moveArrayItem = (index: number, direction: -1 | 1) => {
    markSectionDirty(activeKey)
    setData((prev) => {
      const items = [...(prev[activeKey] || [])]
      const targetIndex = index + direction
      if (targetIndex < 0 || targetIndex >= items.length) return prev
      const [moved] = items.splice(index, 1)
      items.splice(targetIndex, 0, moved)
      return { ...prev, [activeKey]: items }
    })
  }

  const handleExport = () => {
    const payload = buildCompleteLandingJson(CMS_SECTIONS, data, { fillEmptyFromDefault: true })
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "cms-landing-page.json"
    a.click()
    URL.revokeObjectURL(url)
    toast({
      title: "Export Full JSON Berhasil",
      description: `Seluruh ${CMS_SECTIONS.length} section CMS publik lengkap diekspor ke cms-landing-page.json.`,
    })
  }

  const handleDownloadDefault = () => {
    const payload = buildCompleteLandingJson(CMS_SECTIONS, DEFAULT_CMS_LANDING_JSON, {
      fillEmptyFromDefault: true,
    })
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "sacms-landing-page-default.json"
    a.click()
    URL.revokeObjectURL(url)
    toast({
      title: "Template Default Diunduh",
      description: `File sacms-landing-page-default.json berisi format & data default lengkap untuk ${CMS_SECTIONS.length} component.`,
    })
  }

  const handleFillEmptyFromDefault = async () => {
    const ok = await confirm({
      title: "Isi section kosong dari data default?",
      description: "Field dan section yang masih kosong akan diisi otomatis dengan konten bawaan SaCMS di editor. Data yang sudah terisi tidak ditimpa, dan perubahan baru tayang setelah Anda klik Simpan Semua.",
      confirmLabel: "Isi Default",
    })
    if (!ok) return
    const filled = buildCompleteLandingJson(CMS_SECTIONS, data, { fillEmptyFromDefault: true })
    setData(filled)
    setDirtySections(new Set(CMS_SECTIONS.map((s) => s.key)))
    toast({
      title: "Data Default Dimuat",
      description: "Section & field yang masih kosong telah diisi dari data default. Klik Simpan Semua untuk menerapkannya ke website.",
    })
  }

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)

      if (Array.isArray(parsed) || typeof parsed !== "object" || parsed === null) {
        toast({
          variant: "destructive",
          title: "Format Salah",
          description: "File harus berupa satu object JSON berisi semua section (hasil Export).",
        })
        return
      }

      const updates: SectionData = {}
      const skipped: string[] = []

      for (const s of CMS_SECTIONS) {
        if (!(s.key in parsed)) continue
        const value = parsed[s.key]
        const validShape =
          s.kind === "array"
            ? Array.isArray(value)
            : typeof value === "object" && value !== null && !Array.isArray(value)
        if (!validShape) {
          skipped.push(s.label)
          continue
        }
        updates[s.key] = value
      }

      if (Object.keys(updates).length === 0) {
        toast({
          variant: "destructive",
          title: "Tidak Ada Section Dikenali",
          description: "File tidak berisi key section yang cocok (hero, features, faqs, dst).",
        })
        return
      }

      const count = Object.keys(updates).length
      const ok = await confirm({
        title: `Impor ${count} section dari "${file.name}"?`,
        description: `Data editor pada ${count} section yang cocok akan ditimpa dengan isi berkas JSON ini. Perubahan baru tayang ke publik setelah Anda klik Simpan Semua.`,
        confirmLabel: "Timpa & Impor",
        variant: "destructive",
      })
      if (!ok) return

      setData((prev) => ({ ...prev, ...updates }))
      setDirtySections((prev) => {
        const next = new Set(prev)
        for (const k of Object.keys(updates)) next.add(k)
        return next
      })
      toast({
        title: "Import Berhasil",
        description:
          skipped.length > 0
            ? `${count} section diperbarui dari file. Dilewati (format salah): ${skipped.join(", ")}. Klik Simpan Semua untuk menerapkannya ke website.`
            : `${count} section diperbarui dari file. Klik Simpan Semua untuk menerapkannya ke website.`,
      })
    } catch {
      toast({ variant: "destructive", title: "Gagal Import", description: "File bukan JSON yang valid." })
    }
  }

  const handleSaveAll = async () => {
    setSavingAll(true)
    try {
      const payload: Record<string, unknown> = {}
      for (const s of CMS_SECTIONS) {
        payload[s.key] = data[s.key] ?? (s.kind === "array" ? [] : {})
      }
      const res = await updateAllCmsLandingSectionsAction(payload)
      if ("error" in res && res.error) {
        toast({ variant: "destructive", title: "Gagal Disimpan", description: res.error })
      } else {
        setDirtySections(new Set())
        toast({
          title: "Semua Section Tersimpan",
          description: "Seluruh section tersimpan atomik dan langsung tampil di website.",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setSavingAll(false)
    }
  }

  if (status === "loading" || loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-center text-muted-foreground p-6">
        <p>Akses dibatasi khusus untuk Super Administrator.</p>
      </div>
    )
  }

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] md:h-dvh flex-col bg-background text-foreground overflow-hidden">
      {confirmDialog}
      {/* Top bar */}
      <div className="shrink-0 border-b border-border bg-card px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Button variant="ghost" size="icon" aria-label="Kembali ke Super Admin Hub" className="h-8 w-8 rounded-lg shrink-0" asChild>
            <Link href="/admin"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-black tracking-tight truncate">CMS Frontend</p>
              {hasUnsavedChanges && (
                <Badge variant="outline" className="text-[9px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 rounded-full">
                  {dirtySections.size} Belum Disimpan
                </Badge>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground truncate">Kelola konten halaman publik SaCMS</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button variant="outline" size="sm" asChild className="h-8 rounded-lg text-[11px] font-bold border-border/80">
            <a href="/" target="_blank" rel="noopener noreferrer">
              <Monitor className="h-3.5 w-3.5 mr-1.5" /> Lihat Website
            </a>
          </Button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) handleImportFile(file)
              e.target.value = ""
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => importInputRef.current?.click()}
            className="h-8 rounded-lg text-[11px] font-bold border-border/80"
          >
            <Upload className="h-3.5 w-3.5 mr-1.5" /> Import JSON
          </Button>
          <Button variant="outline" size="sm" onClick={handleFillEmptyFromDefault} className="h-8 rounded-lg text-[11px] font-bold border-border/80">
            <Sparkles className="h-3.5 w-3.5 mr-1.5" /> Isi Default
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownloadDefault} className="h-8 rounded-lg text-[11px] font-bold border-border/80">
            <FileJson className="h-3.5 w-3.5 mr-1.5" /> Default JSON
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport} className="h-8 rounded-lg text-[11px] font-bold border-border/80">
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleSaveAll}
            disabled={savingAll || saving}
            className="h-8 rounded-lg text-[11px] font-bold border-border/80"
          >
            {savingAll ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
            Simpan Semua
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving || savingAll} className="h-8 rounded-lg text-[11px] font-bold">
            {saving ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
            Simpan
          </Button>
        </div>
      </div>

      {/* Mobile section picker (replaces fixed 240px sidebar on < md viewports) */}
      <div className="md:hidden shrink-0 border-b border-border bg-card/60 px-4 py-2 flex items-center gap-2">
        <Select value={activeKey} onValueChange={setActiveKey}>
          <SelectTrigger aria-label="Pilih section CMS" className="h-9 flex-1 text-xs font-semibold rounded-xl bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {CMS_SECTIONS.map((s) => (
              <SelectItem key={s.key} value={s.key} className="text-xs">
                {s.label}{dirtySections.has(s.key) ? " •" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" asChild className="h-9 rounded-xl text-xs shrink-0">
          <Link href="/admin/cms/blog">
            <Newspaper className="h-3.5 w-3.5 mr-1.5" /> Blog
          </Link>
        </Button>
      </div>

      {/* Body: section nav + editor */}
      <div className="flex-1 flex min-h-0">
        <nav className="hidden md:block w-60 shrink-0 border-r border-border bg-card/40 overflow-y-auto py-3 px-2.5 space-y-0.5">
          {CMS_SECTIONS.map((s) => {
            const Icon = s.icon
            const active = s.key === activeKey
            const isDirty = dirtySections.has(s.key)
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setActiveKey(s.key)}
                className={cn(
                  "w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-xl transition-colors text-left cursor-pointer",
                  active ? "bg-primary text-primary-foreground font-bold" : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate flex-1">{s.label}</span>
                {isDirty && (
                  <span
                    aria-label="Belum disimpan"
                    className={cn(
                      "h-2 w-2 rounded-full shrink-0",
                      active ? "bg-primary-foreground" : "bg-amber-500"
                    )}
                  />
                )}
              </button>
            )
          })}

          <div className="pt-2 mt-2 border-t border-border/60 space-y-0.5">
            <Link
              href="/admin/cms/blog"
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-xl transition-colors text-left text-muted-foreground hover:text-foreground hover:bg-muted/60"
            >
              <Newspaper className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate flex-1">Blog</span>
            </Link>
            <a
              href="/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-xl transition-colors text-left text-muted-foreground hover:text-foreground hover:bg-muted/60"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate flex-1">Dokumentasi</span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-50" />
            </a>
          </div>
        </nav>

        <div className="flex-1 overflow-y-auto">
          <div className="max-w-2xl mx-auto p-6 space-y-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black tracking-tight">{activeSection.label}</h2>
                <Badge variant="outline" className="text-[9px] font-bold rounded-full">
                  {activeSection.kind === "array" ? `${(data[activeKey] || []).length} item` : "1 section"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{activeSection.description}</p>
            </div>

            {activeSection.kind === "object" ? (
              <Card className="rounded-2xl border border-border/80 shadow-xs">
                <CardContent className="p-5 space-y-4">
                  {activeSection.fields.map((f) => (
                    <CmsFieldInput
                      key={f.key}
                      field={f}
                      value={data[activeKey]?.[f.key]}
                      onChange={(v) => updateObjectField(f.key, v)}
                    />
                  ))}
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {(data[activeKey] || []).map((item: any, idx: number, list: any[]) => (
                  <Card key={`${activeKey}-${item?.id || item?.slug || idx}`} className="rounded-2xl border border-border/80 shadow-xs">
                    <CardContent className="p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="outline" className="text-[10px] font-bold rounded-full">
                          {activeSection.itemLabelField && item[activeSection.itemLabelField]
                            ? item[activeSection.itemLabelField]
                            : `Item ${idx + 1}`}
                        </Badge>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Pindahkan item ${idx + 1} ke atas`}
                            disabled={idx === 0}
                            onClick={() => moveArrayItem(idx, -1)}
                            className="h-7 w-7 text-muted-foreground hover:text-foreground rounded-lg"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Pindahkan item ${idx + 1} ke bawah`}
                            disabled={idx === list.length - 1}
                            onClick={() => moveArrayItem(idx, 1)}
                            className="h-7 w-7 text-muted-foreground hover:text-foreground rounded-lg"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Hapus item ${idx + 1}`}
                            onClick={() => removeArrayItem(idx)}
                            className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      {activeSection.fields.map((f) => (
                        <CmsFieldInput
                          key={f.key}
                          field={f}
                          value={item[f.key]}
                          onChange={(v) => updateArrayItemField(idx, f.key, v)}
                        />
                      ))}
                    </CardContent>
                  </Card>
                ))}

                <Button
                  variant="outline"
                  onClick={addArrayItem}
                  className="w-full h-10 rounded-xl text-xs font-bold border-dashed border-border"
                >
                  <Plus className="h-3.5 w-3.5 mr-1.5" /> Tambah Item
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
