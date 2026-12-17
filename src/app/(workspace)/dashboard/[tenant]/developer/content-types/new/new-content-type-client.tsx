"use client"

import { useState, useEffect, useMemo } from "react"
import { serializeSchemaFieldOptions } from "@/lib/schema-field-serializer"
import { useRouter, useParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { ScrollArea } from "@/components/ui/scroll-area"
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Loader2,
  ArrowLeft,
  Plus,
  Trash2,
  Save,
  Settings2,
  ChevronUp,
  ChevronDown,
  Layers,
  Zap,
} from "lucide-react"
import Link from "next/link"
import { FieldTypeSelector } from "@/components/cms/field-type-selector"
import { FieldConfigModal, Field } from "@/components/cms/field-config-modal"
import { SchemaLockBanner } from "@/components/developer/schema-lock-banner"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { toast } from "@/hooks/use-toast"
import { FIELD_TYPES } from "@/lib/field-types"
import { createContentTypeAction, getContentTypesAction } from "@/actions/content-types"
import { getContentTypeGroupsAction } from "@/actions/content-type-groups"
import { buildGroupTree, flattenGroupTreeForSelect, type FlatContentTypeGroup } from "@/lib/content-type-groups"

const NO_GROUP = "__no_group__"

export default function NewContentTypeClient({
  tenantSlug,
  schemaFinalized = false,
}: {
  tenantSlug: string
  schemaFinalized?: boolean
}) {
  const { status } = useSession()
  const router = useRouter()
  const { confirm, dialog: confirmDialog } = useConfirm()
  
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState("")
  const [slug, setSlug] = useState("")
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false)
  const [description, setDescription] = useState("")
  const [showInCms, setShowInCms] = useState(true)
  const [docxTemplateUrl] = useState("")
  const [fields, setFields] = useState<Field[]>([])
  const [groupId, setGroupId] = useState(NO_GROUP)
  const [groups, setGroups] = useState<FlatContentTypeGroup[]>([])

  const [isTypeSelectorOpen, setIsTypeSelectorOpen] = useState(false)
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false)
  const [editingField, setEditingField] = useState<Field | null>(null)
  const [availableContentTypes, setAvailableContentTypes] = useState<any[]>([])

  const isDirty = Boolean(name.trim() || description.trim() || fields.length > 0)

  useEffect(() => {
    if (status === "unauthenticated") router.push("/login")
  }, [status, router])

  useEffect(() => {
    if (!isDirty || saving) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [isDirty, saving])

  useEffect(() => {
    async function loadContentTypes() {
      try {
        const res = await getContentTypesAction(tenantSlug)
        if ("contentTypes" in res && res.contentTypes) {
          setAvailableContentTypes(res.contentTypes)
        }
      } catch (err) {}
    }
    loadContentTypes()
  }, [tenantSlug])

  useEffect(() => {
    getContentTypeGroupsAction(tenantSlug).then((res) => {
      if (!("error" in res)) setGroups(res.groups)
    })
  }, [tenantSlug])

  const generateFieldSlug = (value: string) => {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")
  }

  const openTypeSelector = () => setIsTypeSelectorOpen(true)

  const selectType = (type: string) => {
    const newField: Field = {
      id: Date.now().toString(),
      name: "",
      slug: "",
      type: type,
      required: false,
      unique: false,
      options: null,
      relationType: "",
      targetModel: "",
      targetSlug: "",
      componentSlug: "",
      repeatable: false,
      autoGenerate: type === "slug",
      sourceField: "",
    }
    setEditingField(newField)
    setIsTypeSelectorOpen(false)
    setIsConfigModalOpen(true)
  }

  const editField = (field: Field) => {
    setEditingField({ ...field })
    setIsConfigModalOpen(true)
  }

  const saveFieldConfig = (fieldOverride?: Field) => {
    const target = fieldOverride ?? editingField
    if (!target?.name || !target?.slug) {
      toast({ variant: "destructive", title: "Data Belum Lengkap", description: "Nama dan Slug field wajib diisi" })
      return
    }

    const exists = fields.find(f => f.id === target.id)
    if (exists) {
      setFields(fields.map(f => f.id === target.id ? target : f))
    } else {
      setFields([...fields, target])
    }
    
    setIsConfigModalOpen(false)
    setEditingField(null)
  }

  const saveBatchFields = (newFields: Field[]) => {
    setFields(prev => {
      const updated = [...prev]
      for (const nf of newFields) {
        const idx = updated.findIndex(f => f.id === nf.id || f.slug === nf.slug)
        if (idx >= 0) {
          updated[idx] = nf
        } else {
          updated.push(nf)
        }
      }
      return updated
    })
    setIsConfigModalOpen(false)
    setEditingField(null)
  }

  const removeField = async (field: Field) => {
    const ok = await confirm({
      title: `Hapus field "${field.name}"?`,
      description: "Field ini akan dihapus dari daftar atribut skema sebelum disimpan.",
      confirmLabel: "Hapus Field",
      variant: "destructive",
    })
    if (!ok) return
    setFields((prev) => prev.filter(f => f.id !== field.id))
  }

  const moveField = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction
    if (nextIndex < 0 || nextIndex >= fields.length) return
    setFields((prev) => {
      const next = [...prev]
      ;[next[index], next[nextIndex]] = [next[nextIndex], next[index]]
      return next
    })
  }

  const toggleFieldShowInCms = (id: string, checked: boolean) => {
    setFields(prev => prev.map(f => {
      if (f.id !== id) return f
      let currentOpts: any = {}
      if (typeof f.options === 'string') {
        try { currentOpts = JSON.parse(f.options) } catch {}
      } else if (typeof f.options === 'object' && f.options !== null) {
        currentOpts = { ...f.options }
      }
      currentOpts.showInCms = checked
      return { ...f, showInCms: checked, options: currentOpts }
    }))
  }

  const serializeFieldOptions = (field: Field) => serializeSchemaFieldOptions(field)

  const handleSaveSchema = async () => {
    if (!name || !slug) {
      toast({ variant: "destructive", title: "Validasi Gagal", description: "Nama dan slug skema wajib diisi" })
      return
    }

    setSaving(true)
    try {
      const res = await createContentTypeAction(tenantSlug, {
        name,
        slug,
        description,
        showInCms,
        docxTemplateUrl: docxTemplateUrl || null,
        groupId: groupId === NO_GROUP ? null : groupId,
        fields: fields.map((f, index) => ({
          name: f.name,
          slug: f.slug,
          type: f.type,
          required: f.required,
          unique: f.unique,
          options: serializeFieldOptions(f),
          relationSlug: f.type === "relation" ? (f.targetSlug || f.relationSlug || null) : null,
          relationType: f.relationType || undefined,
          targetModel: f.targetModel || undefined,
          targetSlug: f.targetSlug || f.relationSlug || undefined,
          componentSlug: f.componentSlug || undefined,
          repeatable: f.repeatable,
          order: index,
        })),
      })

      if (!("error" in res)) {
        toast({ title: "Berhasil", description: "Content type berhasil dibuat" })
        router.push(`/dashboard/${tenantSlug}/developer/content-types`)
      } else {
        toast({ variant: "destructive", title: "Terjadi Kesalahan", description: res.error || "Gagal membuat content type" })
      }
    } catch (error) {
      console.error("Failed to save:", error)
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menyimpan skema" })
    } finally {
      setSaving(false)
    }
  }

  if (status === "loading") return (
    <div className="flex flex-1 flex-col w-full">
<div className="flex-1 flex items-center justify-center flex-col w-full">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    </div>
  )

  return (
    <div className="flex flex-1 flex-col w-full">
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        
        {/* Sticky Header */}
        <div className="bg-card/80 backdrop-blur-md border-b border-border/60 px-4 md:px-6 py-3.5 sticky top-0 z-10 shrink-0">
          <div className="flex items-center justify-between max-w-7xl mx-auto w-full">
            <div className="flex items-center gap-3">
              <Button variant="ghost" size="icon" asChild aria-label="Kembali ke daftar Content Types" className="rounded-xl h-8 w-8 hover:bg-muted/60">
                <Link href={`/dashboard/${tenantSlug}/developer/content-types`}>
                  <ArrowLeft className="h-4 w-4" />
                </Link>
              </Button>
              <div>
                <h1 className="text-base font-black text-foreground">Skema Koleksi Baru</h1>
                <p className="text-muted-foreground text-xs">Definisikan model data dan atribut field.</p>
              </div>
            </div>
            <Button onClick={handleSaveSchema} disabled={saving || schemaFinalized} className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold px-4 h-8 text-xs rounded-xl shadow-xs">
              {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}
              Simpan Skema
            </Button>
          </div>
        </div>

        {/* Main Content */}
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto flex-1 space-y-5">
          <SchemaLockBanner tenantSlug={tenantSlug} isSchemaFinalized={schemaFinalized} entityLabel="Content Type" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Col: Info */}
            <div className="lg:col-span-1 space-y-6">
              <Card className="bg-card text-card-foreground border border-border/80 shadow-xs rounded-2xl overflow-hidden">
                <CardHeader className="p-5 pb-3 border-b border-border/60">
                  <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Identitas Model</CardTitle>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="ct-new-name" className="text-xs font-semibold text-foreground">Nama Tampilan *</Label>
                    <Input
                      id="ct-new-name"
                      value={name}
                      disabled={schemaFinalized}
                      onChange={(e) => {
                        const nextName = e.target.value
                        setName(nextName)
                        if (!slugManuallyEdited) {
                          setSlug(nextName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""))
                        }
                      }}
                      placeholder="Contoh: Artikel Blog"
                      className="bg-background border-border/80 rounded-xl h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ct-new-slug" className="text-xs font-semibold text-foreground">API Slug *</Label>
                    <Input
                      id="ct-new-slug"
                      value={slug}
                      disabled={schemaFinalized}
                      onChange={(e) => {
                        setSlugManuallyEdited(true)
                        setSlug(e.target.value)
                      }}
                      placeholder="artikel-blog"
                      className="bg-background border-border/80 rounded-xl h-9 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ct-new-desc" className="text-xs font-semibold text-foreground">Deskripsi</Label>
                    <Textarea id="ct-new-desc" value={description} disabled={schemaFinalized} onChange={(e) => setDescription(e.target.value)} placeholder="Untuk apa koleksi ini digunakan?" rows={3} className="bg-background border-border/80 rounded-xl text-xs resize-none" />
                  </div>
                  <div className="pt-3 border-t border-border/60 flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label className="text-xs font-semibold cursor-pointer text-foreground" htmlFor="showInCmsNew">Tampilkan di CMS</Label>
                      <p className="text-[11px] text-muted-foreground">Munculkan di menu studio konten /cms</p>
                    </div>
                    <Switch
                      id="showInCmsNew"
                      checked={showInCms}
                      onCheckedChange={setShowInCms}
                    />
                  </div>
                  <div className="space-y-1.5 pt-3 border-t border-border/60">
                    <Label className="text-xs font-semibold text-foreground">Grup</Label>
                    <Select value={groupId} onValueChange={setGroupId}>
                      <SelectTrigger className="h-9 text-xs w-full bg-background border-border/80 rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_GROUP} className="text-xs">Tanpa Grup</SelectItem>
                        {flattenGroupTreeForSelect(buildGroupTree(groups)).map((g) => (
                          <SelectItem key={g.id} value={g.id} className="text-xs">{g.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">Tampilkan koleksi ini di dalam dropdown grup pada sidebar CMS</p>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Right Col: Fields */}
            <div className="lg:col-span-2 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5 text-primary" /> Daftar Atribut ({fields.length})
                </h2>
                <Button variant="outline" size="sm" onClick={openTypeSelector} disabled={schemaFinalized} className="rounded-xl font-bold bg-card border-border/80 h-8 text-xs text-primary hover:bg-primary hover:text-primary-foreground transition-all shadow-xs">
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Tambah Field
                </Button>
              </div>

              {fields.length === 0 ? (
                <Card className="border-dashed border-2 border-border/80 bg-card/40 shadow-none rounded-2xl">
                  <CardContent className="py-16 flex flex-col items-center justify-center text-center space-y-2">
                    <Plus className="h-8 w-8 text-muted-foreground/40" />
                    <p className="font-bold text-xs text-foreground">Belum ada field yang ditambahkan</p>
                    <p className="text-[11px] text-muted-foreground max-w-xs">Klik tombol "Tambah Field" di atas untuk menambahkan atribut data pertama.</p>
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-2.5">
                  {fields.map((field, index) => {
                    const fieldTypeInfo = FIELD_TYPES.find(ft => ft.type === field.type)
                    const Icon = fieldTypeInfo?.icon || Zap
                    const isCmsActive = field.showInCms ?? field.options?.showInCms ?? true
                    return (
                      <div 
                        key={field.id} 
                        className={`group bg-card text-card-foreground border rounded-xl p-3.5 flex items-center gap-3 hover:border-primary/60 transition-all shadow-xs ${
                          isCmsActive ? "border-border/80" : "border-border/40 bg-muted/20 opacity-75"
                        }`}
                      >
                        <div className="flex flex-col gap-0.5 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={schemaFinalized || index === 0}
                            aria-label={`Pindah field ${field.name} naik`}
                            className="h-5 w-5 rounded text-muted-foreground hover:text-foreground"
                            onClick={() => moveField(index, -1)}
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={schemaFinalized || index === fields.length - 1}
                            aria-label={`Pindah field ${field.name} turun`}
                            className="h-5 w-5 rounded text-muted-foreground hover:text-foreground"
                            onClick={() => moveField(index, 1)}
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isCmsActive ? "text-primary bg-primary/10" : "text-muted-foreground bg-muted"
                        }`}>
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`font-bold text-xs truncate ${isCmsActive ? "text-foreground" : "text-muted-foreground"}`}>
                              {field.name}
                            </span>
                            {field.required && <Badge variant="outline" className="text-[8px] h-3.5 border-rose-500/20 text-rose-600 dark:text-rose-400 bg-rose-500/10 font-bold rounded-full">WAJIB</Badge>}
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-muted-foreground font-mono mt-0.5">
                            <span className="uppercase">{field.type}</span>
                            <span>&middot;</span>
                            <span>/{field.slug}</span>
                          </div>
                        </div>

                        {/* Switch Tampil di CMS */}
                        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-muted/40 hover:bg-muted/70 transition-colors rounded-lg border border-border/60 shrink-0">
                          <Switch 
                            id={`switch-cms-new-${field.id}`}
                            disabled={schemaFinalized}
                            checked={isCmsActive}
                            onCheckedChange={(checked) => toggleFieldShowInCms(field.id, checked)}
                            className="scale-75 data-[state=checked]:bg-emerald-600"
                          />
                          <Label 
                            htmlFor={`switch-cms-new-${field.id}`}
                            className="text-[10px] font-bold cursor-pointer select-none whitespace-nowrap hidden sm:inline"
                          >
                            {isCmsActive ? (
                              <span className="text-emerald-600 dark:text-emerald-400">CMS ON</span>
                            ) : (
                              <span className="text-muted-foreground/70">CMS OFF</span>
                            )}
                          </Label>
                        </div>

                        <div className="flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={schemaFinalized}
                            aria-label={`Edit field ${field.name}`}
                            className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
                            onClick={() => editField(field)}
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={schemaFinalized}
                            aria-label={`Hapus field ${field.name}`}
                            className="h-7 w-7 rounded-lg text-destructive hover:bg-destructive/10"
                            onClick={() => removeField(field)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {confirmDialog}

      <FieldTypeSelector
        isOpen={isTypeSelectorOpen}
        onOpenChange={setIsTypeSelectorOpen}
        onSelect={selectType}
        title="Pilih Tipe Field untuk Koleksi"
        description="Pilih jenis atribut data yang ingin ditambahkan ke koleksi ini."
      />

      <FieldConfigModal
        isOpen={isConfigModalOpen}
        onOpenChange={setIsConfigModalOpen}
        editingField={editingField}
        setEditingField={setEditingField}
        fields={fields}
        tenantSlug={tenantSlug}
        context="contentType"
        modelSlug={slug}
        onSave={saveFieldConfig}
        onSaveBatch={saveBatchFields}
        templateContentTypes={availableContentTypes}
      />
    </div>
  )
}



