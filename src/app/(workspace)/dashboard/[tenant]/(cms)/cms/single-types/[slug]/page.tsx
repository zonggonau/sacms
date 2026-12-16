"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { isPlatformStaff } from "@/lib/platform-roles"
import { 
  ArrowLeft, Save, FileText, Loader2, 
  ShieldCheck, Send, Zap, Eye, RotateCcw, EyeOff, Search, Sparkles, Globe, Languages
} from "lucide-react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { DEFAULT_AI_MODEL } from "@/components/content/ai-model-select"
import { LocalePicker } from "@/components/cms/locale-picker"
import { getWorldLocale, WORLD_LOCALES } from "@/lib/world-locales"
import { SEOAnalyzerPanel } from "@/components/cms/seo-analyzer-panel"
import { AiCopilotPanel } from "@/components/cms/ai-copilot-panel"
import { toast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import {
  getSingleTypeBySlugAction,
  saveSingleTypeDataAction,
  unpublishSingleTypeAction,
  discardSingleTypeDraftAction,
} from "@/actions/single-types"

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
import { TagsField } from "@/components/content/field-renderers/tags-field"
import { AdvancedField } from "@/components/content/field-renderers/advanced-fields"
import { SlugField } from "@/components/content/field-renderers/slug-field"
import { PercentField } from "@/components/content/field-renderers/percent-field"
import { IconField } from "@/components/content/field-renderers/icon-field"
import { SeoField } from "@/components/content/field-renderers/seo-field"
import { CodeField } from "@/components/content/field-renderers/code-field"
import { ValidationField } from "@/components/content/field-renderers/validation-fields"
import { ButtonField } from "@/components/content/field-renderers/button-field"
import { CurrencyField } from "@/components/content/field-renderers/currency-field"
import { DateRangeField } from "@/components/content/field-renderers/date-range-field"
import { DocumentTemplateField } from "@/components/content/field-renderers/document-template-field"
import { DynamicZoneField } from "@/components/content/field-renderers/dynamic-zone-field"
import { MarkdownField } from "@/components/content/field-renderers/markdown-field"
import { MultiSelectField } from "@/components/content/field-renderers/multiselect-field"
import { PasswordField } from "@/components/content/field-renderers/password-field"
import { PhoneField } from "@/components/content/field-renderers/phone-field"
import { RatingField } from "@/components/content/field-renderers/rating-field"
import { UrlField } from "@/components/content/field-renderers/url-field"
import { isFieldVisible } from "@/lib/field-visibility"
import { AIAssistantDialog } from "@/components/content/ai-assistant-dialog"
import { aiFormContext, applyAiFieldValue, applyAiSuggestions, isAiFieldEmpty, normalizeAiFieldValue, smartFillFields, type AiFieldValue } from "@/lib/content/field-ai"
import { buildPlaceholderValues } from "@/lib/content/placeholder-values"

interface Field {
  id: string
  name: string
  slug: string
  type: string
  required: boolean
  showInCms?: boolean
  options?: any
  relationSlug?: string
}

interface LocaleStatusItem {
  locale: string
  publishedAt: Date | null
  hasPendingDraft: boolean
  hasData: boolean
}

interface WorkspaceLocaleItem {
  code: string
  name: string
  isDefault: boolean
}

interface SingleType {
  id: string
  name: string
  slug: string
  description: string | null
  fields: Field[]
  locale?: string
  data: Record<string, unknown> | null
  publishedAt: Date | null
  hasPendingDraft: boolean
  localeStatuses?: LocaleStatusItem[]
  workspaceLocales?: WorkspaceLocaleItem[]
}

function getLocaleMeta(code: string, workspaceLocales?: WorkspaceLocaleItem[]) {
  const ws = workspaceLocales?.find((l) => l.code === code)
  const world = getWorldLocale(code)
  return {
    code: world.code,
    label: ws?.name || world.name,
    flag: world.flag,
  }
}

export default function CMSSingleTypeDetailPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const params = useParams()
  const tenantSlug = params?.tenant as string
  const singleTypeSlug = params?.slug as string
  const { confirm, dialog: confirmDialog } = useConfirm()
  
  const [singleType, setSingleType] = useState<SingleType | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [fillingPlaceholders, setFillingPlaceholders] = useState(false)
  const [activeLocale, setActiveLocale] = useState("id")
  const initializedLocaleRef = useRef(false)
  const [generatingLocale, setGeneratingLocale] = useState(false)
  const [formData, setFormData] = useState<Record<string, unknown>>({})
  const [savedFormData, setSavedFormData] = useState<Record<string, unknown>>({})

  const hasUnsavedChanges = useMemo(() => {
    try {
      return JSON.stringify(formData) !== JSON.stringify(savedFormData)
    } catch {
      return formData !== savedFormData
    }
  }, [formData, savedFormData])

  const defaultLocaleCode = useMemo(() => {
    return singleType?.workspaceLocales?.find((l) => l.isDefault)?.code || "id"
  }, [singleType?.workspaceLocales])

  // Halaman Statis is meant to be entered by the owner/admin only — a
  // regular member reaching this URL directly gets bounced back to the CMS
  // home instead of seeing the editor. The server actions enforce the same
  // rule independently (see isStaticPageManager in actions/single-types.ts).
  const tenantMembershipForGate = session?.user?.tenants?.find((t) => t.slug === tenantSlug || t.id === tenantSlug)
  const gateRole = isPlatformStaff(session?.user?.role)
    ? "owner"
    : (tenantMembershipForGate?.role || "viewer")
  const canManageStaticPages = gateRole === "owner" || gateRole === "admin"

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/auth/login")
      return
    }
    if (status === "authenticated" && !canManageStaticPages) {
      router.replace(`/dashboard/${tenantSlug}/cms`)
    }
  }, [status, canManageStaticPages, router, tenantSlug])

  useEffect(() => {
    if (!session?.user?.id || !canManageStaticPages || !tenantSlug || !singleTypeSlug) return
    let ignore = false

    async function loadPage() {
      setLoading(true)
      setLoadError(false)
      try {
        const result = await getSingleTypeBySlugAction(tenantSlug, singleTypeSlug, "studio", activeLocale)
        if (ignore) return
        if (result.singleType) {
          const wsDefault = result.singleType.workspaceLocales?.find((l: WorkspaceLocaleItem) => l.isDefault)?.code
          if (!initializedLocaleRef.current && wsDefault && wsDefault !== activeLocale) {
            initializedLocaleRef.current = true
            setActiveLocale(wsDefault)
            return
          }
          initializedLocaleRef.current = true
          const initialData = (result.singleType.data || {}) as Record<string, unknown>
          setSingleType(result.singleType)
          setFormData(initialData)
          setSavedFormData(initialData)
        } else {
          setSingleType(null)
          setLoadError(true)
        }
      } catch (error) {
        if (ignore) return
        console.error(error)
        setSingleType(null)
        setLoadError(true)
      } finally {
        if (!ignore) setLoading(false)
      }
    }

    void loadPage()
    return () => { ignore = true }
  }, [canManageStaticPages, session?.user?.id, singleTypeSlug, tenantSlug, activeLocale, loadAttempt])

  const handleFieldChange = (fieldSlug: string, value: unknown) => {
    setFormData(prev => ({
      ...prev,
      [fieldSlug]: value
    }))
  }

  const handleSave = useCallback(async (publish: boolean = false) => {
    if (!singleType) return
    setSaving(true)
    try {
      const res = await saveSingleTypeDataAction(tenantSlug, singleType.id, formData, publish, "studio", activeLocale)
      if (res.singleType) {
        const { data, publishedAt, hasPendingDraft } = res.singleType
        setSingleType((prev) => {
          if (!prev) return prev
          const prevStatuses = prev.localeStatuses || []
          const nextStatus: LocaleStatusItem = {
            locale: activeLocale,
            publishedAt,
            hasPendingDraft,
            hasData: Object.keys(data || {}).length > 0,
          }
          const exists = prevStatuses.some((s) => s.locale === activeLocale)
          const localeStatuses = exists
            ? prevStatuses.map((s) => (s.locale === activeLocale ? nextStatus : s))
            : [...prevStatuses, nextStatus]
          return { ...prev, data, publishedAt, hasPendingDraft, localeStatuses }
        })
        setFormData(data)
        setSavedFormData(data)
        toast({ 
          title: publish ? `Halaman (${activeLocale.toUpperCase()}) Diterbitkan` : `Draft (${activeLocale.toUpperCase()}) Disimpan`, 
          description: publish ? "Perubahan halaman kini live di API publik" : "Draft perubahan konten berhasil disimpan" 
        })
      } else {
        const description = Object.values(res.details || {}).join(", ") || res.error || "Terjadi kesalahan saat menyimpan konten"
        toast({ variant: "destructive", title: "Gagal Menyimpan", description })
      }
    } catch (error) {
      console.error(error)
      toast({ variant: "destructive", title: "Koneksi Error", description: "Gagal menghubungi server" })
    } finally {
      setSaving(false)
    }
  }, [singleType, tenantSlug, formData, activeLocale])

  // Warn before browser refresh/close if there are unsaved changes
  useEffect(() => {
    if (!hasUnsavedChanges) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [hasUnsavedChanges])

  // Ctrl/Cmd+S shortcut to save draft
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault()
        if (!saving && singleType) {
          void handleSave(false)
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [saving, singleType, handleSave])

  const handleSelectLocale = async (nextLocale: string) => {
    if (!nextLocale || nextLocale === activeLocale) return
    if (hasUnsavedChanges) {
      const proceed = await confirm({
        title: "Perubahan belum disimpan",
        description: `Pindah ke bahasa ${nextLocale.toUpperCase()} akan membuang perubahan yang belum disimpan pada bahasa ${activeLocale.toUpperCase()}. Lanjutkan?`,
        confirmLabel: "Pindah Bahasa",
        variant: "destructive",
      })
      if (!proceed) return
    }
    setActiveLocale(nextLocale)
  }

  const handleUnpublish = async () => {
    if (!singleType) return
    const confirmed = await confirm({
      title: `Tarik publikasi (${activeLocale.toUpperCase()})?`,
      description: "Halaman versi bahasa ini tidak lagi tampil di API publik hingga Anda menerbitkannya kembali.",
      confirmLabel: "Tarik Publikasi",
      variant: "destructive",
    })
    if (!confirmed) return
    setSaving(true)
    try {
      const res = await unpublishSingleTypeAction(tenantSlug, singleType.id, activeLocale)
      if (res.success) {
        setSingleType((prev) => {
          if (!prev) return prev
          const localeStatuses = (prev.localeStatuses || []).map((s) =>
            s.locale === activeLocale ? { ...s, publishedAt: null, hasPendingDraft: true } : s,
          )
          return { ...prev, publishedAt: null, hasPendingDraft: true, localeStatuses }
        })
        toast({ title: "Halaman Ditarik", description: `Versi ${activeLocale.toUpperCase()} tidak lagi tampil di API publik.` })
      } else {
        toast({ variant: "destructive", title: "Gagal Menarik Publikasi", description: res.error })
      }
    } catch (error) {
      console.error(error)
      toast({ variant: "destructive", title: "Koneksi Error", description: "Gagal menghubungi server" })
    } finally {
      setSaving(false)
    }
  }

  const handleDiscardDraft = async () => {
    if (!singleType) return
    const confirmed = await confirm({
      title: "Buang perubahan draft?",
      description: "Seluruh perubahan draft yang belum terbit akan dihapus dan dikembalikan ke versi terbit terakhir.",
      confirmLabel: "Buang Draft",
      variant: "destructive",
    })
    if (!confirmed) return
    setSaving(true)
    try {
      const res = await discardSingleTypeDraftAction(tenantSlug, singleType.id, activeLocale)
      if (res.success && res.data) {
        setSingleType((prev) =>
          prev
            ? { ...prev, data: res.data!, publishedAt: res.publishedAt ?? null, hasPendingDraft: false }
            : prev,
        )
        setFormData(res.data)
        setSavedFormData(res.data)
        toast({ title: "Draft Dibuang", description: "Konten dikembalikan ke versi terbit terakhir." })
      } else {
        toast({ variant: "destructive", title: "Gagal Membuang Draft", description: res.error })
      }
    } catch (error) {
      console.error(error)
      toast({ variant: "destructive", title: "Koneksi Error", description: "Gagal menghubungi server" })
    } finally {
      setSaving(false)
    }
  }

  const handleGenerateLocaleFromDefault = async () => {
    if (!singleType || activeLocale === defaultLocaleCode || generatingLocale) return
    setGeneratingLocale(true)
    try {
      const sourceMeta = getLocaleMeta(defaultLocaleCode, singleType.workspaceLocales)
      const targetMeta = getLocaleMeta(activeLocale, singleType.workspaceLocales)
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/translate-single-type`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          singleTypeSlug: singleType.slug,
          sourceLocale: defaultLocaleCode,
          targetLocale: activeLocale,
          targetLanguageName: targetMeta.label,
          model: DEFAULT_AI_MODEL,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.data) {
        throw new Error(data?.error || "Gagal men-generate terjemahan locale via AI.")
      }
      setFormData(data.data)
      toast({
        title: `Locale ${targetMeta.label} (${activeLocale.toUpperCase()}) Dibuat`,
        description: `${data.translatedCount ?? 0} field teks diterjemahkan dari ${sourceMeta.label} oleh AI. Tinjau hasilnya lalu klik Simpan Draft atau Terbitkan Sekarang.`,
      })
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Gagal Generate Locale",
        description: err instanceof Error ? err.message : "Terjadi kesalahan saat memanggil AI.",
      })
    } finally {
      setGeneratingLocale(false)
    }
  }

  const aiForm = { kind: "singleType", slug: singleTypeSlug } as const
  const aiContext = aiFormContext(singleType?.fields || [], formData, aiForm)

  const renderField = (field: Field) => {
    const value = formData[field.slug]
    const renderLabelWithAI = () => (
      <div className="flex items-center justify-between mb-1.5">
        <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
          {field.name}
          {field.required && <span className="text-destructive font-bold">*</span>}
        </Label>
        {canEdit && !saving && singleType && (
          <AIAssistantDialog
            tenantSlug={tenantSlug}
            form={aiForm}
            field={field}
            value={value}
            context={aiContext}
            onApply={(suggestion) => setFormData((current) => ({
              ...current, [field.slug]: applyAiFieldValue(field, current[field.slug], suggestion),
            }))}
          />
        )}
      </div>
    )

    switch (field.type) {
      case "text":
        return <div className="space-y-1.5">{renderLabelWithAI()}<TextField label="" value={value as string || ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>
      
      case "slug": {
        const targetFieldSlug = typeof field.options?.targetField === "string" ? field.options.targetField : undefined
        const sourceValue =
          (targetFieldSlug ? (formData[targetFieldSlug] as string) : undefined) ||
          (formData.title as string) ||
          (formData.judul as string) ||
          (formData.name as string)
        return (
          <div className="space-y-1.5">
            {renderLabelWithAI()}
            <SlugField
              label=""
              value={(value as string) || ""}
              onChange={(v) => handleFieldChange(field.slug, v)}
              required={field.required}
              sourceValue={sourceValue}
            />
          </div>
        )
      }

      case "textarea":
        return <div className="space-y-1.5">{renderLabelWithAI()}<TextareaField label="" value={value as string || ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "richText":
        return (
          <div className="space-y-1.5">
            {renderLabelWithAI()}
            <RichTextField
              label=""
              value={(value as string) || ""}
              onChange={(v) => handleFieldChange(field.slug, v)}
              required={field.required}
              disabled={saving || !canEdit}
              tenantSlug={canEdit ? tenantSlug : undefined}
              fieldSlug={field.slug}
              formTarget={aiForm}
              aiContext={aiContext}
            />
          </div>
        )

      case "markdown":
        return <div className="space-y-1.5">{renderLabelWithAI()}<MarkdownField value={value as string} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "number":
        return <div className="space-y-1.5">{renderLabelWithAI()}<NumberField label="" value={(value as number | string | null | undefined) ?? ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "currency":
        return <div className="space-y-1.5">{renderLabelWithAI()}<CurrencyField value={value as number} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "boolean":
        return <div className="space-y-1.5">{renderLabelWithAI()}<BooleanField label="" value={value as boolean || false} onChange={v => handleFieldChange(field.slug, v)} /></div>

      case "date":
        return <div className="space-y-1.5">{renderLabelWithAI()}<DateField label="" value={value as string || ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "dateRange":
        return <div className="space-y-1.5">{renderLabelWithAI()}<DateRangeField value={value as any} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "datetime":
        return <div className="space-y-1.5">{renderLabelWithAI()}<DateTimeField label="" value={value as string || ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} type="datetime" /></div>

      case "time":
        return <div className="space-y-1.5">{renderLabelWithAI()}<DateTimeField label="" value={value as string || ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} type="time" /></div>

      case "email":
        return <div className="space-y-1.5">{renderLabelWithAI()}<ValidationField value={value as string || ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} type="email" /></div>

      case "uid":
        return <div className="space-y-1.5">{renderLabelWithAI()}<ValidationField value={value as string || ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} type="uid" /></div>

      case "select":
        return <div className="space-y-1.5">{renderLabelWithAI()}<SelectField label="" options={field.options?.choices || []} value={value as string || ""} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "multiselect":
        return <div className="space-y-1.5">{renderLabelWithAI()}<MultiSelectField value={Array.isArray(value) ? value : []} options={field.options?.choices || []} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "tags":
        return <div className="space-y-1.5">{renderLabelWithAI()}<TagsField value={Array.isArray(value) ? value : []} onChange={v => handleFieldChange(field.slug, v)} /></div>

      case "media":
        return <div className="space-y-1.5">{renderLabelWithAI()}<MediaField label="" value={value as any} onChange={v => handleFieldChange(field.slug, v)} tenantSlug={tenantSlug} type="image" /></div>

      case "file":
        return <div className="space-y-1.5">{renderLabelWithAI()}<MediaField label="" value={value as any} onChange={v => handleFieldChange(field.slug, v)} tenantSlug={tenantSlug} type="file" /></div>

      case "mediaMultiple":
        return <div className="space-y-1.5">{renderLabelWithAI()}<MediaMultipleField label="" value={Array.isArray(value) ? value : []} onChange={v => handleFieldChange(field.slug, v)} tenantSlug={tenantSlug} /></div>

      case "relation":
        let relOpts: any = {}
        try { relOpts = typeof field.options === 'string' ? JSON.parse(field.options) : field.options } catch { relOpts = {} }
        return (
          <div className="space-y-1.5">
            {renderLabelWithAI()}
            <RelationSelectField
              label=""
              tenantSlug={tenantSlug}
              targetSlug={field.relationSlug || relOpts?.targetSlug || relOpts?.targetContentType || ""}
              targetModel={relOpts?.targetModel}
              multiple={relOpts?.relationType === "manyToMany" || relOpts?.relationType === "oneToMany" || relOpts?.multiple === true}
              value={value as any}
              onChange={v => handleFieldChange(field.slug, v)}
              relationType={relOpts?.relationType}
            />
          </div>
        )

      case "json":
      case "color":
      case "location":
        return <div className="space-y-1.5">{renderLabelWithAI()}<AdvancedField type={field.type as any} value={value} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "percent":
        return <div className="space-y-1.5">{renderLabelWithAI()}<PercentField value={value as any} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "rating":
        return <div className="space-y-1.5">{renderLabelWithAI()}<RatingField value={value as number} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "url":
        return <div className="space-y-1.5">{renderLabelWithAI()}<UrlField value={value as string} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "phone":
        return <div className="space-y-1.5">{renderLabelWithAI()}<PhoneField value={value as string} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "password":
        return <div className="space-y-1.5">{renderLabelWithAI()}<PasswordField value={value as string} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "icon":
        return <div className="space-y-1.5">{renderLabelWithAI()}<IconField value={value as string} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "seo":
        return <div className="space-y-1.5">{renderLabelWithAI()}<SeoField value={value as any} onChange={v => handleFieldChange(field.slug, v)} required={field.required} tenantSlug={tenantSlug} /></div>

      case "code":
        return <div className="space-y-1.5">{renderLabelWithAI()}<CodeField value={value as any} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "button":
        return <div className="space-y-1.5">{renderLabelWithAI()}<ButtonField value={value as any} onChange={v => handleFieldChange(field.slug, v)} required={field.required} /></div>

      case "repeater":
        return <DynamicZoneField allowAi={canEdit && !saving} label={field.name} allowedComponents={field.options?.allowedComponents || []} value={value as any} onChange={v => handleFieldChange(field.slug, v)} tenantSlug={tenantSlug} />

      case "document_template":
        return (
          <DocumentTemplateField
            field={field}
            value={value}
            onChange={v => handleFieldChange(field.slug, v)}
            tenantSlug={tenantSlug}
            allFields={singleType?.fields}
            entryData={formData}
          />
        )

      case "component":
        let compOpts: any = {}
        try { compOpts = typeof field.options === 'string' ? JSON.parse(field.options) : field.options } catch { compOpts = {} }
        return <div className="space-y-1.5">{renderLabelWithAI()}<ComponentField allowAi={canEdit && !saving} label={null} tenantSlug={tenantSlug} componentSlug={compOpts?.componentSlug} value={value} onChange={v => handleFieldChange(field.slug, v)} repeatable={compOpts?.repeatable} /></div>
      
      default:
        return <div className="space-y-1.5"><Label className="text-xs font-semibold text-foreground">{field.name}</Label><Input value={value as string || ""} onChange={e => handleFieldChange(field.slug, e.target.value)} className="rounded-xl h-9 text-xs" /></div>
    }
  }

  if (loading) return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  )

  if (loadError || !singleType) {
    return (
      <div role="alert" className="m-4 flex items-center justify-between gap-3 rounded-lg border border-destructive/40 p-4">
        <p className="text-sm text-destructive">Halaman statis gagal dimuat.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => setLoadAttempt(value => value + 1)}>
          Coba lagi
        </Button>
      </div>
    )
  }

  const tenantMembership = session?.user?.tenants?.find((t) => t.slug === tenantSlug || t.id === tenantSlug)
  // Fail closed: if membership can't be resolved (stale session cache,
  // slug/id mismatch), default to the lowest-privilege role instead of
  // "owner" — the server still rejects the actual write either way, but the
  // UI itself shouldn't show write affordances it can't back up.
  const effectiveRole = isPlatformStaff(session?.user?.role)
    ? "owner"
    : (tenantMembership?.role || "viewer")
  const customPermissions = Array.isArray(tenantMembership?.customPermissions)
    ? tenantMembership.customPermissions as string[]
    : null

  const isRestrictedViewer = effectiveRole === "subscriber" || effectiveRole === "viewer"
  const canPublish = !isRestrictedViewer || Boolean(customPermissions?.includes("workflow.draft_to_publish"))
  const canEdit = !isRestrictedViewer
  const visibleFields = singleType.fields.filter((field) =>
    field.showInCms !== false && field.options?.showInCms !== false && isFieldVisible(field, formData),
  )

  return (
    <div className="flex flex-1 flex-col w-full">
      {confirmDialog}

      {/* Sticky Studio Action Bar */}
      <div className="sticky top-0 z-20 border-b border-border/70 bg-background/90 backdrop-blur-md">
        <div className="px-4 md:px-6 lg:px-8 py-3 w-full max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Kembali ke daftar halaman statis"
              onClick={async () => {
                if (hasUnsavedChanges) {
                  const proceed = await confirm({
                    title: "Perubahan belum disimpan",
                    description: "Tinggalkan halaman ini tanpa menyimpan perubahan?",
                    confirmLabel: "Tinggalkan",
                  })
                  if (!proceed) return
                }
                router.push(`/dashboard/${tenantSlug}/cms/single-types`)
              }}
              className="rounded-xl h-9 w-9 border-border/80 shrink-0"
            >
              <ArrowLeft className="h-4 w-4 text-foreground" />
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg lg:text-2xl font-black tracking-tight text-foreground truncate">{singleType.name}</h1>
                <Badge className={cn("text-[10px] font-bold uppercase px-2.5 py-0.5 shadow-none border rounded-full", singleType.publishedAt ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20" : "bg-muted text-muted-foreground border-border/60")}>
                  {singleType.publishedAt ? "Terbit" : "Draft"}
                </Badge>
                {singleType.publishedAt && singleType.hasPendingDraft && <Badge variant="outline" className="text-[10px]">Draft perubahan</Badge>}
                {hasUnsavedChanges && (
                  <Badge variant="outline" className="text-[10px] font-bold border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10">
                    Belum disimpan
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                Konten Singleton &middot; /{singleType.slug} {canEdit && "· Ctrl+S untuk menyimpan"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild className="rounded-xl text-xs font-semibold h-9 gap-1.5">
              <Link href={`/dashboard/${tenantSlug}/cms/preview/single/${singleType.slug}?locale=${encodeURIComponent(activeLocale)}`}>
                <Eye className="h-3.5 w-3.5" /> Pratinjau
              </Link>
            </Button>
            {singleType.publishedAt && singleType.hasPendingDraft && canEdit && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleDiscardDraft}
                disabled={saving}
                className="rounded-xl text-xs font-semibold h-9 text-amber-600 dark:text-amber-400 hover:text-amber-700 hover:bg-amber-500/10 gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Buang Draft
              </Button>
            )}
            {singleType.publishedAt && canPublish && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleUnpublish}
                disabled={saving}
                className="rounded-xl text-xs font-semibold h-9 text-destructive hover:bg-destructive/10 gap-1.5"
              >
                <EyeOff className="h-3.5 w-3.5" /> Tarik Publikasi
              </Button>
            )}
            <Button 
              type="button"
              variant="outline" 
              onClick={() => handleSave(false)} 
              disabled={saving || !canEdit} 
              className="rounded-xl text-xs font-bold h-9 shadow-xs"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
              Simpan Draft
            </Button>
            <Button 
              type="button"
              onClick={() => handleSave(true)} 
              disabled={saving || !canPublish} 
              className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl h-9 px-4 font-bold text-xs shadow-xs"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Send className="h-3.5 w-3.5 mr-1.5" />}
              Terbitkan Sekarang
            </Button>
          </div>
        </div>
      </div>

      <div className="p-4 md:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">

      {/* Multi-Locale Switcher & AI Locale Generator Bar */}
      {(() => {
        const existingCodes = new Set<string>([defaultLocaleCode, "id", "en", activeLocale])
        for (const l of singleType.workspaceLocales || []) existingCodes.add(l.code)
        for (const s of singleType.localeStatuses || []) existingCodes.add(s.locale)
        const tabLocales = Array.from(existingCodes)
        const activeMeta = getLocaleMeta(activeLocale, singleType.workspaceLocales)
        const defaultMeta = getLocaleMeta(defaultLocaleCode, singleType.workspaceLocales)
        const customLabels = Object.fromEntries((singleType.workspaceLocales || []).map((l) => [l.code, l.name]))

        return (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card px-4 py-2.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground mr-1">
                <Globe className="h-3.5 w-3.5 text-primary" /> Bahasa:
              </span>
              {tabLocales.map((code) => {
                const meta = getLocaleMeta(code, singleType.workspaceLocales)
                const st = singleType.localeStatuses?.find((s) => s.locale === code)
                const isSelected = code === activeLocale
                return (
                  <button
                    key={code}
                    type="button"
                    disabled={saving || generatingLocale}
                    onClick={() => void handleSelectLocale(code)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer border",
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary shadow-xs"
                        : "bg-muted/30 text-muted-foreground border-border/60 hover:text-foreground hover:bg-muted/60",
                    )}
                  >
                    <span>{meta.flag}</span>
                    <span>{meta.label}</span>
                    <span className="text-[10px] opacity-75 uppercase">({code})</span>
                    {code === defaultLocaleCode && (
                      <span className={cn("text-[9px] px-1.5 py-0.2 rounded-full font-bold", isSelected ? "bg-primary-foreground/20" : "bg-primary/10 text-primary")}>
                        Default
                      </span>
                    )}
                    <span
                      title={st?.publishedAt ? "Terbit" : st?.hasData ? "Draft" : "Belum dibuat"}
                      className={cn(
                        "h-1.5 w-1.5 rounded-full shrink-0",
                        st?.publishedAt
                          ? isSelected ? "bg-emerald-300" : "bg-emerald-500"
                          : st?.hasData
                            ? isSelected ? "bg-amber-300" : "bg-amber-500"
                            : isSelected ? "bg-primary-foreground/40" : "bg-muted-foreground/40",
                      )}
                    />
                  </button>
                )
              })}

              <LocalePicker
                value=""
                onValueChange={(code) => void handleSelectLocale(code)}
                excludeCodes={existingCodes}
                customLabels={customLabels}
                disabled={saving || generatingLocale}
                placeholder={`+ Bahasa Lain (${WORLD_LOCALES.length})`}
                triggerClassName="h-8 w-auto gap-1 rounded-xl border-dashed border-border/80 bg-transparent px-2.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
              />
            </div>

            {activeLocale !== defaultLocaleCode && canEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving || generatingLocale}
                onClick={handleGenerateLocaleFromDefault}
                className="h-8 rounded-xl text-xs font-bold gap-1.5 border-primary/30 bg-primary/5 text-primary hover:bg-primary/10"
              >
                {generatingLocale ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Languages className="h-3.5 w-3.5" />
                )}
                {generatingLocale ? `Menerjemahkan ke ${activeMeta.label}...` : `Generate dari ${defaultMeta.label} → ${activeMeta.label} (AI)`}
              </Button>
            )}
          </div>
        )
      })()}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="border border-border/80 shadow-xs bg-card rounded-2xl overflow-hidden">
            <CardHeader className="border-b border-border/60 bg-muted/20 p-5">
              <CardTitle className="text-sm font-bold flex items-center gap-2 text-foreground">
                <FileText className="h-4 w-4 text-primary" /> Editor Konten Halaman
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6">
              <fieldset disabled={saving || !canEdit} className="space-y-6">
                {visibleFields.length === 0 ? (
                  <div className="text-center py-12 opacity-40">
                    <Zap className="h-10 w-10 mx-auto mb-2 text-primary" />
                    <p className="font-bold text-xs text-foreground">Tidak ada field yang ditampilkan untuk halaman ini</p>
                  </div>
                ) : (
                  visibleFields.map((field) => (
                    <div key={field.id} className="space-y-1.5 pb-2">
                      {renderField(field)}
                    </div>
                  ))
                )}
              </fieldset>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Tabs defaultValue="copilot" className="w-full">
            <TabsList className="grid w-full grid-cols-2 rounded-xl h-10 p-1">
              <TabsTrigger value="copilot" className="rounded-lg text-xs font-bold gap-1">
                <Sparkles className="h-3.5 w-3.5" /> AI Copilot
              </TabsTrigger>
              <TabsTrigger value="seo" className="rounded-lg text-xs font-bold gap-1">
                <Search className="h-3.5 w-3.5" /> SEO &amp; AEO
              </TabsTrigger>
            </TabsList>

            <TabsContent value="copilot" className="mt-4">
              <Card className="border border-border/80 shadow-xs bg-card rounded-2xl">
                <CardContent className="p-4">
                  <AiCopilotPanel
                    tenantSlug={tenantSlug}
                    form={aiForm}
                    contentTypeName={singleType.name}
                    fields={singleType.fields}
                    formData={formData}
                    disabled={saving || !canEdit}
                    onApplySuggestions={(suggestions) =>
                      setFormData((current) => applyAiSuggestions(singleType.fields, current, suggestions, aiForm))
                    }
                    fillingPlaceholders={fillingPlaceholders}
                    onFillPlaceholders={async (selectedModel) => {
                      if (fillingPlaceholders) return
                      const aiEmptyFields = smartFillFields(visibleFields, aiForm)
                        .filter((f) => isAiFieldEmpty(formData[f.slug], f))
                        .slice(0, 64)

                      setFillingPlaceholders(true)
                      try {
                        let nextData: Record<string, unknown> = { ...formData }
                        let aiFilledCount = 0

                        if (aiEmptyFields.length > 0) {
                          const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/smart-fill`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              form: aiForm,
                              fieldSlugs: aiEmptyFields.map((f) => f.slug),
                              prompt: `Lengkapi seluruh field yang masih kosong pada halaman "${singleType.name}" (slug: ${singleType.slug}) dengan konten placeholder yang realistis, rapi, dan sesuai konteks formulir dalam Bahasa Indonesia.`,
                              context: aiFormContext(singleType.fields, formData, aiForm),
                              model: selectedModel,
                            }),
                          })
                          const data = await res.json()
                          if (!res.ok) {
                            throw new Error(data?.error || "Gagal mengisi placeholder via AI")
                          }
                          if (data?.content && typeof data.content === "object") {
                            const normalized: Record<string, AiFieldValue> = {}
                            for (const f of aiEmptyFields) {
                              const val = normalizeAiFieldValue(f, data.content[f.slug])
                              if (val !== null) {
                                normalized[f.slug] = val
                                aiFilledCount++
                              }
                            }
                            if (aiFilledCount > 0) {
                              nextData = applyAiSuggestions(singleType.fields, nextData, normalized, aiForm)
                            }
                          }
                        }

                        // Lengkapi sisa field non-teks (number, date, select, boolean, dll.) yang masih kosong
                        const fallbackResult = buildPlaceholderValues(visibleFields, nextData, singleType.name)
                        if (fallbackResult.filled.length > 0) {
                          nextData = { ...nextData, ...fallbackResult.values }
                        }

                        const totalFilled = aiFilledCount + fallbackResult.filled.length
                        if (totalFilled === 0) {
                          toast({
                            title: "Tidak ada yang diisi",
                            description: "Semua field yang terlihat sudah berisi, atau butuh pilihan manual (relasi, media, komponen).",
                          })
                          return
                        }

                        setFormData(nextData)
                        toast({
                          title: `${totalFilled} field kosong berhasil diisi`,
                          description: aiFilledCount > 0
                            ? `${aiFilledCount} field diisi via AI (${selectedModel})${fallbackResult.filled.length > 0 ? ` + ${fallbackResult.filled.length} field nilai awal` : ""}. Jangan lupa simpan perubahan.`
                            : "Nilai placeholder berhasil diterapkan. Jangan lupa simpan perubahan.",
                        })
                      } catch (err) {
                        toast({
                          variant: "destructive",
                          title: "Gagal Mengisi Placeholder via AI",
                          description: err instanceof Error ? err.message : "Terjadi kesalahan saat memanggil AI.",
                        })
                      } finally {
                        setFillingPlaceholders(false)
                      }
                    }}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="seo" className="mt-4">
              <Card className="border border-border/80 shadow-xs bg-card rounded-2xl">
                <CardContent className="p-4">
                  <SEOAnalyzerPanel data={formData} fields={singleType.fields} />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          <div className="p-4 bg-muted/20 border border-border/80 rounded-2xl text-foreground shadow-xs relative">
            <div className="flex items-center gap-2 mb-1.5">
              <ShieldCheck className="h-4 w-4 text-primary" />
              <h4 className="font-bold text-xs uppercase tracking-wider text-foreground">Data Terisolasi</h4>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Data khusus workspace <strong>{tenantSlug}</strong>.
            </p>
          </div>
        </div>
      </div>
      </div>
    </div>
  )
}
