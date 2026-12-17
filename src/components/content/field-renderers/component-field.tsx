"use client"

import { useState, useEffect, useRef } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Plus, Trash2, ChevronDown, ChevronUp, ArrowUp, ArrowDown, Loader2 } from "lucide-react"
import { AIAssistantDialog } from "@/components/content/ai-assistant-dialog"
import { FieldFrame } from "@/components/content/field-frame"
import { aiFormContext, applyAiFieldValue, fieldAiActions, visibleAiFields } from "@/lib/content/field-ai"
import { isFieldVisible, isStudioFieldEnabled } from "@/lib/field-visibility"
import { extractEntryLabel, resolveRelationTargetSlug } from "@/lib/relation-labels"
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
import {
  RelationSelectField,
  RELATION_CARDINALITY_LABEL,
  type RelationCardinality,
} from "./relation-select-field"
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
import { ValidationField } from "./validation-fields"
import { DocumentTemplateField } from "./document-template-field"

interface FieldDefinition {
  id: string
  name: string
  slug: string
  type: string
  required: boolean
  showInCms?: boolean
  relationSlug?: string | null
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
  required?: boolean
  disabled?: boolean
  repeatable?: boolean
  allowAi?: boolean
  /** When embedded inside a DynamicZone/Repeater card, omit the redundant outer dashed container */
  embedded?: boolean
  prefetchedDefinition?: ComponentDefinition
}

function parseFieldOptions(raw: unknown): Record<string, any> {
  if (!raw) return {}
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return {}
    }
  }
  return typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, any>) : {}
}

function getItemSummary(item: unknown): string {
  if (!item || typeof item !== "object" || Array.isArray(item)) return ""
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
    if (k === "_uid" || k === "__component" || k === "id") continue
    clean[k] = v
  }
  if (Object.keys(clean).length === 0) return ""
  const extracted = extractEntryLabel(clean, "")
  return extracted && extracted !== "Tanpa Judul" ? extracted : ""
}

export function ComponentField({
  tenantSlug,
  componentSlug,
  value,
  onChange,
  label,
  required = false,
  disabled = false,
  repeatable = false,
  allowAi = false,
  embedded = false,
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
    if (disabled) return
    const uid = `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    const newItem = { _uid: uid }
    const newValue = Array.isArray(value) ? [...value, newItem] : [newItem]
    onChange(newValue)
    setExpandedKeys((prev) => new Set(prev).add(uid))
  }

  const handleRemoveField = (index: number) => {
    if (disabled || !Array.isArray(value)) return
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
    if (disabled || !Array.isArray(value)) return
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

  const renderInnerField = (
    field: FieldDefinition,
    data: any,
    index: number | null,
    form: { kind: "component"; slug: string },
    aiContext: Record<string, string>,
  ) => {
    const fieldValue = data?.[field.slug]
    const onFieldChange = (val: any) => handleFieldChange(index, field.slug, val)
    const opts = parseFieldOptions(field.options)

    const selectOptions = field.options ? normalizeSelectOptions(opts.choices || opts.options || field.options) : []

    switch (field.type) {
      case "text":
        return <TextField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} placeholder={field.name} />
      case "textarea":
        return <TextareaField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "richText":
        return (
          <RichTextField
            value={(fieldValue as string) || ""}
            onChange={onFieldChange}
            required={field.required}
            disabled={disabled}
            tenantSlug={allowAi && !disabled ? tenantSlug : undefined}
            fieldSlug={field.slug}
            formTarget={form}
            aiContext={aiContext}
          />
        )
      case "markdown":
        return <MarkdownField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "number":
      case "integer":
      case "decimal":
      case "float":
      case "biginteger":
        return <NumberField value={fieldValue as any} onChange={onFieldChange} required={field.required} disabled={disabled} type={field.type as any} />
      case "currency":
        return <CurrencyField value={fieldValue as any} onChange={onFieldChange} required={field.required} disabled={disabled} currency={opts.currency} />
      case "percent":
        return (
          <PercentField
            value={fieldValue as any}
            onChange={onFieldChange}
            required={field.required}
            disabled={disabled}
            min={typeof opts.min === "number" ? opts.min : undefined}
            max={typeof opts.max === "number" ? opts.max : undefined}
            step={typeof opts.step === "number" ? opts.step : undefined}
          />
        )
      case "icon":
        return <IconField value={fieldValue as string} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "seo":
        return <SeoField value={fieldValue as any} onChange={onFieldChange} required={field.required} disabled={disabled} tenantSlug={tenantSlug} />
      case "code":
        return <CodeField value={fieldValue as any} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "boolean":
        return <BooleanField value={Boolean(fieldValue)} onChange={onFieldChange} required={field.required} disabled={disabled} showStatusLabel />
      case "date":
        return <DateField value={fieldValue as string} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "datetime":
      case "timestamp":
      case "time":
        return <DateTimeField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} type={field.type as any} />
      case "dateRange":
        return <DateRangeField value={fieldValue as any} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "select":
        return <SelectField value={(fieldValue as string) || ""} onChange={onFieldChange} options={selectOptions} required={field.required} disabled={disabled} jsonPath={opts.jsonPath} tenantSlug={tenantSlug} />
      case "tags":
        return <TagsField value={fieldValue as any} onChange={onFieldChange} disabled={disabled} />
      case "email":
        return <ValidationField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} type="email" />
      case "uid":
        return <ValidationField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} type="uid" />
      case "component":
        return (
          <ComponentField
            label={null}
            tenantSlug={tenantSlug}
            componentSlug={opts.componentSlug}
            value={fieldValue}
            onChange={onFieldChange}
            repeatable={Boolean(opts.repeatable)}
            allowAi={allowAi}
            disabled={disabled}
          />
        )
      case "repeater":
      case "dynamicZone":
      case "dynamic_zone":
        return (
          <DynamicZoneField
            label={null}
            tenantSlug={tenantSlug}
            allowedComponents={opts.allowedComponents || []}
            value={fieldValue as any[]}
            onChange={onFieldChange}
            allowAi={allowAi}
            disabled={disabled}
          />
        )
      case "relation": {
        const isMultiple =
          opts.relationType === "oneToMany" ||
          opts.relationType === "manyToMany" ||
          opts.multiple === true
        return (
          <RelationSelectField
            value={fieldValue as any}
            onChange={onFieldChange}
            tenantSlug={tenantSlug}
            targetSlug={resolveRelationTargetSlug(field)}
            targetModel={opts.targetModel}
            displayField={opts.displayField}
            subtitleField={opts.subtitleField}
            relationType={opts.relationType}
            required={field.required}
            disabled={disabled}
            multiple={isMultiple}
            hideHeader
          />
        )
      }
      case "media":
        return <MediaField value={fieldValue as string} onChange={onFieldChange} tenantSlug={tenantSlug} type="image" disabled={disabled} />
      case "mediaMultiple":
      case "media_multiple":
        return <MediaMultipleField value={fieldValue as any} onChange={onFieldChange} tenantSlug={tenantSlug} disabled={disabled} />
      case "file":
        return <MediaField value={fieldValue as string} onChange={onFieldChange} tenantSlug={tenantSlug} type="file" disabled={disabled} />
      case "slug": {
        const sourceValue =
          (typeof opts.targetField === "string" ? (data?.[opts.targetField] as string) : undefined) ||
          (data?.title as string) ||
          (data?.judul as string) ||
          (data?.name as string)
        return <SlugField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} sourceValue={sourceValue} />
      }
      case "password":
        return <PasswordField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "json":
      case "color":
      case "location":
        return <AdvancedField value={fieldValue} onChange={onFieldChange} type={field.type} required={field.required} disabled={disabled} />
      case "url":
        return <UrlField value={(fieldValue as string) || ""} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "phone":
        return <PhoneField value={fieldValue as any} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "multiselect":
        return <MultiSelectField value={fieldValue as any} onChange={onFieldChange} options={selectOptions} required={field.required} disabled={disabled} />
      case "rating":
        return <RatingField value={fieldValue as number} onChange={onFieldChange} required={field.required} disabled={disabled} maxRating={typeof opts.maxRating === "number" ? opts.maxRating : undefined} />
      case "button":
        return <ButtonField value={fieldValue as any} onChange={onFieldChange} required={field.required} disabled={disabled} />
      case "document_template":
        return (
          <DocumentTemplateField
            field={field}
            value={fieldValue}
            onChange={onFieldChange}
            tenantSlug={tenantSlug}
            allFields={definition?.fields}
            entryData={data || {}}
          />
        )
      default:
        return <Input value={(fieldValue as string) || ""} disabled={disabled} onChange={(e) => onFieldChange(e.target.value)} className="h-10 rounded-xl text-xs" />
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Memuat struktur komponen...
      </div>
    )
  }
  if (!definition) {
    return <div className="text-xs text-destructive">Komponen &quot;{componentSlug}&quot; tidak ditemukan.</div>
  }

  const renderInnerFields = (data: any, index: number | null = null) => {
    const form = { kind: "component", slug: definition.slug } as const
    const values = data ?? {}
    const visibleFields = definition.fields.filter(
      (field) => isStudioFieldEnabled(field) && isFieldVisible(field, values),
    )
    const assistFields = allowAi && !disabled ? visibleAiFields(visibleFields, values) : []
    const context = allowAi ? aiFormContext(visibleFields, values, form) : {}
    return (
      <div className="space-y-5 py-1">
        {visibleFields.map((field) => {
          const opts = parseFieldOptions(field.options)
          const relType = field.type === "relation" ? opts.relationType : null
          const isCompRepeatable = field.type === "component" && Boolean(opts.repeatable)
          const badge =
            relType && relType in RELATION_CARDINALITY_LABEL ? (
              <Badge
                variant="outline"
                className="text-[10px] font-medium px-1.5 py-0 h-4 border-border/70 text-muted-foreground"
              >
                {RELATION_CARDINALITY_LABEL[relType as RelationCardinality]}
              </Badge>
            ) : isCompRepeatable ? (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold px-1.5 py-0 h-4 bg-primary/5 text-primary border-primary/20"
              >
                Berulang
              </Badge>
            ) : null

          const aiAction =
            assistFields.includes(field) && fieldAiActions(field, form).length > 0 ? (
              <AIAssistantDialog
                tenantSlug={tenantSlug}
                form={form}
                field={field}
                value={values[field.slug]}
                context={context}
                onApply={(suggestion) =>
                  handleFieldChange(index, field.slug, applyAiFieldValue(field, values[field.slug], suggestion))
                }
              />
            ) : null

          return (
            <FieldFrame
              key={field.id}
              label={field.name}
              required={field.required}
              badge={badge}
              action={aiAction}
            >
              {renderInnerField(field, data, index, form, context)}
            </FieldFrame>
          )
        })}
      </div>
    )
  }

  const content = !repeatable ? (
    renderInnerFields(value)
  ) : (
    <div className="space-y-3">
      {(Array.isArray(value) ? value : []).map((item, idx, arr) => {
        const itemKey = getItemKey(item, idx)
        const isExpanded = expandedKeys.has(itemKey)
        const summary = getItemSummary(item)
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
              className="flex items-center justify-between gap-2 px-4 py-2.5 bg-muted/25 cursor-pointer hover:bg-muted/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => toggleExpand(itemKey)}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-bold text-foreground shrink-0">
                  {definition.name} #{idx + 1}
                </span>
                {summary && (
                  <span className="text-xs text-muted-foreground truncate">
                    — {summary}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {!disabled && (
                  <>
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
                  </>
                )}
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
              <CardContent className="pt-4 pb-5">
                {renderInnerFields(item, idx)}
              </CardContent>
            )}
          </Card>
        )
      })}
      {!disabled && (
        <Button
          type="button"
          variant="outline"
          className="w-full border-dashed border-2 hover:bg-primary/5 hover:border-primary/50 text-muted-foreground hover:text-primary transition-all rounded-xl h-10 cursor-pointer text-xs font-semibold"
          onClick={handleAddField}
        >
          <Plus className="h-4 w-4 mr-2" />
          Tambah {definition.name}
        </Button>
      )}
    </div>
  )

  return (
    <div className="space-y-2.5">
      {label && (
        <div className="flex items-center justify-between">
          {typeof label === "string" ? (
            <Label className="text-xs font-bold text-foreground">
              {label} {required && <span className="text-destructive">*</span>}
            </Label>
          ) : (
            label
          )}
          {repeatable && (
            <Badge variant="outline" className="text-[10px] font-semibold bg-primary/5 text-primary border-primary/20">
              Berulang
            </Badge>
          )}
        </div>
      )}

      {embedded ? (
        content
      ) : (
        <div className="bg-muted/20 rounded-2xl p-4 border border-border/70">
          {content}
        </div>
      )}
    </div>
  )
}
