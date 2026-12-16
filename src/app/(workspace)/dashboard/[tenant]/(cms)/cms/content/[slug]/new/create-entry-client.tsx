"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  Save,
  Send,
  FileText,
  CheckCircle2,
  Clock,
  Archive,
  Loader2,
  Layout,
  Calendar as CalendarIcon,
  AlertCircle,
  Sparkles,
  Search,
  RotateCcw,
} from "lucide-react"
import { useSession } from "next-auth/react"
import { isPlatformStaff } from "@/lib/platform-roles"
import { format } from "date-fns"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import { allowedInitialStatuses } from "@/lib/content-workflow-rules"

// Field Renderers
import { TextField } from "@/components/content/field-renderers/text-field"
import { TextareaField } from "@/components/content/field-renderers/textarea-field"
import { NumberField } from "@/components/content/field-renderers/number-field"
import { DateTimeField } from "@/components/content/field-renderers/datetime-field"
import { BooleanField } from "@/components/content/field-renderers/boolean-field"
import { DateField } from "@/components/content/field-renderers/date-field"
import { SelectField } from "@/components/content/field-renderers/select-field"
import { MediaField } from "@/components/content/field-renderers/media-field"
import { MediaMultipleField } from "@/components/content/field-renderers/media-multiple-field"
import { RichTextField } from "@/components/content/field-renderers/rich-text-field"
import { RelationSelectField } from "@/components/content/field-renderers/relation-select-field"
import { ComponentField } from "@/components/content/field-renderers/component-field"
import { ButtonField } from "@/components/content/field-renderers/button-field"
import { TagsField } from "@/components/content/field-renderers/tags-field"
import { AdvancedField } from "@/components/content/field-renderers/advanced-fields"
import { SlugField } from "@/components/content/field-renderers/slug-field"
import { UrlField } from "@/components/content/field-renderers/url-field"
import { PhoneField } from "@/components/content/field-renderers/phone-field"
import { MultiSelectField } from "@/components/content/field-renderers/multiselect-field"
import { RatingField } from "@/components/content/field-renderers/rating-field"
import { MarkdownField } from "@/components/content/field-renderers/markdown-field"
import { CurrencyField } from "@/components/content/field-renderers/currency-field"
import { DateRangeField } from "@/components/content/field-renderers/date-range-field"
import { DynamicZoneField } from "@/components/content/field-renderers/dynamic-zone-field"
import { PasswordField } from "@/components/content/field-renderers/password-field"
import { PercentField } from "@/components/content/field-renderers/percent-field"
import { IconField } from "@/components/content/field-renderers/icon-field"
import { SeoField } from "@/components/content/field-renderers/seo-field"
import { CodeField } from "@/components/content/field-renderers/code-field"
import { DocumentTemplateField } from "@/components/content/field-renderers/document-template-field"
import { ValidationField } from "@/components/content/field-renderers/validation-fields"
import { isFieldVisible } from "@/lib/field-visibility"
import { AIAssistantDialog } from "@/components/content/ai-assistant-dialog"
import { aiFormContext, applyAiFieldValue, applyAiSuggestions, type AiFieldValue } from "@/lib/content/field-ai"
import { roleMeets } from "@/lib/rbac/staff"
import { AISmartFill } from "@/components/content/ai-smart-fill"
import { LocalePicker } from "@/components/cms/locale-picker"
import { SEOAnalyzerPanel } from "@/components/cms/seo-analyzer-panel"
import { AiCopilotPanel } from "@/components/cms/ai-copilot-panel"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { createEntryAction } from "@/actions/content"

interface Field {
  id: string
  name: string
  slug: string
  type: string
  required: boolean
  options: any
  relationSlug?: string
}

interface ContentType {
  id: string
  name: string
  slug: string
  description: string | null
  fields: Field[]
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: any }> = {
  DRAFT: {
    label: "Draft",
    color: "bg-muted text-muted-foreground border-border/80",
    icon: FileText,
  },
  IN_REVIEW: {
    label: "In Review",
    color: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    icon: Clock,
  },
  APPROVED: {
    label: "Approved",
    color: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    icon: CheckCircle2,
  },
  SCHEDULED: {
    label: "Scheduled",
    color: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
    icon: Clock,
  },
  PUBLISHED: {
    label: "Published",
    color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    icon: CheckCircle2,
  },
  ARCHIVED: {
    label: "Archived",
    color: "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20",
    icon: Archive,
  },
  REJECTED: {
    label: "Rejected",
    color: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
    icon: AlertCircle,
  },
}

export default function CMSCreateEntryClient({
  tenantSlug,
  contentTypeSlug,
  initialContentType: contentType,
  initialIsLimitReached: isLimitReached,
  initialEntriesLimit: entriesLimit,
  userRole,
  customPermissions: initialCustomPermissions,
}: {
  tenantSlug: string
  contentTypeSlug: string
  initialContentType: ContentType
  initialIsLimitReached: boolean
  initialEntriesLimit: number
  userRole?: string
  customPermissions?: string[] | null
}) {
  const { data: session } = useSession()
  const router = useRouter()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const draftStorageKey = `sacms:draft:new:${tenantSlug}:${contentTypeSlug}`

  const [saving, setSaving] = useState(false)
  const [generatingSeo, setGeneratingSeo] = useState(false)
  const [formData, setFormData] = useState<Record<string, unknown>>({})
  const [entryStatus, setEntryStatus] = useState<string>("DRAFT")
  const [entryLocale, setEntryLocale] = useState<string>("id")
  const [scheduledAt, setScheduledAt] = useState<Date | undefined>(undefined)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [recoverableDraft, setRecoverableDraft] = useState<{ data: Record<string, unknown>; savedAt: number } | null>(null)

  const hasUnsavedChanges = useMemo(
    () =>
      Object.values(formData).some((v) => {
        if (v === undefined || v === null || v === "") return false
        if (Array.isArray(v)) return v.length > 0
        return true
      }),
    [formData],
  )

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey)
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed.data === "object" && Object.keys(parsed.data).length > 0) {
        setRecoverableDraft({ data: parsed.data, savedAt: parsed.savedAt || Date.now() })
      }
    } catch {
      // ignore invalid draft
    }
  }, [draftStorageKey])

  useEffect(() => {
    if (!hasUnsavedChanges) return
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(draftStorageKey, JSON.stringify({ data: formData, savedAt: Date.now() }))
      } catch {
        // ignore quota errors
      }
    }, 1200)
    return () => clearTimeout(timer)
  }, [formData, hasUnsavedChanges, draftStorageKey])

  useEffect(() => {
    if (!hasUnsavedChanges) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [hasUnsavedChanges])

  const tenantMembership = session?.user?.tenants?.find(
    (tenant) => tenant.slug === tenantSlug || tenant.id === tenantSlug,
  )
  const effectiveRole =
    userRole || (isPlatformStaff(session?.user?.role) ? "owner" : tenantMembership?.role || "viewer")
  const customPermissions =
    initialCustomPermissions !== undefined
      ? initialCustomPermissions
      : Array.isArray(tenantMembership?.customPermissions)
        ? (tenantMembership?.customPermissions as string[])
        : null

  const availableStatuses = useMemo(() => {
    return allowedInitialStatuses(effectiveRole, customPermissions)
  }, [effectiveRole, customPermissions])

  const canPublish = availableStatuses.includes("PUBLISHED")
  const canSchedule = availableStatuses.includes("SCHEDULED")

  const handleSave = useCallback(
    async (targetStatus: string) => {
      if (saving) return
      if (isLimitReached) {
        toast({
          variant: "destructive",
          title: "Batas Kuota Tercapai",
          description: "Tingkatkan paket untuk membuat entri baru.",
        })
        return
      }
      if (targetStatus === "SCHEDULED" && (!scheduledAt || scheduledAt.getTime() <= Date.now())) {
        toast({
          variant: "destructive",
          title: "Jadwal Belum Valid",
          description: "Pilih tanggal dan waktu publikasi yang akan datang.",
        })
        return
      }

      setSaving(true)
      setFieldErrors({})

      try {
        const res = await createEntryAction(tenantSlug, contentTypeSlug, {
          data: formData,
          status: targetStatus,
          locale: entryLocale,
          scheduledAt: targetStatus === "SCHEDULED" ? scheduledAt : undefined,
        })

        if (res.error) {
          let errorDesc = res.error
          if (res.details && typeof res.details === "object") {
            const nextErrors: Record<string, string> = {}
            for (const [k, v] of Object.entries(res.details)) {
              nextErrors[k] = String(v)
            }
            setFieldErrors(nextErrors)
            const detailList = Object.entries(nextErrors)
              .map(([k, v]) => `${k}: ${v}`)
              .join(", ")
            if (detailList) errorDesc = `${res.error} (${detailList})`
          }
          toast({ variant: "destructive", title: "Gagal Menyimpan", description: errorDesc })
        } else {
          try {
            localStorage.removeItem(draftStorageKey)
          } catch {
            // ignore
          }
          toast({
            title: targetStatus === "PUBLISHED" ? "Entri Berhasil Dipublikasikan" : "Entri Berhasil Disimpan",
            description: `Data untuk ${contentType?.name || "konten"} berhasil dibuat.`,
          })
          router.push(`/dashboard/${tenantSlug}/cms/content/${contentTypeSlug}`)
          router.refresh()
        }
      } catch (error: any) {
        toast({
          variant: "destructive",
          title: "Terjadi Kesalahan",
          description: error.message || "Gagal menghubungi server",
        })
      } finally {
        setSaving(false)
      }
    },
    [saving, isLimitReached, scheduledAt, tenantSlug, contentTypeSlug, formData, entryLocale, draftStorageKey, contentType?.name, router],
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault()
        if (!saving && !isLimitReached) {
          void handleSave(entryStatus)
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [saving, isLimitReached, entryStatus, handleSave])

  const handleFieldChange = (slug: string, value: unknown) => {
    setFormData((prev) => ({
      ...prev,
      [slug]: value,
    }))
    if (fieldErrors[slug]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[slug]
        return next
      })
    }
  }

  const aiForm = useMemo(() => ({ kind: "contentType", slug: contentTypeSlug } as const), [contentTypeSlug])
  const aiFields = useMemo(() => contentType?.fields || [], [contentType?.fields])
  const aiContext = useMemo(() => aiFormContext(aiFields, formData, aiForm), [aiFields, formData, aiForm])
  const canUseAi = roleMeets(effectiveRole, "editor")
  const seoField = useMemo(() => aiFields.find((f) => f.type === "seo"), [aiFields])

  const handleSmartFill = (suggestions: Record<string, AiFieldValue>) => {
    setFormData((current) => applyAiSuggestions(aiFields, current, suggestions, aiForm))
  }

  const handleGenerateSeoWithAi = async () => {
    if (!canUseAi || !seoField || generatingSeo) return
    setGeneratingSeo(true)
    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/content-assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "seo",
          form: aiForm,
          fieldSlug: seoField.slug,
          context: aiContext,
        }),
      })
      const payload = await res.json()
      if (!res.ok || !payload.content) {
        throw new Error(payload.error || "Gagal membuat meta SEO.")
      }
      setFormData((current) => ({
        ...current,
        [seoField.slug]: applyAiFieldValue(seoField, current[seoField.slug], payload.content),
      }))
      toast({ title: "Meta SEO Dihasilkan", description: "Judul dan deskripsi meta telah diisi otomatis oleh AI." })
    } catch (err: any) {
      toast({ variant: "destructive", title: "AI SEO Gagal", description: err.message })
    } finally {
      setGeneratingSeo(false)
    }
  }

  const renderField = (field: Field) => {
    const value = formData[field.slug]
    const error = fieldErrors[field.slug]

    const renderLabelWithAI = () => (
      <div className="flex items-center justify-between">
        <Label className={cn("text-xs font-bold flex items-center gap-1", error ? "text-destructive" : "text-foreground")}>
          {field.name}
          {field.required && <span className="text-destructive">*</span>}
        </Label>
        {canUseAi && !saving && (
          <AIAssistantDialog
            tenantSlug={tenantSlug}
            form={aiForm}
            field={field}
            value={value}
            context={aiContext}
            onApply={(suggestion) =>
              setFormData((current) => ({
                ...current,
                [field.slug]: applyAiFieldValue(field, current[field.slug], suggestion),
              }))
            }
          />
        )}
      </div>
    )

    const wrapWithError = (node: React.ReactNode) => (
      <div className="space-y-1.5">
        {node}
        {error && (
          <p role="alert" className="text-xs font-medium text-destructive flex items-center gap-1">
            <AlertCircle className="h-3 w-3 shrink-0" />
            {error}
          </p>
        )}
      </div>
    )

    switch (field.type) {
      case "text":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <TextField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "slug": {
        const targetFieldSlug = typeof field.options?.targetField === "string" ? field.options.targetField : undefined
        const sourceValue =
          (targetFieldSlug ? (formData[targetFieldSlug] as string) : undefined) ||
          (formData.title as string) ||
          (formData.judul as string) ||
          (formData.name as string)
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <SlugField
              value={value as string}
              onChange={(v) => handleFieldChange(field.slug, v)}
              required={field.required}
              sourceValue={sourceValue}
            />
          </>,
        )
      }

      case "textarea":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <TextareaField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "richText":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <RichTextField
              value={value as string}
              onChange={(v) => handleFieldChange(field.slug, v)}
              disabled={saving}
              tenantSlug={canUseAi ? tenantSlug : undefined}
              fieldSlug={field.slug}
              formTarget={aiForm}
              aiContext={aiContext}
            />
          </>,
        )

      case "markdown":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <MarkdownField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} />
          </>,
        )

      case "number":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <NumberField value={value as number} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "currency":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <CurrencyField value={value as number} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "boolean":
        return wrapWithError(
          <BooleanField label={field.name} value={value as boolean} onChange={(v) => handleFieldChange(field.slug, v)} />,
        )

      case "date":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <DateField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "dateRange":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <DateRangeField value={value as any} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "datetime":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <DateTimeField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} type="datetime" />
          </>,
        )

      case "time":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <DateTimeField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} type="time" />
          </>,
        )

      case "email":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <ValidationField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} type="email" />
          </>,
        )

      case "uid":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <ValidationField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} type="uid" />
          </>,
        )

      case "select":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <SelectField
              value={value as string}
              onChange={(v) => handleFieldChange(field.slug, v)}
              options={field.options?.choices || field.options?.options || field.options || []}
              required={field.required}
            />
          </>,
        )

      case "multiselect":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <MultiSelectField
              value={value as string[]}
              onChange={(v) => handleFieldChange(field.slug, v)}
              options={field.options?.choices || field.options?.options || field.options || []}
              required={field.required}
            />
          </>,
        )

      case "tags":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <TagsField
              value={Array.isArray(value) ? value : typeof value === "string" && value ? [value] : []}
              onChange={(v) => handleFieldChange(field.slug, v)}
            />
          </>,
        )

      case "media":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <MediaField value={value as any} onChange={(v) => handleFieldChange(field.slug, v)} tenantSlug={tenantSlug} type="image" />
          </>,
        )

      case "file":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <MediaField value={value as any} onChange={(v) => handleFieldChange(field.slug, v)} tenantSlug={tenantSlug} type="file" />
          </>,
        )

      case "mediaMultiple":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <MediaMultipleField value={Array.isArray(value) ? value : []} onChange={(v) => handleFieldChange(field.slug, v)} tenantSlug={tenantSlug} />
          </>,
        )

      case "relation": {
        const isMultiple =
          field.options?.relationType === "oneToMany" ||
          field.options?.relationType === "manyToMany" ||
          field.options?.multiple === true
        const targetSlug = field.relationSlug || field.options?.targetSlug || ""
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <RelationSelectField
              value={value as any}
              onChange={(v) => handleFieldChange(field.slug, v)}
              targetSlug={targetSlug}
              targetModel={field.options?.targetModel}
              tenantSlug={tenantSlug}
              required={field.required}
              multiple={isMultiple}
              relationType={field.options?.relationType}
            />
          </>,
        )
      }

      case "component":
        return wrapWithError(
          <ComponentField
            allowAi={canUseAi && !saving}
            label={field.name}
            componentSlug={field.options?.componentSlug}
            value={value}
            onChange={(v) => handleFieldChange(field.slug, v)}
            tenantSlug={tenantSlug}
            repeatable={field.options?.repeatable}
          />,
        )

      case "repeater":
        return wrapWithError(
          <DynamicZoneField
            allowAi={canUseAi && !saving}
            label={field.name}
            allowedComponents={field.options?.allowedComponents || []}
            value={value as any}
            onChange={(v) => handleFieldChange(field.slug, v)}
            tenantSlug={tenantSlug}
          />,
        )

      case "json":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <AdvancedField type="json" value={value} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "color":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <AdvancedField type="color" value={value} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "location":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <AdvancedField type="location" value={value} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "url":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <UrlField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "phone":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <PhoneField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "password":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <PasswordField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "rating":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <RatingField value={value as number} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "percent":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <PercentField value={value as any} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "icon":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <IconField value={value as string} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "seo":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <SeoField
              value={value as any}
              onChange={(v) => handleFieldChange(field.slug, v)}
              required={field.required}
              tenantSlug={tenantSlug}
            />
          </>,
        )

      case "code":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <CodeField value={value as any} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "button":
        return wrapWithError(
          <>
            {renderLabelWithAI()}
            <ButtonField value={value as any} onChange={(v) => handleFieldChange(field.slug, v)} required={field.required} />
          </>,
        )

      case "document_template":
        return wrapWithError(
          <>
            <Label className="text-xs font-bold text-foreground">{field.name}</Label>
            <DocumentTemplateField
              field={field}
              value={value}
              onChange={(v) => handleFieldChange(field.slug, v)}
              tenantSlug={tenantSlug}
              contentTypeSlug={contentTypeSlug}
              allFields={contentType?.fields || []}
              entryData={formData}
            />
          </>,
        )

      default:
        return wrapWithError(
          <>
            <Label className="text-xs font-bold text-foreground">{field.name}</Label>
            <Input
              className="h-9 rounded-xl text-xs bg-background border-border/80"
              value={(value as string) || ""}
              onChange={(e) => handleFieldChange(field.slug, e.target.value)}
            />
          </>,
        )
    }
  }

  const statusCfg = STATUS_CONFIG[entryStatus] || STATUS_CONFIG.DRAFT
  const StatusIcon = statusCfg.icon

  return (
    <div className="flex flex-1 flex-col w-full">
      {confirmDialog}
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        {/* Sticky Action Bar */}
        <div className="sticky top-0 z-20 border-b border-border/70 bg-background/90 backdrop-blur-md">
          <div className="px-4 md:px-6 lg:px-8 py-3 w-full max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Button
                variant="outline"
                size="icon"
                aria-label="Kembali ke daftar entri"
                onClick={async () => {
                  if (hasUnsavedChanges) {
                    const proceed = await confirm({
                      title: "Perubahan belum disimpan",
                      description: "Tinggalkan halaman ini tanpa menyimpan draf baru?",
                      confirmLabel: "Tinggalkan",
                    })
                    if (!proceed) return
                  }
                  router.push(`/dashboard/${tenantSlug}/cms/content/${contentTypeSlug}`)
                }}
                className="h-9 w-9 rounded-xl border-border/80 hover:bg-muted shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-lg lg:text-2xl font-black tracking-tight text-foreground truncate">
                    Buat {contentType?.name || "Entri Baru"}
                  </h1>
                  <Badge className={cn("text-[10px] font-bold uppercase rounded-md", statusCfg.color)}>
                    <StatusIcon className="mr-1 h-3 w-3" />
                    {statusCfg.label}
                  </Badge>
                  {hasUnsavedChanges && (
                    <Badge variant="outline" className="text-[10px] font-bold border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10">
                      Draf lokal
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                  Entri baru untuk <code className="font-mono font-bold text-foreground">{contentTypeSlug}</code> · Ctrl+S untuk menyimpan
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {contentType && canUseAi && !saving && (
                <AISmartFill
                  form={aiForm}
                  tenantSlug={tenantSlug}
                  contentTypeName={contentType.name}
                  schema={contentType.fields || []}
                  onApply={handleSmartFill}
                  currentValues={formData}
                />
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSave(entryStatus)}
                disabled={saving || isLimitReached}
                className="rounded-xl h-9 text-xs font-bold border-border/80"
              >
                {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}
                {entryStatus === "DRAFT" ? "Simpan Draft" : `Simpan (${statusCfg.label})`}
              </Button>

              {canPublish && (
                <Button
                  size="sm"
                  onClick={() => handleSave("PUBLISHED")}
                  disabled={saving || isLimitReached}
                  className="rounded-xl h-9 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                >
                  {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />}
                  Publikasikan
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-5">
          {recoverableDraft && (
            <div className="p-3.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>
                  Ditemukan draf entri baru yang belum disimpan ({format(new Date(recoverableDraft.savedAt), "dd MMM HH:mm")}). Pulihkan?
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => {
                    try {
                      localStorage.removeItem(draftStorageKey)
                    } catch {
                      // ignore
                    }
                    setRecoverableDraft(null)
                  }}
                >
                  Abaikan
                </Button>
                <Button
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => {
                    setFormData(recoverableDraft.data)
                    setRecoverableDraft(null)
                  }}
                >
                  Pulihkan
                </Button>
              </div>
            </div>
          )}

          {isLimitReached && (
            <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl flex items-center gap-3 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <div className="font-medium">
                Workspace Anda telah mencapai batas kuota entri konten ({entriesLimit} entri). Anda tidak dapat membuat entri baru sampai kuota ditingkatkan.
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <Card className="rounded-2xl border-border/80 shadow-xs bg-card">
                <CardHeader className="pb-4 border-b border-border/60">
                  <div>
                    <CardTitle className="text-base font-bold text-foreground">Data Isian Konten</CardTitle>
                    <CardDescription className="text-xs">
                      Lengkapi seluruh kolom atribut yang diperlukan untuk entri ini.
                    </CardDescription>
                  </div>
                </CardHeader>

                <CardContent className="p-6 space-y-5">
                  <fieldset className="space-y-5" disabled={saving}>
                    {(() => {
                      const visibleFields = (contentType?.fields || []).filter((f: any) => {
                        if (f.showInCms === false) return false
                        if (typeof f.options === "object" && f.options !== null && f.options.showInCms === false) return false
                        if (!isFieldVisible(f, formData)) return false
                        return true
                      })

                      if (visibleFields.length > 0) {
                        return visibleFields.map((field: any) => (
                          <div key={field.id} className="space-y-1">
                            {renderField(field)}
                          </div>
                        ))
                      }

                      return (
                        <div className="py-12 text-center text-muted-foreground">
                          <Layout className="h-8 w-8 mx-auto mb-2 opacity-50" />
                          <p className="text-sm font-semibold">Tidak ada kolom yang ditampilkan di CMS</p>
                          <p className="text-xs mt-1">Aktifkan &quot;Tampilkan di CMS&quot; melalui Content Type Builder.</p>
                        </div>
                      )
                    })()}
                  </fieldset>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              <Tabs defaultValue="workflow" className="w-full">
                <TabsList className={cn("grid w-full rounded-xl h-10 p-1", canUseAi ? "grid-cols-3" : "grid-cols-2")}>
                  <TabsTrigger value="workflow" className="rounded-lg text-xs font-bold gap-1">
                    <Clock className="h-3.5 w-3.5" /> Workflow
                  </TabsTrigger>
                  <TabsTrigger value="seo" className="rounded-lg text-xs font-bold gap-1">
                    <Search className="h-3.5 w-3.5" /> SEO
                  </TabsTrigger>
                  {canUseAi && (
                    <TabsTrigger value="copilot" className="rounded-lg text-xs font-bold gap-1">
                      <Sparkles className="h-3.5 w-3.5" /> Copilot
                    </TabsTrigger>
                  )}
                </TabsList>

                <TabsContent value="workflow" className="mt-4">
                  <Card className="rounded-2xl border-border/80 shadow-xs bg-card">
                    <CardHeader className="pb-3 border-b border-border/60">
                      <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                        <Clock className="h-4 w-4 text-primary" /> Pengaturan Alur Kerja
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 space-y-4">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold text-foreground">Bahasa / Locale</Label>
                        <LocalePicker value={entryLocale} onValueChange={setEntryLocale} disabled={saving} />
                        <p className="text-[11px] text-muted-foreground">
                          Default: Bahasa Indonesia (<span className="font-mono font-bold text-foreground">id</span>). Pilih dari 115+ bahasa dunia.
                        </p>
                      </div>

                      <div className="space-y-1.5 pt-3 border-t border-border/60">
                        <Label className="text-xs font-bold text-foreground">Status Awal</Label>
                        <Select value={entryStatus} onValueChange={setEntryStatus} disabled={saving}>
                          <SelectTrigger className="h-9 rounded-xl text-xs font-bold bg-background border-border/80">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="rounded-xl border-border">
                            {availableStatuses.map((st) => (
                              <SelectItem key={st} value={st} className="text-xs font-medium">
                                {STATUS_CONFIG[st]?.label || st}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-[11px] text-muted-foreground">
                          Pilih status tahap awal publikasi sesuai hak peran Anda (
                          <span className="capitalize font-bold text-foreground">{effectiveRole}</span>).
                        </p>
                      </div>

                      {canSchedule && entryStatus === "SCHEDULED" && (
                        <div className="space-y-2 pt-3 border-t border-border/60">
                          <Label htmlFor="publication-schedule" className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            <CalendarIcon className="h-3.5 w-3.5 text-purple-500" /> Jadwal Publikasi Otomatis
                          </Label>
                          <Input
                            id="publication-schedule"
                            type="datetime-local"
                            value={scheduledAt ? format(scheduledAt, "yyyy-MM-dd'T'HH:mm") : ""}
                            onChange={(event) =>
                              setScheduledAt(event.currentTarget.value ? new Date(event.currentTarget.value) : undefined)
                            }
                            disabled={saving}
                            className="h-9 rounded-xl text-xs border-border/80"
                          />
                        </div>
                      )}

                      <div className="pt-3 border-t border-border/60">
                        <Button
                          className="w-full h-10 font-bold rounded-xl text-xs bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs"
                          onClick={() => handleSave(entryStatus)}
                          disabled={saving || isLimitReached}
                        >
                          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                          Simpan &amp; Selesaikan
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="seo" className="mt-4">
                  <Card className="rounded-2xl border-border/80 shadow-xs bg-card">
                    <CardContent className="p-4">
                      <SEOAnalyzerPanel
                        data={formData}
                        fields={aiFields}
                        onGenerateSeoWithAi={canUseAi && seoField ? handleGenerateSeoWithAi : undefined}
                        generatingSeo={generatingSeo}
                      />
                    </CardContent>
                  </Card>
                </TabsContent>

                {canUseAi && (
                  <TabsContent value="copilot" className="mt-4">
                    <Card className="rounded-2xl border-border/80 shadow-xs bg-card">
                      <CardContent className="p-4">
                        <AiCopilotPanel
                          tenantSlug={tenantSlug}
                          form={aiForm}
                          contentTypeName={contentType.name}
                          fields={aiFields}
                          formData={formData}
                          disabled={saving}
                          onApplySuggestions={handleSmartFill}
                          onGenerateSeo={seoField ? handleGenerateSeoWithAi : undefined}
                          generatingSeo={generatingSeo}
                        />
                      </CardContent>
                    </Card>
                  </TabsContent>
                )}
              </Tabs>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
