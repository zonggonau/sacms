"use client"

import { useState, useEffect, useRef } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Plus, Trash2, ChevronDown, ChevronUp, ArrowUp, ArrowDown, Loader2 } from "lucide-react"
import { AIAssistantDialog } from "@/components/content/ai-assistant-dialog"
import { aiFormContext, applyAiFieldValue, fieldAiActions, visibleAiFields } from "@/lib/content/field-ai"
import { isFieldVisible, isStudioFieldEnabled } from "@/lib/field-visibility"
import { TagsField } from "./tags-field"
import { MediaMultipleField } from "./media-multiple-field"

import { TextField } from "./text-field"
import { TextareaField } from "./textarea-field"
import { NumberField } from "./number-field"
import { DateTimeField } from "./datetime-field"
import { BooleanField } from "./boolean-field"
import { DateField } from "./date-field"
import { SelectField } from "./select-field"
import { normalizeSelectOptions } from "@/lib/select-options"
import { MediaField } from "./media-field"
import { SlugField } from "./slug-field"
import { RichTextField } from "./rich-text-field"
import { RelationSelectField } from "./relation-select-field"
import { AdvancedField } from "./advanced-fields"
import { UrlField } from "./url-field"
import { PhoneField } from "./phone-field"
import { MultiSelectField } from "./multiselect-field"
import { PasswordField } from "./password-field"
import { RatingField } from "./rating-field"
import { ButtonField } from "./button-field"
import { MarkdownField } from "./markdown-field"
import { CurrencyField } from "./currency-field"
import { DateRangeField } from "./date-range-field"
import { DynamicZoneField } from "./dynamic-zone-field"
import { PercentField } from "./percent-field"
import { IconField } from "./icon-field"
import { SeoField } from "./seo-field"
import { CodeField } from "./code-field"

interface FieldDefinition {
  id: string
  name: string
  slug: string
  type: string
  required: boolean
  showInCms?: boolean
  options?: any
}

export interface ComponentDefinition {
  id: string
  name: string
  slug: string
  fields: FieldDefinition[]
}

interface ComponentFieldProps {
  tenantSlug: string
  componentSlug: string
  value: any
  onChange: (val: any) => void
  label: React.ReactNode
  repeatable?: boolean
  allowAi?: boolean
  prefetchedDefinition?: ComponentDefinition
}

export function ComponentField({
  tenantSlug,
  componentSlug,
  value,
  onChange,
  label,
  repeatable = false,
  allowAi = false,
  prefetchedDefinition,
}: ComponentFieldProps) {
  const [definition, setDefinition] = useState<ComponentDefinition | null>(prefetchedDefinition ?? null)
  const [loading, setLoading] = useState(!prefetchedDefinition)
  const fallbackKeysRef = useRef<WeakMap<object, string>>(new WeakMap())
  const fallbackSeqRef = useRef(0)

  const getItemKey = (item: any, idx: number): string => {
    if (item && typeof item === "object") {
      if (item._uid) return String(item._uid)
      if (item.id) return String(item.id)
      let existing = fallbackKeysRef.current.get(item)
      if (!existing) {
        existing = `comp_row_${++fallbackSeqRef.current}`
        fallbackKeysRef.current.set(item, existing)
      }
      return existing
    }
    return `comp_idx_${idx}`
  }

  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => {
    if (Array.isArray(value) && value.length > 0) {
      const first = value[0]
      if (first && typeof first === "object") {
        if (first._uid) return new Set([String(first._uid)])
        if (first.id) return new Set([String(first.id)])
      }
    }
    return new Set()
  })
  const initializedExpandRef = useRef(false)

  useEffect(() => {
    if (!initializedExpandRef.current && Array.isArray(value) && value.length > 0) {
      initializedExpandRef.current = true
      const firstKey = getItemKey(value[0], 0)
      setExpandedKeys((prev) => (prev.size > 0 ? prev : new Set([firstKey])))
    }
  }, [value])

  useEffect(() => {
    if (prefetchedDefinition) {
      setDefinition(prefetchedDefinition)
      setLoading(false)
      return
    }
    let active = true
    async function fetchDefinition() {
      if (!componentSlug || componentSlug === "undefined") {
        setLoading(false)
        return
      }
      try {
        const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/components/slug/${encodeURIComponent(componentSlug)}`)
        if (res.ok && active) {
          const data = await res.json()
          setDefinition(data)
        }
      } catch (err) {
        console.error("Failed to fetch component definition:", err)
      } finally {
        if (active) setLoading(false)
      }
    }
    fetchDefinition()
    return () => {
      active = false
    }
  }, [tenantSlug, componentSlug, prefetchedDefinition])

  const handleAddField = () => {
    const uid = `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    const newItem = { _uid: uid }
    const newValue = Array.isArray(value) ? [...value, newItem] : [newItem]
    onChange(newValue)
    setExpandedKeys((prev) => new Set(prev).add(uid))
  }

  const handleRemoveField = (index: number) => {
    if (!Array.isArray(value)) return
    const removedKey = getItemKey(value[index], index)
    const newValue = [...value]
    newValue.splice(index, 1)
    onChange(newValue)
    setExpandedKeys((prev) => {
      if (!prev.has(removedKey)) return prev
      const next = new Set(prev)
      next.delete(removedKey)
      return next
    })
  }

  const handleMoveField = (index: number, direction: -1 | 1) => {
    if (!Array.isArray(value)) return
    const target = index + direction
    if (target < 0 || target >= value.length) return
    const newValue = [...value]
    const [moved] = newValue.splice(index, 1)
    newValue.splice(target, 0, moved)
    onChange(newValue)
  }

  const handleFieldChange = (index: number | null, fieldName: string, fieldValue: any) => {
    if (repeatable) {
      const newValue = Array.isArray(value) ? [...value] : []
      if (!newValue[index!]) newValue[index!] = {}
      newValue[index!] = { ...newValue[index!], [fieldName]: fieldValue }
      onChange(newValue)
    } else {
      const newValue = { ...(value || {}), [fieldName]: fieldValue }
      onChange(newValue)
    }
  }

  const toggleExpand = (itemKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(itemKey)) next.delete(itemKey)
      else next.add(itemKey)
      return next
    })
  }

  const renderInnerField = (field: FieldDefinition, data: any, index: number | null) => {
    const fieldValue = data?.[field.slug]
    const onFieldChange = (val: any) => handleFieldChange(index, field.slug, val)

    let selectOptions: any[] = []
    if (field.options) {
      selectOptions = normalizeSelectOptions(field.options)
    }

    switch (field.type) {
      case "text": 
        return <TextField value={fieldValue as string} onChange={onFieldChange} required={field.required} placeholder={field.name} />
      case "textarea": 
        return <TextareaField value={fieldValue as string} onChange={onFieldChange} required={field.required} />
      case "richText": 
        return <RichTextField value={fieldValue as string} onChange={onFieldChange} required={field.required} />
      case "markdown": 
        return <MarkdownField value={fieldValue as string} onChange={onFieldChange} required={field.required} />
      case "number": 
      case "integer":
      case "decimal":
      case "float":
        return <NumberField value={fieldValue as any} onChange={onFieldChange} required={field.required} type={field.type as any} />
      case "currency":
        return <CurrencyField value={fieldValue as any} onChange={onFieldChange} required={field.required} />
      case "percent":
        return <PercentField value={fieldValue as any} onChange={onFieldChange} required={field.required} />
      case "icon":
        return <IconField value={fieldValue as string} onChange={onFieldChange} required={field.required} />
      case "seo":
        return <SeoField value={fieldValue as any} onChange={onFieldChange} required={field.required} tenantSlug={tenantSlug} />
      case "code":
        return <CodeField value={fieldValue as any} onChange={onFieldChange} required={field.required} />
      case "boolean": 
        return <BooleanField value={fieldValue as boolean} onChange={onFieldChange} required={field.required} />
      case "date": 
        return <DateField value={fieldValue as string} onChange={onFieldChange} required={field.required} />
      case "datetime": 
      case "timestamp":
      case "time":
        return <DateTimeField value={fieldValue as string} onChange={onFieldChange} required={field.required} type={field.type as any} />
      case "dateRange":
        return <DateRangeField value={fieldValue as any} onChange={onFieldChange} required={field.required} />
      case "select": 
        return <SelectField value={fieldValue as string} onChange={onFieldChange} options={selectOptions} required={field.required} />
      case "tags":
        return <TagsField value={fieldValue as any} onChange={onFieldChange} />
      case "email":
        return <Input type="email" value={(fieldValue as string) || ""} onChange={(e) => onFieldChange(e.target.value)} required={field.required} placeholder={field.name} />
      case "component": {
        let compOpts: any = {}
        try { compOpts = typeof field.options === 'string' ? JSON.parse(field.options) : field.options } catch { compOpts = {} }
        return <ComponentField label={null} tenantSlug={tenantSlug} componentSlug={compOpts?.componentSlug} value={fieldValue} onChange={onFieldChange} repeatable={compOpts?.repeatable} allowAi={allowAi} />
      }
      case "repeater":
      case "dynamicZone":
      case "dynamic_zone": {
        let dzOpts: any = {}
        try { dzOpts = typeof field.options === 'string' ? JSON.parse(field.options) : field.options } catch { dzOpts = {} }
        return (
          <DynamicZoneField
            label={null}
            tenantSlug={tenantSlug}
            allowedComponents={dzOpts?.allowedComponents || []}
            value={fieldValue as any[]}
            onChange={onFieldChange}
            allowAi={allowAi}
          />
        )
      }
      case "relation": {
        let relOpts: any = {}
        try { relOpts = typeof field.options === 'string' ? JSON.parse(field.options) : field.options } catch { relOpts = {} }
        const isMultiple = relOpts?.relationType === 'oneToMany' || relOpts?.relationType === 'manyToMany'
        return (
          <RelationSelectField
            value={fieldValue as any}
            onChange={onFieldChange}
            tenantSlug={tenantSlug}
            targetSlug={(field as any).relationSlug || relOpts?.targetSlug || ""}
            targetModel={relOpts?.targetModel}
            required={field.required}
            multiple={isMultiple}
          />
        )
      }
      case "media": 
        return <MediaField value={fieldValue as string} onChange={onFieldChange} tenantSlug={tenantSlug} type="image" />
      case "mediaMultiple":
      case "media_multiple":
        return <MediaMultipleField value={fieldValue as any} onChange={onFieldChange} tenantSlug={tenantSlug} />
      case "file":
        return <MediaField value={fieldValue as string} onChange={onFieldChange} tenantSlug={tenantSlug} type="file" />
      case "slug":
      case "uid":
        return <SlugField value={fieldValue} onChange={onFieldChange} required={field.required} />
      case "password":
        return <PasswordField value={fieldValue as string} onChange={onFieldChange} required={field.required} />
      case "json":
      case "color":
      case "location":
        return <AdvancedField value={fieldValue} onChange={onFieldChange} type={field.type} required={field.required} />
      case "url":
        return <UrlField value={fieldValue as string} onChange={onFieldChange} required={field.required} />
      case "phone":
        return <PhoneField value={fieldValue as any} onChange={onFieldChange} required={field.required} />
      case "multiselect":
        return <MultiSelectField value={fieldValue as any} onChange={onFieldChange} options={selectOptions} required={field.required} />
      case "rating":
        return <RatingField value={fieldValue as number} onChange={onFieldChange} required={field.required} />
      case "button":
        return <ButtonField value={fieldValue as any} onChange={onFieldChange} required={field.required} />
      default: 
        return <Input value={fieldValue as string || ""} onChange={e => onFieldChange(e.target.value)} />
    }
  }

  if (loading) return <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Memuat struktur komponen...</div>
  if (!definition) return <div className="text-xs text-destructive">Komponen &quot;{componentSlug}&quot; tidak ditemukan.</div>

  const renderInnerFields = (data: any, index: number | null = null) => {
    const form = { kind: "component", slug: definition.slug } as const
    const values = data ?? {}
    const visibleFields = definition.fields.filter(
      (field) => isStudioFieldEnabled(field) && isFieldVisible(field, values),
    )
    const assistFields = allowAi ? visibleAiFields(visibleFields, values) : []
    const context = allowAi ? aiFormContext(visibleFields, values, form) : {}
    return (
      <div className="space-y-6 py-2">
        {visibleFields.map((field) => (
          <div key={field.id} className="space-y-2">
            <div className="flex items-center gap-2">
              <Label className="text-[11px] font-black uppercase tracking-widest text-muted-foreground/60">
                {field.name} {field.required && <span className="text-destructive">*</span>}
              </Label>
              {assistFields.includes(field) && fieldAiActions(field, form).length > 0 && (
                <AIAssistantDialog
                  tenantSlug={tenantSlug}
                  form={form}
                  field={field}
                  value={values[field.slug]}
                  context={context}
                  onApply={(suggestion) => handleFieldChange(index, field.slug, applyAiFieldValue(field, values[field.slug], suggestion))}
                />
              )}
            </div>
            {renderInnerField(field, data, index)}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {label && (
        <div className="flex items-center justify-between">
          {typeof label === 'string' ? <Label className="text-sm font-bold">{label}</Label> : label}
          {repeatable && (
            <Badge variant="outline" className="text-[10px] font-bold uppercase bg-primary/5 text-primary border-primary/20">
              Repeatable
            </Badge>
          )}
        </div>
      )}

      <div className="bg-muted/20 rounded-2xl p-4 border border-dashed border-border/80">
        {!repeatable ? (
          renderInnerFields(value)
        ) : (
          <div className="space-y-3">
            {(Array.isArray(value) ? value : []).map((item, idx, arr) => {
              const itemKey = getItemKey(item, idx)
              const isExpanded = expandedKeys.has(itemKey)
              return (
              <Card key={itemKey} className="border border-border/70 shadow-xs overflow-hidden bg-card rounded-xl">
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      toggleExpand(itemKey)
                    }
                  }}
                  className="flex items-center justify-between px-4 py-2 bg-muted/20 cursor-pointer hover:bg-muted/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => toggleExpand(itemKey)}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-muted-foreground">
                      {definition.name} #{idx + 1}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Pindah ke atas"
                      disabled={idx === 0}
                      className="h-7 w-7 rounded-lg cursor-pointer"
                      onClick={(e) => { e.stopPropagation(); handleMoveField(idx, -1) }}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Pindah ke bawah"
                      disabled={idx === arr.length - 1}
                      className="h-7 w-7 rounded-lg cursor-pointer"
                      onClick={(e) => { e.stopPropagation(); handleMoveField(idx, 1) }}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Hapus ${definition.name} #${idx + 1}`}
                      className="h-7 w-7 text-destructive hover:bg-destructive/10 rounded-lg cursor-pointer"
                      onClick={(e) => { e.stopPropagation(); handleRemoveField(idx) }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={isExpanded ? "Tutup rincian item" : "Buka rincian item"}
                      className="h-7 w-7 rounded-lg cursor-pointer"
                      onClick={(e) => { e.stopPropagation(); toggleExpand(itemKey) }}
                    >
                      {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
                {isExpanded && (
                  <CardContent className="pt-4 pb-6">
                    {renderInnerFields(item, idx)}
                  </CardContent>
                )}
              </Card>
              )
            })}
            <Button
              type="button"
              variant="outline"
              className="w-full border-dashed border-2 hover:bg-primary/5 hover:border-primary/50 text-muted-foreground hover:text-primary transition-all rounded-xl h-10 cursor-pointer text-xs font-semibold"
              onClick={handleAddField}
            >
              <Plus className="h-4 w-4 mr-2" />
              Tambah ke {definition.name}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
