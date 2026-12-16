"use client"

import { useEffect, useState, useMemo } from "react"
import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { getContentTypesAction } from "@/actions/content-types"
import { getSingleTypesAction } from "@/actions/single-types"
import { getComponentsAction } from "@/actions/components"
import { getAdminContentTypesAction } from "@/actions/admin-content-types"
import { getAdminSingleTypesAction } from "@/actions/admin-single-types"
import { getAdminComponentsAction } from "@/actions/admin-components"

// ── Relation types ────────────────────────────────────────────────────────────
const RELATION_TYPES = [
  { value: "oneToOne", label: "One to One (hasOne)" },
  { value: "oneToMany", label: "One to Many (hasMany)" },
  { value: "manyToOne", label: "Many to One (belongsTo)" },
  { value: "manyToMany", label: "Many to Many" },
]

const TARGET_MODELS = [
  { value: "content-type", label: "Content Type" },
  { value: "single-type", label: "Single Type" },
  { value: "member", label: "Member (End-User)" },
]

interface TypeItem {
  slug: string
  name: string
  fields?: Array<{ slug: string; name: string; type: string }>
  schemaFields?: Array<{ slug: string; name: string; type: string }>
}

const DISPLAYABLE_FIELD_TYPES = new Set([
  "text", "email", "slug", "uid", "select", "phone", "url", "number", "integer", "decimal", "float",
])

interface RelationFieldConfigProps {
  tenantSlug?: string // Optional for global admin
  context: "contentType" | "singleType" | "component"
  relationType: string
  targetModel: string
  targetSlug: string
  displayField?: string
  onRelationTypeChange: (v: string) => void
  onTargetModelChange: (v: string) => void
  onTargetSlugChange: (v: string) => void
  onDisplayFieldChange?: (v: string) => void
  disabled?: boolean
  customContentTypes?: TypeItem[]
  customSingleTypes?: TypeItem[]
}

export function RelationFieldConfig({
  tenantSlug,
  relationType,
  targetModel,
  targetSlug,
  displayField,
  onRelationTypeChange,
  onTargetModelChange,
  onTargetSlugChange,
  onDisplayFieldChange,
  disabled,
  customContentTypes,
  customSingleTypes,
}: RelationFieldConfigProps) {
  const [contentTypes, setContentTypes] = useState<TypeItem[]>(customContentTypes || [])
  const [singleTypes, setSingleTypes] = useState<TypeItem[]>(customSingleTypes || [])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (customContentTypes && customSingleTypes) {
      setContentTypes(customContentTypes)
      setSingleTypes(customSingleTypes)
      setLoading(false)
      return
    }

    setLoading(true)
    const fetchCT = tenantSlug 
      ? getContentTypesAction(tenantSlug).then(r => r.contentTypes || [])
      : getAdminContentTypesAction().then(r => r.contentTypes || [])
    
    const fetchST = tenantSlug
      ? getSingleTypesAction(tenantSlug).then(r => r.singleTypes || [])
      : getAdminSingleTypesAction().then(r => r.singleTypes || [])

    Promise.all([fetchCT, fetchST])
      .then(([cts, sts]) => {
        setContentTypes(Array.isArray(cts) ? cts : [])
        setSingleTypes(Array.isArray(sts) ? sts : [])
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [tenantSlug, customContentTypes, customSingleTypes])

  useEffect(() => {
    if (!targetModel) {
      onTargetModelChange("content-type")
    }
  }, [targetModel, onTargetModelChange])

  const targetList = targetModel === "content-type" ? contentTypes : singleTypes
  const selectedTarget = useMemo(
    () => targetList.find((item) => item.slug === targetSlug) ?? null,
    [targetList, targetSlug],
  )
  const displayableTargetFields = useMemo(() => {
    if (targetModel === "member") {
      return [
        { slug: "name", name: "Nama Member", type: "text" },
        { slug: "email", name: "Email", type: "email" },
      ]
    }
    const rawFields = selectedTarget?.fields || selectedTarget?.schemaFields || []
    return rawFields.filter((f) => DISPLAYABLE_FIELD_TYPES.has((f.type || "").toLowerCase()))
  }, [targetModel, selectedTarget])

  return (
    <div className="space-y-3 border border-border/80 rounded-xl p-3.5 bg-muted/20 shadow-xs">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Konfigurasi Relasi</p>

      <div className="grid grid-cols-2 gap-3">
        {/* Relation type */}
        <div className="space-y-1">
          <Label className="text-xs">Tipe Relasi *</Label>
          <Select value={relationType} onValueChange={onRelationTypeChange} disabled={disabled}>
            <SelectTrigger>
              <SelectValue placeholder="Pilih tipe relasi…" />
            </SelectTrigger>
            <SelectContent>
              {RELATION_TYPES.map((rt) => (
                <SelectItem key={rt.value} value={rt.value}>{rt.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Target model kind */}
        <div className="space-y-1">
          <Label className="text-xs">Target Model *</Label>
          <Select
            value={targetModel}
            onValueChange={(v) => {
              onTargetModelChange(v)
              onTargetSlugChange("")
            }}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="Pilih model…" />
            </SelectTrigger>
            <SelectContent>
              {TARGET_MODELS.map((tm) => (
                <SelectItem key={tm.value} value={tm.value}>{tm.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Target slug selector — not applicable to "member": every tenant has
          exactly one Member table, there's nothing to pick between. */}
      {targetModel && targetModel !== "member" && (
        <div className="space-y-1">
          <Label className="text-xs">Target *</Label>
          {loading ? (
            <p className="text-xs text-muted-foreground">Memuat…</p>
          ) : (
            <Select value={targetSlug} onValueChange={onTargetSlugChange} disabled={disabled}>
              <SelectTrigger>
                <SelectValue placeholder="Pilih target…" />
              </SelectTrigger>
              <SelectContent>
                {targetList.map((item) => (
                  <SelectItem key={item.slug} value={item.slug}>
                    {item.name} ({item.slug})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
      {targetModel === "member" && (
        <p className="text-[11px] text-muted-foreground">
          Field ini akan menyimpan referensi ke akun Member (end-user) workspace ini — mis. &quot;Pemilik Akun&quot; atau &quot;Penulis&quot;.
        </p>
      )}

      {/* Optional Display Field — lets schema authors pick the exact target field shown in dropdowns & tables */}
      {onDisplayFieldChange && (targetModel === "member" || Boolean(targetSlug)) && displayableTargetFields.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-border/50">
          <Label className="text-xs">Field Label Tampilan (Opsional)</Label>
          <Select
            value={displayField || "__auto__"}
            onValueChange={(v) => onDisplayFieldChange(v === "__auto__" ? "" : v)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder="Otomatis (Nama / Judul)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__auto__">Otomatis (Deteksi Nama / Judul)</SelectItem>
              {displayableTargetFields.map((f) => (
                <SelectItem key={f.slug} value={f.slug}>
                  {f.name} ({f.slug})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[10px] text-muted-foreground">
            Menentukan kolom target yang tampil pada dropdown pilih relasi dan tabel CMS (bukan ID).
          </p>
        </div>
      )}
    </div>
  )
}

// ── Component field config ────────────────────────────────────────────────────

interface ComponentItem {
  id?: string
  slug: string
  name: string
  category?: string | null
}

interface ComponentFieldConfigProps {
  tenantSlug?: string // Optional for global admin
  componentSlug: string
  repeatable: boolean
  onComponentSlugChange: (v: string) => void
  onRepeatableChange: (v: boolean) => void
  excludeSlug?: string
  disabled?: boolean
  customComponents?: ComponentItem[]
}

export function ComponentFieldConfig({
  tenantSlug,
  componentSlug,
  repeatable,
  onComponentSlugChange,
  onRepeatableChange,
  excludeSlug,
  disabled,
  customComponents,
}: ComponentFieldConfigProps) {
  const [components, setComponents] = useState<ComponentItem[]>(customComponents || [])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (customComponents) {
      setComponents(customComponents)
      setLoading(false)
      return
    }

    setLoading(true)
    const fetchComponents = tenantSlug
      ? getComponentsAction(tenantSlug).then(r => r.components || [])
      : getAdminComponentsAction().then(r => r.components || [])

    fetchComponents
      .then((data) => setComponents(Array.isArray(data) ? data : []))
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [tenantSlug, customComponents])

  const filtered = useMemo(() => {
    const list = excludeSlug
      ? components.filter((c) => c.slug !== excludeSlug)
      : components

    // Deduplicate by slug to prevent "duplicate key" and Select value issues
    const seen = new Set()
    return list.filter(item => {
      const isDuplicate = seen.has(item.slug)
      seen.add(item.slug)
      return !isDuplicate
    })
  }, [components, excludeSlug])

  return (
    <div className="space-y-3 border border-border/80 rounded-xl p-3.5 bg-muted/20 shadow-xs">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Konfigurasi Component</p>

      <div className="space-y-1">
        <Label className="text-xs">Pilih Component *</Label>
        {loading ? (
          <p className="text-xs text-muted-foreground">Memuat…</p>
        ) : (
          <Select value={componentSlug} onValueChange={onComponentSlugChange} disabled={disabled}>
            <SelectTrigger>
              <SelectValue placeholder="Pilih component…" />
            </SelectTrigger>
            <SelectContent>
              {filtered.length === 0 ? (
                <SelectItem value="_none" disabled>Tidak ada component tersedia</SelectItem>
              ) : (
                filtered.map((c) => (
                  <SelectItem key={c.id || c.slug} value={c.slug}>
                    {c.name} ({c.slug})
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="flex items-center space-x-2">
        <Checkbox
          id="repeatable-component"
          checked={repeatable}
          onCheckedChange={(checked) => onRepeatableChange(!!checked)}
          disabled={disabled}
        />
        <Label htmlFor="repeatable-component" className={cn("cursor-pointer text-sm", disabled && "opacity-50 cursor-not-allowed")}>
          Repeatable (dapat diisi lebih dari satu kali)
        </Label>
      </div>
    </div>
  )
}

interface RepeaterFieldConfigProps {
  tenantSlug?: string
  allowedComponents: string[]
  onAllowedComponentsChange: (slugs: string[]) => void
  excludeSlug?: string
  disabled?: boolean
  customComponents?: ComponentItem[]
}

export function RepeaterFieldConfig({
  tenantSlug,
  allowedComponents,
  onAllowedComponentsChange,
  excludeSlug,
  disabled,
  customComponents,
}: RepeaterFieldConfigProps) {
  const [components, setComponents] = useState<ComponentItem[]>(customComponents || [])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (customComponents) {
      setComponents(customComponents)
      setLoading(false)
      return
    }

    setLoading(true)
    const fetchComponents = tenantSlug
      ? getComponentsAction(tenantSlug).then((r) => r.components || [])
      : getAdminComponentsAction().then((r) => r.components || [])

    fetchComponents
      .then((data) => setComponents(Array.isArray(data) ? data : []))
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [tenantSlug, customComponents])

  const filtered = useMemo(() => {
    const list = excludeSlug
      ? components.filter((c) => c.slug !== excludeSlug)
      : components
    const seen = new Set<string>()
    return list.filter((item) => {
      if (seen.has(item.slug)) return false
      seen.add(item.slug)
      return true
    })
  }, [components, excludeSlug])

  const toggleSlug = (slug: string) => {
    if (disabled) return
    if (allowedComponents.includes(slug)) {
      onAllowedComponentsChange(allowedComponents.filter((s) => s !== slug))
    } else {
      onAllowedComponentsChange([...allowedComponents, slug])
    }
  }

  return (
    <div className="space-y-3 border border-border/80 rounded-xl p-3.5 bg-muted/20 shadow-xs">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
          Konfigurasi Dynamic Zone / Repeater
        </p>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          Pilih komponen yang diizinkan untuk disusun secara dinamis di field ini. Kosongkan jika semua komponen diizinkan.
        </p>
      </div>

      {loading ? (
        <p className="text-xs text-muted-foreground">Memuat daftar komponen…</p>
      ) : filtered.length === 0 ? (
        <p className="text-xs text-muted-foreground italic">
          Belum ada komponen tersedia. Buat komponen terlebih dahulu di menu Components.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
          {filtered.map((c) => {
            const checked = allowedComponents.includes(c.slug)
            const id = `repeater-comp-${c.slug}`
            return (
              <div
                key={c.id || c.slug}
                className={cn(
                  "flex items-center space-x-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                  checked ? "border-primary/50 bg-primary/5" : "border-border/70 bg-background/70"
                )}
              >
                <Checkbox
                  id={id}
                  checked={checked}
                  onCheckedChange={() => toggleSlug(c.slug)}
                  disabled={disabled}
                />
                <Label htmlFor={id} className="cursor-pointer text-xs font-medium truncate flex-1">
                  {c.name} <span className="text-muted-foreground font-mono text-[10px]">({c.slug})</span>
                </Label>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
