"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  Save,
  FileText,
  CheckCircle2,
  Clock,
  Archive,
  Loader2,
  Layout,
  Calendar as CalendarIcon,
  Eye,
  AlertCircle,
  Sparkles,
  Search,
  RefreshCw,
  RotateCcw,
  Lock,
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
import { allowedUserTransitions, isWorkflowStatus } from "@/lib/content-workflow-rules"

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
import { ContentHistorySidebar } from "@/components/cms/content-history-sidebar"
import { ReviewerAssignment } from "@/components/cms/reviewer-assignment"
import { SEOAnalyzerPanel } from "@/components/cms/seo-analyzer-panel"
import { AiCopilotPanel } from "@/components/cms/ai-copilot-panel"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { getEntryAction, updateEntryAction } from "@/actions/content"

interface Field {
  id: string
  name: string
  slug: string
  type: string
  required: boolean
  localizable?: boolean
  options: any
  relationSlug?: string
}

interface ContentType {
  id: string
  name: string
  slug: string
  description: string | null
  docxTemplateUrl?: string | null
  fields: Field[]
}

interface SavedEntry {
  id: string
  data: unknown
  status: string
  scheduledAt: Date | string | null
  updatedAt: Date | string
  createdBy?: string | null
}

function readEntryData(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value)
    } catch {
      return {}
    }
  }
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function previewLink(value?: string) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null
  } catch {
    return null
  }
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

export default function CMSEditEntryClient({
  tenantSlug,
  contentTypeSlug,
  entryId,
  initialEntry,
  initialContentType: contentType,
  previewUrl,
  userRole,
  currentUserId,
  customPermissions: initialCustomPermissions,
}: {
  tenantSlug: string
  contentTypeSlug: string
  entryId: string
  initialEntry: SavedEntry
  initialContentType: ContentType
  previewUrl?: string
  userRole?: string
  currentUserId?: string
  customPermissions?: string[] | null
}) {
  const { data: session } = useSession()
  const router = useRouter()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const draftStorageKey = `sacms:draft:edit:${tenantSlug}:${contentTypeSlug}:${entryId}`

  const [saving, setSaving] = useState(false)
  const [generatingSeo, setGeneratingSeo] = useState(false)
  const [savedEntry, setSavedEntry] = useState<SavedEntry | null>(initialEntry)
  const [savedData, setSavedData] = useState(() => readEntryData(initialEntry.data))
  const [formData, setFormData] = useState(savedData)
  const [entryStatus, setEntryStatus] = useState(initialEntry.status)
  const [savedLocale, setSavedLocale] = useState<string>((initialEntry as any).locale || "id")
  const [entryLocale, setEntryLocale] = useState<string>((initialEntry as any).locale || "id")
  const [scheduledAt, setScheduledAt] = useState<Date | undefined>(() =>
    initialEntry.scheduledAt ? new Date(initialEntry.scheduledAt) : undefined,
  )
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [conflictDetected, setConflictDetected] = useState(false)
  const [recoverableDraft, setRecoverableDraft] = useState<{ data: Record<string, unknown>; savedAt: number } | null>(null)

  const persistedStatus = savedEntry?.status ?? "DRAFT"
  const savedSchedule = savedEntry?.scheduledAt ? new Date(savedEntry.scheduledAt).getTime() : undefined
  const hasUnsavedChanges =
    formData !== savedData ||
    entryStatus !== persistedStatus ||
    entryLocale !== savedLocale ||
    scheduledAt?.getTime() !== savedSchedule
  const livePreview = previewLink(previewUrl)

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

  const activeUserId = currentUserId || session?.user?.id
  const canEditEntry = useMemo(() => {
    if (isPlatformStaff(session?.user?.role)) return true
    if (roleMeets(effectiveRole, "editor")) return true
    if (customPermissions?.includes("content.update")) return true
    if (effectiveRole === "author" || effectiveRole === "contributor") {
      return Boolean(savedEntry?.createdBy && activeUserId && savedEntry.createdBy === activeUserId)
    }
    return false
  }, [session?.user?.role, effectiveRole, customPermissions, savedEntry?.createdBy, activeUserId])

  const busy = saving || !canEditEntry

  const applyEntry = useCallback(
    (entry: SavedEntry | null, data: Record<string, unknown>) => {
      setSavedEntry(entry)
      setSavedData(data)
      setFormData(data)
      setEntryStatus(entry?.status ?? "DRAFT")
      const nextLocale = (entry as any)?.locale
      if (typeof nextLocale === "string" && nextLocale) {
        setSavedLocale(nextLocale)
        setEntryLocale(nextLocale)
      }
      setScheduledAt(entry?.scheduledAt ? new Date(entry.scheduledAt) : undefined)
      setFieldErrors({})
      setConflictDetected(false)
      try {
        localStorage.removeItem(draftStorageKey)
      } catch {
        // ignore storage errors
      }
      setRecoverableDraft(null)
    },
    [draftStorageKey],
  )

  // Check for recoverable localStorage draft on mount
  useEffect(() => {
    if (!canEditEntry) return
    try {
      const raw = localStorage.getItem(draftStorageKey)
      if (!raw) return
      const parsed = JSON.parse(raw)
      const serverUpdatedMs = initialEntry.updatedAt ? new Date(initialEntry.updatedAt).getTime() : 0
      if (parsed && typeof parsed.data === "object" && parsed.savedAt > serverUpdatedMs) {
        if (JSON.stringify(parsed.data) !== JSON.stringify(readEntryData(initialEntry.data))) {
          setRecoverableDraft({ data: parsed.data, savedAt: parsed.savedAt })
        }
      }
    } catch {
      // ignore invalid draft JSON
    }
  }, [draftStorageKey, initialEntry.data, initialEntry.updatedAt, canEditEntry])

  // Debounced autosave to localStorage while dirty
  useEffect(() => {
    if (!hasUnsavedChanges || !canEditEntry) return
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(draftStorageKey, JSON.stringify({ data: formData, savedAt: Date.now() }))
      } catch {
        // quota exceeded or disabled
      }
    }, 1200)
    return () => clearTimeout(timer)
  }, [formData, hasUnsavedChanges, canEditEntry, draftStorageKey])

  // Warn before closing tab with unsaved changes
  useEffect(() => {
    if (!hasUnsavedChanges) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [hasUnsavedChanges])

  const loadEntry = async () => {
    const result = await getEntryAction(tenantSlug, contentTypeSlug, entryId)
    if (result.error || !result.entry) throw new Error(result.error || "Entri tidak ditemukan.")
    return result.entry
  }

  const reloadLatestEntry = async () => {
    try {
      const entry = await loadEntry()
      applyEntry(entry, readEntryData(entry.data))
      toast({ title: "Versi Terbaru Dimuat", description: "Editor telah disinkronkan dengan data server." })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Memuat Ulang", description: err.message })
    }
  }

  const refreshAfterReview = async () => {
    try {
      const entry = await loadEntry()
      const updatedData = readEntryData(entry.data)
      if (JSON.stringify(updatedData) !== JSON.stringify(savedData)) {
        setConflictDetected(true)
        toast({ title: "Entri Telah Berubah", description: "Muat ulang editor untuk melihat perubahan terbaru." })
        return
      }
      setSavedEntry(entry)
      setEntryStatus((status) => (status === persistedStatus ? entry.status : status))
    } catch {
      toast({ variant: "destructive", title: "Gagal Memuat Status Peninjauan" })
    }
  }

  const availableStatuses = useMemo(() => {
    if (!isWorkflowStatus(persistedStatus)) return ["DRAFT"]
    return [persistedStatus, ...allowedUserTransitions(persistedStatus, effectiveRole, customPermissions)]
  }, [persistedStatus, effectiveRole, customPermissions])

  const canPublish = canEditEntry && availableStatuses.includes("PUBLISHED")
  const canSchedule = canEditEntry && availableStatuses.includes("SCHEDULED")

  const handleSave = useCallback(
    async (targetStatus?: string) => {
      if (busy) return
      const resolvedStatus = targetStatus ?? entryStatus
      if (resolvedStatus === "SCHEDULED" && (!scheduledAt || scheduledAt.getTime() <= Date.now())) {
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
        const res = await updateEntryAction(tenantSlug, contentTypeSlug, entryId, {
          data: formData,
          status: resolvedStatus,
          locale: entryLocale,
          scheduledAt: resolvedStatus === "SCHEDULED" ? scheduledAt : undefined,
          expectedUpdatedAt: savedEntry?.updatedAt ?? null,
        })

        if (res.error) {
          let errorDesc = res.error
          if (
            res.error.toLowerCase().includes("conflict") ||
            res.error.toLowerCase().includes("berubah") ||
            res.error.toLowerCase().includes("versi baru")
          ) {
            setConflictDetected(true)
          }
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
        } else if (res.entry) {
          applyEntry(res.entry, readEntryData(res.entry.data))
          toast({
            title: resolvedStatus === "PUBLISHED" ? "Entri Berhasil Dipublikasikan" : "Entri Berhasil Diperbarui",
            description: `Perubahan data untuk ${contentType?.name || "konten"} berhasil disimpan.`,
          })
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
    [busy, entryStatus, entryLocale, scheduledAt, tenantSlug, contentTypeSlug, entryId, formData, savedEntry?.updatedAt, applyEntry, contentType?.name],
  )

  // Ctrl+S / Cmd+S shortcut
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault()
        if (!busy) {
          void handleSave(entryStatus)
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [busy, entryStatus, handleSave])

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
  const canUseAi = canEditEntry && roleMeets(effectiveRole, "editor")

  const handleSmartFill = (suggestions: Record<string, AiFieldValue>) => {
    setFormData((current) => applyAiSuggestions(aiFields, current, suggestions, aiForm))
  }

  const seoField = useMemo(() => aiFields.find((f) => f.type === "seo"), [aiFields])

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
        {canUseAi && !busy && (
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
              disabled={busy}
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
            allowAi={canUseAi && !busy}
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
            allowAi={canUseAi && !busy}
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
              entryId={entryId}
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

  const statusCfg = STATUS_CONFIG[persistedStatus] || STATUS_CONFIG.DRAFT
  const StatusIcon = statusCfg.icon

  return (
    <div className="flex flex-1 flex-col w-full">
      {confirmDialog}
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        {/* Sticky Studio Action Bar */}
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
                      description: "Tinggalkan halaman ini tanpa menyimpan perubahan?",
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
                    Edit {contentType?.name || "Entri"}
                  </h1>
                  <Badge className={cn("text-[10px] font-bold uppercase rounded-md", statusCfg.color)}>
                    <StatusIcon className="mr-1 h-3 w-3" />
                    {statusCfg.label}
                  </Badge>
                  {hasUnsavedChanges && (
                    <Badge variant="outline" className="text-[10px] font-bold border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10">
                      Belum disimpan
                    </Badge>
                  )}
                  {!canEditEntry && (
                    <Badge variant="outline" className="text-[10px] font-bold gap-1">
                      <Lock className="h-2.5 w-2.5" /> Hanya Baca
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 font-mono truncate">
                  {savedEntry ? `ID: ${savedEntry.id}` : "Entri"}
                  {canEditEntry && " · Ctrl+S untuk menyimpan"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {!busy && canUseAi && (
                <AISmartFill
                  form={aiForm}
                  tenantSlug={tenantSlug}
                  contentTypeName={contentType.name}
                  schema={contentType.fields || []}
                  onApply={handleSmartFill}
                  currentValues={formData}
                />
              )}

              {savedEntry && (
                <Button asChild variant="outline" size="sm" className="rounded-xl h-9 text-xs font-bold border-border/80">
                  <Link href={`/dashboard/${tenantSlug}/cms/preview/entry/${savedEntry.id}`}>
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                    Pratinjau
                  </Link>
                </Button>
              )}

              {livePreview && savedEntry && (
                <Button asChild variant="ghost" size="sm" className="rounded-xl h-9 text-xs font-bold">
                  <a href={livePreview} target="_blank" rel="noopener noreferrer">
                    Live Site
                  </a>
                </Button>
              )}

              {canEditEntry && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleSave(entryStatus)}
                  disabled={busy}
                  className="rounded-xl h-9 text-xs font-bold border-border/80"
                >
                  {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}
                  Simpan
                </Button>
              )}

              {canPublish && persistedStatus !== "PUBLISHED" && (
                <Button
                  size="sm"
                  onClick={() => handleSave("PUBLISHED")}
                  disabled={busy}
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
          {/* Local Draft Recovery Banner */}
          {recoverableDraft && (
            <div className="p-3.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>
                  Ditemukan draf lokal yang belum tersimpan ({format(new Date(recoverableDraft.savedAt), "dd MMM HH:mm")}). Pulihkan draf ini?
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
                    toast({ title: "Draf Lokal Dipulihkan", description: "Klik Simpan untuk menyimpannya ke server." })
                  }}
                >
                  Pulihkan Draf
                </Button>
              </div>
            </div>
          )}

          {/* Conflict Warning Banner */}
          {conflictDetected && (
            <div className="p-3.5 rounded-2xl border border-destructive/40 bg-destructive/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  Entri ini telah diperbarui oleh pengguna atau sesi lain di server. Muat ulang versi terbaru agar tidak menimpa perubahan.
                </span>
              </div>
              <Button size="sm" variant="destructive" className="h-7 text-xs shrink-0 gap-1.5" onClick={reloadLatestEntry}>
                <RefreshCw className="h-3 w-3" /> Muat Ulang Versi Terbaru
              </Button>
            </div>
          )}

          {/* Main Grid: Form Left, 3-Tab Studio Inspector Rail Right */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Form Fields Section */}
            <div className="lg:col-span-2 space-y-6">
              <Card className="rounded-2xl border-border/80 shadow-xs bg-card">
                <CardHeader className="pb-4 border-b border-border/60">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base font-bold text-foreground">Data Isian Konten</CardTitle>
                      <CardDescription className="text-xs">
                        {canEditEntry
                          ? "Ubah data atribut entri sesuai kebutuhan."
                          : "Anda sedang melihat entri ini dalam mode baca saja."}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-6 space-y-5">
                  <fieldset className="space-y-5" disabled={busy}>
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

            {/* Right Studio Inspector Rail */}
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

                <TabsContent value="workflow" className="mt-4 space-y-5">
                  <Card className="rounded-2xl border-border/80 shadow-xs bg-card">
                    <CardHeader className="pb-3 border-b border-border/60">
                      <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                        <Clock className="h-4 w-4 text-primary" /> Pengaturan Alur Kerja
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 space-y-4">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold text-foreground">Bahasa / Locale</Label>
                        <LocalePicker value={entryLocale} onValueChange={setEntryLocale} disabled={busy} />
                        <p className="text-[11px] text-muted-foreground">
                          Pilih bahasa konten dari 115+ bahasa dunia.
                        </p>
                      </div>

                      <div className="space-y-1.5 pt-3 border-t border-border/60">
                        <Label className="text-xs font-bold text-foreground">Status Konten</Label>
                        <Select value={entryStatus} onValueChange={setEntryStatus} disabled={busy}>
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
                          Peran Anda: <span className="capitalize font-bold text-foreground">{effectiveRole}</span>.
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
                            disabled={busy}
                            className="h-9 rounded-xl text-xs border-border/80"
                          />
                        </div>
                      )}

                      {canEditEntry && (
                        <div className="pt-3 border-t border-border/60">
                          <Button
                            className="w-full h-10 font-bold rounded-xl text-xs bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs"
                            onClick={() => handleSave(entryStatus)}
                            disabled={busy}
                          >
                            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                            Simpan Perubahan
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {savedEntry && (
                    <div key={savedEntry.id} className="space-y-5">
                      <ReviewerAssignment
                        tenantSlug={tenantSlug}
                        entryId={savedEntry.id}
                        entryStatus={persistedStatus}
                        onDecisionComplete={refreshAfterReview}
                      />
                      <ContentHistorySidebar
                        tenantSlug={tenantSlug}
                        contentTypeSlug={contentTypeSlug}
                        entryId={savedEntry.id}
                        currentData={formData}
                        canRestore={canEditEntry}
                        onRestoreSuccess={(data, entry) => applyEntry({ ...savedEntry, ...entry }, readEntryData(data))}
                      />
                    </div>
                  )}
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
                          disabled={busy}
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
