"use client"

import * as React from "react"
import { useId } from "react"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { FieldFrame } from "@/components/content/field-frame"
import { AIAssistantDialog } from "@/components/content/ai-assistant-dialog"
import { applyAiFieldValue, type AiFormTarget } from "@/lib/content/field-ai"
import { humanizeSlug, resolveRelationTargetSlug } from "@/lib/relation-labels"
import { TextField } from "@/components/content/field-renderers/text-field"
import { TextareaField } from "@/components/content/field-renderers/textarea-field"
import { NumberField } from "@/components/content/field-renderers/number-field"
import { BooleanField } from "@/components/content/field-renderers/boolean-field"
import { DateField } from "@/components/content/field-renderers/date-field"
import { DateTimeField } from "@/components/content/field-renderers/datetime-field"
import { SelectField } from "@/components/content/field-renderers/select-field"
import { MediaField } from "@/components/content/field-renderers/media-field"
import { MediaMultipleField } from "@/components/content/field-renderers/media-multiple-field"
import { SlugField } from "@/components/content/field-renderers/slug-field"
import { RichTextField } from "@/components/content/field-renderers/rich-text-field"
import {
  RelationSelectField,
  RELATION_CARDINALITY_LABEL,
  type RelationCardinality,
} from "@/components/content/field-renderers/relation-select-field"
import { ValidationField } from "@/components/content/field-renderers/validation-fields"
import { AdvancedField } from "@/components/content/field-renderers/advanced-fields"
import { ComponentField } from "@/components/content/field-renderers/component-field"
import { DynamicZoneField } from "@/components/content/field-renderers/dynamic-zone-field"
import { TagsField } from "@/components/content/field-renderers/tags-field"
import { UrlField } from "@/components/content/field-renderers/url-field"
import { PhoneField } from "@/components/content/field-renderers/phone-field"
import { MultiSelectField } from "@/components/content/field-renderers/multiselect-field"
import { PasswordField } from "@/components/content/field-renderers/password-field"
import { RatingField } from "@/components/content/field-renderers/rating-field"
import { ButtonField } from "@/components/content/field-renderers/button-field"
import { MarkdownField } from "@/components/content/field-renderers/markdown-field"
import { CurrencyField } from "@/components/content/field-renderers/currency-field"
import { DateRangeField } from "@/components/content/field-renderers/date-range-field"
import { PercentField } from "@/components/content/field-renderers/percent-field"
import { IconField } from "@/components/content/field-renderers/icon-field"
import { SeoField } from "@/components/content/field-renderers/seo-field"
import { CodeField } from "@/components/content/field-renderers/code-field"
import { DocumentTemplateField } from "@/components/content/field-renderers/document-template-field"

export interface DynamicSchemaField {
  id: string
  name: string
  slug: string
  type: string
  required: boolean
  unique?: boolean
  relationSlug?: string | null
  showInCms?: boolean
  options?: any
}

interface DynamicFieldRendererProps {
  field: DynamicSchemaField
  value: unknown
  onChange: (value: unknown) => void
  formData: Record<string, unknown>
  allFields?: DynamicSchemaField[]
  tenantSlug: string
  contentTypeSlug?: string
  entryId?: string
  isEditMode?: boolean
  disabled?: boolean
  error?: string
  canUseAi?: boolean
  aiForm?: AiFormTarget
  aiContext?: Record<string, string>
}

function parseOpts(raw: unknown): Record<string, any> {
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

/**
 * Unified 36-type field renderer used across Create Entry, Edit Entry,
 * and Single Type editors. Guarantees a single clean label row via FieldFrame,
 * zero double headers/boxes, consistent required `*`, `disabled`, and inline errors.
 */
export function DynamicFieldRenderer({
  field,
  value,
  onChange,
  formData,
  allFields,
  tenantSlug,
  contentTypeSlug,
  entryId,
  isEditMode = false,
  disabled = false,
  error,
  canUseAi = false,
  aiForm,
  aiContext,
}: DynamicFieldRendererProps) {
  const inputId = useId()
  const opts = parseOpts(field.options)
  const relType = field.type === "relation" ? opts.relationType : null
  const relTargetSlug = field.type === "relation" ? resolveRelationTargetSlug(field) : ""
  const isMemberTarget = opts.targetModel === "member"
  const isRepeatableComponent = field.type === "component" && Boolean(opts.repeatable)

  const badge =
    relType && relType in RELATION_CARDINALITY_LABEL ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge
            variant="outline"
            className="text-[10px] font-medium px-1.5 py-0 h-4 border-border/70 text-muted-foreground"
          >
            {RELATION_CARDINALITY_LABEL[relType as RelationCardinality]}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          {`Relasi ${RELATION_CARDINALITY_LABEL[relType as RelationCardinality]} ke ${
            isMemberTarget ? "Member" : humanizeSlug(relTargetSlug) || "target"
          }`}
        </TooltipContent>
      </Tooltip>
    ) : isRepeatableComponent ? (
      <Badge
        variant="outline"
        className="text-[10px] font-semibold px-1.5 py-0 h-4 bg-primary/5 text-primary border-primary/20"
      >
        Berulang
      </Badge>
    ) : null

  const aiAction =
    canUseAi && !disabled && aiForm ? (
      <AIAssistantDialog
        tenantSlug={tenantSlug}
        form={aiForm}
        field={field}
        value={value}
        context={aiContext || {}}
        onApply={(suggestion) => onChange(applyAiFieldValue(field, value, suggestion))}
      />
    ) : null

  const selectChoices = opts.choices || opts.options || (Array.isArray(field.options) ? field.options : [])

  const renderControl = () => {
    switch (field.type) {
      case "text":
        return (
          <TextField
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "slug": {
        const targetFieldSlug = typeof opts.targetField === "string" ? opts.targetField : undefined
        const sourceValue =
          (targetFieldSlug ? (formData[targetFieldSlug] as string) : undefined) ||
          (formData.title as string) ||
          (formData.judul as string) ||
          (formData.name as string)
        return (
          <SlugField
            id={inputId}
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            sourceValue={sourceValue}
          />
        )
      }

      case "textarea":
        return (
          <TextareaField
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "richText":
        return (
          <RichTextField
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            tenantSlug={canUseAi && !disabled ? tenantSlug : undefined}
            fieldSlug={field.slug}
            formTarget={aiForm}
            aiContext={aiContext}
          />
        )

      case "markdown":
        return (
          <MarkdownField
            id={inputId}
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "number":
      case "integer":
      case "decimal":
      case "float":
      case "biginteger":
        return (
          <NumberField
            value={value as any}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            type={field.type as any}
          />
        )

      case "currency":
        return (
          <CurrencyField
            value={value as number}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            currency={typeof opts.currency === "string" ? opts.currency : undefined}
          />
        )

      case "percent":
        return (
          <PercentField
            value={value as any}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            min={typeof opts.min === "number" ? opts.min : undefined}
            max={typeof opts.max === "number" ? opts.max : undefined}
            step={typeof opts.step === "number" ? opts.step : undefined}
          />
        )

      case "boolean":
        return (
          <BooleanField
            id={inputId}
            value={Boolean(value)}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            showStatusLabel
          />
        )

      case "date":
        return (
          <DateField
            value={(value as string) || null}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "dateRange":
        return (
          <DateRangeField
            value={value as any}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "datetime":
      case "timestamp":
      case "time":
        return (
          <DateTimeField
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            type={field.type as any}
          />
        )

      case "email":
        return (
          <ValidationField
            id={inputId}
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            type="email"
          />
        )

      case "uid":
        return (
          <ValidationField
            id={inputId}
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            type="uid"
          />
        )

      case "select":
        return (
          <SelectField
            value={(value as string) || ""}
            onChange={onChange}
            options={selectChoices}
            required={field.required}
            disabled={disabled}
            error={error}
            jsonPath={typeof opts.jsonPath === "string" ? opts.jsonPath : undefined}
            tenantSlug={tenantSlug}
          />
        )

      case "multiselect":
        return (
          <MultiSelectField
            value={Array.isArray(value) ? (value as string[]) : []}
            onChange={onChange}
            options={selectChoices}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "tags":
        return (
          <TagsField
            value={Array.isArray(value) ? (value as string[]) : typeof value === "string" && value ? [value] : []}
            onChange={onChange}
            disabled={disabled}
          />
        )

      case "media":
        return (
          <MediaField
            value={(value as string) || null}
            onChange={onChange}
            tenantSlug={tenantSlug}
            type="image"
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "file":
        return (
          <MediaField
            value={(value as string) || null}
            onChange={onChange}
            tenantSlug={tenantSlug}
            type="file"
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "mediaMultiple":
      case "media_multiple":
        return (
          <MediaMultipleField
            value={Array.isArray(value) ? (value as string[]) : []}
            onChange={onChange}
            tenantSlug={tenantSlug}
            required={field.required}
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
            id={inputId}
            value={value as any}
            onChange={onChange}
            targetSlug={relTargetSlug}
            targetModel={opts.targetModel}
            displayField={opts.displayField}
            subtitleField={opts.subtitleField}
            tenantSlug={tenantSlug}
            required={field.required}
            disabled={disabled}
            multiple={isMultiple}
            relationType={opts.relationType}
            error={error}
            hideHeader
          />
        )
      }

      case "component":
        return (
          <ComponentField
            allowAi={canUseAi && !disabled}
            label={null}
            componentSlug={opts.componentSlug}
            value={value}
            onChange={onChange}
            tenantSlug={tenantSlug}
            repeatable={Boolean(opts.repeatable)}
            disabled={disabled}
          />
        )

      case "repeater":
      case "dynamicZone":
      case "dynamic_zone":
        return (
          <DynamicZoneField
            allowAi={canUseAi && !disabled}
            label={null}
            allowedComponents={opts.allowedComponents || []}
            value={(value as any[]) || []}
            onChange={onChange}
            tenantSlug={tenantSlug}
            disabled={disabled}
          />
        )

      case "json":
      case "color":
      case "location":
        return (
          <AdvancedField
            type={field.type}
            value={value}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "url":
        return (
          <UrlField
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "phone":
        return (
          <PhoneField
            value={(value as any) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "password":
        return (
          <PasswordField
            id={inputId}
            value={(value as string) || ""}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            isEditMode={isEditMode}
          />
        )

      case "rating":
        return (
          <RatingField
            value={(value as number) ?? null}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
            maxRating={typeof opts.maxRating === "number" ? opts.maxRating : undefined}
          />
        )

      case "icon":
        return (
          <IconField
            value={value as string}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
          />
        )

      case "seo":
        return (
          <SeoField
            value={value as any}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            tenantSlug={tenantSlug}
          />
        )

      case "code":
        return (
          <CodeField
            value={value as any}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
          />
        )

      case "button":
        return (
          <ButtonField
            value={value as any}
            onChange={onChange}
            required={field.required}
            disabled={disabled}
            error={error}
          />
        )

      case "document_template":
        return (
          <DocumentTemplateField
            field={field}
            value={value}
            onChange={onChange}
            tenantSlug={tenantSlug}
            contentTypeSlug={contentTypeSlug}
            entryId={entryId}
            allFields={allFields}
            entryData={formData}
          />
        )

      default:
        return (
          <Input
            id={inputId}
            value={(value as string) || ""}
            onChange={(e) => onChange(e.target.value)}
            required={field.required}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            className="h-10 rounded-xl text-xs"
          />
        )
    }
  }

  return (
    <FieldFrame
      label={field.name}
      htmlFor={inputId}
      required={field.required}
      badge={badge}
      action={aiAction}
      error={error}
    >
      {renderControl()}
    </FieldFrame>
  )
}
