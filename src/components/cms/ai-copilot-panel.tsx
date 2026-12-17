"use client"

import { useEffect, useMemo, useState } from "react"
import {
  Sparkles,
  Languages,
  Search,
  Settings2,
  Loader2,
  Check,
  X,
  Volume2,
  ChevronDown,
  ChevronUp,
  Wand2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/hooks/use-toast"
import { AISmartFill } from "@/components/content/ai-smart-fill"
import { AiModelSelect, DEFAULT_AI_MODEL } from "@/components/content/ai-model-select"
import { LocalePicker } from "@/components/cms/locale-picker"
import { getWorldLocale } from "@/lib/world-locales"
import {
  aiFormContext,
  applyAiFieldValue,
  type AiField,
  type AiFieldValue,
  type AiFormTarget,
} from "@/lib/content/field-ai"
import type { BrandVoiceConfig } from "@/lib/content/brand-voice"

interface AiCopilotPanelProps {
  tenantSlug: string
  form: AiFormTarget
  contentTypeName: string
  fields: AiField[]
  formData: Record<string, unknown>
  disabled?: boolean
  onApplySuggestions: (suggestions: Record<string, AiFieldValue>) => void
  onGenerateSeo?: () => Promise<void>
  generatingSeo?: boolean
  /** Shows "Isi Semua Placeholder (AI)" when provided. Receives the currently selected AI model. */
  onFillPlaceholders?: (model: string) => void | Promise<void>
  fillingPlaceholders?: boolean
}

const TONE_LABELS: Record<BrandVoiceConfig["tone"], string> = {
  neutral: "Netral",
  formal: "Formal / Profesional",
  casual: "Santai / Akrab",
  persuasive: "Persuasif / Pemasaran",
  technical: "Teknis / Dokumentasi",
}

const LANG_LABELS: Record<BrandVoiceConfig["language"], string> = {
  auto: "Otomatis (Ikuti Konteks)",
  id: "Bahasa Indonesia",
  en: "English",
}

const TRANSLATABLE_TYPES = new Set(["text", "textarea", "richText", "markdown"])

export function AiCopilotPanel({
  tenantSlug,
  form,
  contentTypeName,
  fields,
  formData,
  disabled = false,
  onApplySuggestions,
  onGenerateSeo,
  generatingSeo = false,
  onFillPlaceholders,
  fillingPlaceholders = false,
}: AiCopilotPanelProps) {
  const [brandVoice, setBrandVoice] = useState<BrandVoiceConfig | null>(null)
  const [model, setModel] = useState(DEFAULT_AI_MODEL)
  const [canEditVoice, setCanEditVoice] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [savingVoice, setSavingVoice] = useState(false)
  const [draftVoice, setDraftVoice] = useState<BrandVoiceConfig>({
    brandName: "",
    tone: "neutral",
    audience: "",
    language: "auto",
    guidelines: "",
    forbiddenTerms: [],
  })
  const [forbiddenInput, setForbiddenInput] = useState("")

  // The balance belongs to the signed-in account and is re-read after each AI action.
  const [credits, setCredits] = useState<{ remaining: number; isUnlimited: boolean } | null>(null)
  const [creditsVersion, setCreditsVersion] = useState(0)

  const [translating, setTranslating] = useState(false)
  const [translateTarget, setTranslateTarget] = useState<string>("en")
  const [pendingTranslations, setPendingTranslations] = useState<Record<string, AiFieldValue> | null>(null)

  useEffect(() => {
    let ignore = false
    async function fetchVoice() {
      try {
        const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/brand-voice`)
        if (!res.ok || ignore) return
        const payload = await res.json()
        if (ignore || !payload.brandVoice) return
        setBrandVoice(payload.brandVoice)
        setDraftVoice(payload.brandVoice)
        setForbiddenInput((payload.brandVoice.forbiddenTerms || []).join(", "))
        setCanEditVoice(Boolean(payload.canEdit))
      } catch {
        // Non-blocking
      }
    }
    void fetchVoice()
    return () => {
      ignore = true
    }
  }, [tenantSlug])

  useEffect(() => {
    if (translating || generatingSeo || fillingPlaceholders) return
    let ignore = false
    fetch("/api/ai/account-credits", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!ignore && data) setCredits({ remaining: data.creditsRemaining, isUnlimited: data.isUnlimited })
      })
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [translating, generatingSeo, fillingPlaceholders, creditsVersion])

  const translatableFields = useMemo(() => {
    return fields
      .filter((f) => TRANSLATABLE_TYPES.has(f.type))
      .filter((f) => {
        const val = formData[f.slug]
        return typeof val === "string" && val.trim().length > 0
      })
      .slice(0, 15)
  }, [fields, formData])

  const aiContext = useMemo(
    () => aiFormContext(fields, formData, form),
    [fields, formData, form],
  )

  const handleSaveBrandVoice = async () => {
    setSavingVoice(true)
    try {
      const forbiddenTerms = forbiddenInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 30)

      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/brand-voice`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draftVoice, forbiddenTerms }),
      })
      const payload = await res.json()
      if (!res.ok) {
        throw new Error(payload.error || "Gagal menyimpan Brand Voice")
      }
      setBrandVoice(payload.brandVoice)
      setDraftVoice(payload.brandVoice)
      setVoiceOpen(false)
      toast({ title: "Brand Voice Tersimpan", description: "Seluruh generasi AI di workspace ini kini mengikuti panduan baru." })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Menyimpan", description: err.message || "Terjadi kesalahan." })
    } finally {
      setSavingVoice(false)
    }
  }

  const handleTranslateEntry = async (lang: string) => {
    if (translating || translatableFields.length === 0 || !lang) return
    setTranslating(true)
    setTranslateTarget(lang)
    setPendingTranslations(null)
    try {
      const suggestions: Record<string, AiFieldValue> = {}
      let failed = 0
      for (const field of translatableFields) {
        const raw = formData[field.slug]
        if (typeof raw !== "string" || !raw.trim()) continue
        const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/content-assist`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "translate",
            form,
            fieldSlug: field.slug,
            content: raw,
            targetLanguage: lang,
            context: aiContext,
            model,
          }),
        })
        const data = await res.json()
        if (res.ok && data.content != null) {
          suggestions[field.slug] = applyAiFieldValue(field, raw, data.content) as AiFieldValue
        } else {
          failed++
          if (res.status === 402 || res.status === 429) {
            toast({ variant: "destructive", title: "Terjemahan Dihentikan", description: data.error || "Kuota AI habis." })
            break
          }
        }
      }

      if (Object.keys(suggestions).length > 0) {
        setPendingTranslations(suggestions)
      } else if (failed > 0) {
        toast({ variant: "destructive", title: "Gagal Menerjemahkan", description: "Tidak ada kolom yang berhasil diterjemahkan." })
      }
    } catch {
      toast({ variant: "destructive", title: "Gagal Menerjemahkan", description: "Kesalahan jaringan saat memanggil AI." })
    } finally {
      setTranslating(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Header & Smart Fill */}
      <div className="p-3.5 rounded-xl border border-primary/20 bg-primary/5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            <span className="text-xs font-bold text-foreground">AI Content Copilot</span>
          </div>
          <Badge variant="outline" className="text-[10px] font-bold rounded-full border-primary/30 text-primary">
            Studio AI
          </Badge>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Isi banyak kolom sekaligus, optimalkan meta SEO, atau terjemahkan entri sesuai Brand Voice workspace.
        </p>
        {credits && (
          <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background px-2.5 py-1.5 text-[11px]">
            <span className="text-muted-foreground">Sisa kredit AI</span>
            <span className="font-black tabular-nums text-foreground">
              {credits.isUnlimited ? "Tidak terbatas" : credits.remaining.toLocaleString("id-ID")}
            </span>
          </div>
        )}
        {!disabled && (
          <div className="flex flex-col gap-2">
            <AiModelSelect id="copilot-ai-model" value={model} onValueChange={setModel} compact />
            <AISmartFill
              form={form}
              tenantSlug={tenantSlug}
              contentTypeName={contentTypeName}
              schema={fields}
              currentValues={formData}
              defaultModel={model}
              onApply={onApplySuggestions}
              onGenerated={() => setCreditsVersion((v) => v + 1)}
            />
            {onGenerateSeo && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={generatingSeo}
                onClick={onGenerateSeo}
                className="w-full h-8 rounded-xl text-xs font-bold gap-1.5"
              >
                {generatingSeo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5 text-primary" />}
                Generate Meta SEO Otomatis
              </Button>
            )}
            {onFillPlaceholders && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={fillingPlaceholders}
                onClick={() => onFillPlaceholders(model)}
                className="w-full h-8 rounded-xl text-xs font-bold gap-1.5"
              >
                {fillingPlaceholders ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 text-primary" />
                )}
                {fillingPlaceholders ? "Mengisi Placeholder via AI..." : "Isi Semua Placeholder (AI)"}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Quick Translate */}
      {!disabled && (
        <div className="p-3.5 rounded-xl border border-border/80 bg-muted/15 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Languages className="h-3.5 w-3.5 text-primary" /> Terjemahkan Entri
            </span>
            <span className="text-[10px] text-muted-foreground">
              {translatableFields.length} kolom aktif
            </span>
          </div>
          <div className="space-y-2">
            <LocalePicker
              value={translateTarget}
              onValueChange={setTranslateTarget}
              disabled={translating}
              placeholder="Pilih bahasa tujuan..."
              triggerClassName="h-8 text-xs bg-background"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={translating || translatableFields.length === 0}
              onClick={() => handleTranslateEntry(translateTarget)}
              className="w-full h-8 rounded-xl text-[11px] font-semibold gap-1.5"
            >
              {translating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3 text-primary" />}
              {translating
                ? `Menerjemahkan ke ${getWorldLocale(translateTarget).name}...`
                : `Terjemahkan ke ${getWorldLocale(translateTarget).name}`}
            </Button>
          </div>
          {pendingTranslations && (
            <div className="rounded-xl border border-primary/30 bg-background p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-primary">
                  Pratinjau ({Object.keys(pendingTranslations).length} kolom)
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[10px]"
                    onClick={() => setPendingTranslations(null)}
                  >
                    <X className="h-3 w-3 mr-0.5" /> Batal
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-6 px-2 text-[10px]"
                    onClick={() => {
                      onApplySuggestions(pendingTranslations)
                      setPendingTranslations(null)
                      toast({ title: "Terjemahan Diterapkan", description: "Jangan lupa simpan perubahan." })
                    }}
                  >
                    <Check className="h-3 w-3 mr-0.5" /> Terapkan
                  </Button>
                </div>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1.5 text-[11px]">
                {Object.entries(pendingTranslations).map(([slug, val]) => {
                  const fieldLabel = fields.find((f) => f.slug === slug)?.name || slug
                  return (
                    <div key={slug} className="rounded-lg bg-muted/40 p-1.5">
                      <p className="text-[10px] font-semibold text-muted-foreground">{fieldLabel}</p>
                      <p className="line-clamp-2 text-foreground">
                        {typeof val === "string" ? val.replace(/<[^>]+>/g, " ") : JSON.stringify(val)}
                      </p>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Workspace Brand Voice */}
      <div className="p-3.5 rounded-xl border border-border/80 bg-card space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
            <Volume2 className="h-3.5 w-3.5 text-primary" /> Brand Voice Workspace
          </span>
          {canEditVoice && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] gap-1"
              onClick={() => setVoiceOpen((prev) => !prev)}
            >
              <Settings2 className="h-3 w-3" />
              Atur
              {voiceOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </Button>
          )}
        </div>

        {brandVoice && !voiceOpen && (
          <div className="flex flex-wrap gap-1.5 text-[10px]">
            {brandVoice.brandName && (
              <Badge variant="secondary" className="rounded-md font-medium">
                {brandVoice.brandName}
              </Badge>
            )}
            <Badge variant="outline" className="rounded-md font-medium">
              Gaya: {TONE_LABELS[brandVoice.tone]}
            </Badge>
            <Badge variant="outline" className="rounded-md font-medium">
              Bahasa: {LANG_LABELS[brandVoice.language]}
            </Badge>
            {brandVoice.audience && (
              <p className="w-full text-[11px] text-muted-foreground mt-1 line-clamp-2">
                Audiens: {brandVoice.audience}
              </p>
            )}
          </div>
        )}

        {voiceOpen && canEditVoice && (
          <div className="space-y-2.5 pt-2 border-t border-border/60">
            <div className="space-y-1">
              <Label className="text-[11px]">Nama Brand / Instansi</Label>
              <Input
                className="h-8 text-xs rounded-lg"
                value={draftVoice.brandName}
                onChange={(e) => setDraftVoice((v) => ({ ...v, brandName: e.target.value }))}
                placeholder="Misal: SaCMS Cloud"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px]">Nada Tulisan</Label>
                <Select
                  value={draftVoice.tone}
                  onValueChange={(val) => setDraftVoice((v) => ({ ...v, tone: val as BrandVoiceConfig["tone"] }))}
                >
                  <SelectTrigger className="h-8 text-xs rounded-lg">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(TONE_LABELS).map(([k, label]) => (
                      <SelectItem key={k} value={k} className="text-xs">
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Bahasa Utama</Label>
                <Select
                  value={draftVoice.language}
                  onValueChange={(val) => setDraftVoice((v) => ({ ...v, language: val as BrandVoiceConfig["language"] }))}
                >
                  <SelectTrigger className="h-8 text-xs rounded-lg">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(LANG_LABELS).map(([k, label]) => (
                      <SelectItem key={k} value={k} className="text-xs">
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Target Audiens</Label>
              <Input
                className="h-8 text-xs rounded-lg"
                value={draftVoice.audience}
                onChange={(e) => setDraftVoice((v) => ({ ...v, audience: e.target.value }))}
                placeholder="Misal: Developer & Tim Digital UMKM"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Panduan Gaya Tambahan</Label>
              <Textarea
                rows={2}
                className="text-xs rounded-lg"
                value={draftVoice.guidelines}
                onChange={(e) => setDraftVoice((v) => ({ ...v, guidelines: e.target.value }))}
                placeholder="Misal: Gunakan kalimat aktif, hindari jargon berlebihan"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Kata Terlarang (pisah koma)</Label>
              <Input
                className="h-8 text-xs rounded-lg"
                value={forbiddenInput}
                onChange={(e) => setForbiddenInput(e.target.value)}
                placeholder="murahan, abal-abal"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setVoiceOpen(false)}>
                Batal
              </Button>
              <Button type="button" size="sm" className="h-7 text-xs" disabled={savingVoice} onClick={handleSaveBrandVoice}>
                {savingVoice && <Loader2 className="h-3 w-3 animate-spin mr-1" />}
                Simpan Brand Voice
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
