"use client"

import { useEffect, useId, useRef, useState } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Loader2, Sparkles, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { AiModelSelect, DEFAULT_AI_MODEL } from "@/components/content/ai-model-select"
import {
  aiFormContext,
  aiPreviewText,
  isAiFieldEmpty,
  normalizeAiFieldValue,
  smartFillFields,
  visibleAiFields,
  SMART_FILL_CREDIT_COST,
  type AiField,
  type AiFieldValue,
  type AiFormTarget,
} from "@/lib/content/field-ai"

interface AISmartFillProps {
  tenantSlug: string
  form: AiFormTarget
  contentTypeName: string
  schema: AiField[]
  currentValues: Record<string, unknown>
  onApply: (data: Record<string, AiFieldValue>) => void
  defaultModel?: string
  /** Called after each generation attempt, so a shown credit balance can refresh. */
  onGenerated?: () => void
}

function describe(value: unknown, field: AiField) {
  if (isAiFieldEmpty(value, field)) return "Kosong"
  if (typeof value === "string") {
    return aiPreviewText(value, field)
  }
  if (field.type === "seo" && value && typeof value === "object") {
    const seo = value as Record<string, unknown>
    return [seo.meta_title, seo.meta_description].filter((item) => typeof item === "string" && item).join("\n")
  }
  return String(value)
}

export function AISmartFill({ tenantSlug, form, contentTypeName, schema, currentValues, onApply, defaultModel, onGenerated }: AISmartFillProps) {
  const baseId = useId()
  const abortRef = useRef<AbortController | null>(null)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [prompt, setPrompt] = useState("")
  const [includeFilled, setIncludeFilled] = useState(false)
  const [model, setModel] = useState(defaultModel || DEFAULT_AI_MODEL)
  const [suggestions, setSuggestions] = useState<Record<string, AiFieldValue> | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState("")

  useEffect(() => {
    if (defaultModel) setModel(defaultModel)
  }, [defaultModel])

  const eligible = smartFillFields(visibleAiFields(schema, currentValues), form)
  if (eligible.length === 0) return null

  const overwrite = (field: AiField) => !isAiFieldEmpty(currentValues[field.slug], field)
  const candidates = eligible.filter((field) => includeFilled || !overwrite(field)).slice(0, 64)
  const context = aiFormContext(schema, currentValues, form)
  const canGenerate = candidates.length > 0 && (!!prompt.trim() || Object.keys(context).length > 0)
  const proposed = eligible.filter((field) => suggestions?.[field.slug] != null)

  function cancelGeneration() {
    abortRef.current?.abort()
    abortRef.current = null
    setLoading(false)
  }

  function changeOpen(next: boolean) {
    if (!next && loading) {
      cancelGeneration()
    }
    setOpen(next)
    if (!next) {
      setPrompt("")
      setSuggestions(null)
      setSelected([])
      setIncludeFilled(false)
      setError("")
    }
  }

  async function generate() {
    if (loading || !canGenerate) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setSuggestions(null)
    setSelected([])
    setError("")
    try {
      const response = await fetch("/api/tenant/" + encodeURIComponent(tenantSlug) + "/ai/smart-fill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          form,
          fieldSlugs: candidates.map((field) => field.slug),
          prompt,
          context,
          model,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (controller.signal.aborted) return
      if (!response.ok || !data.content) throw new Error(data.error || "Smart Fill gagal.")
      const result = Object.fromEntries(candidates.flatMap((field) => {
        const suggestion = normalizeAiFieldValue(field, data.content[field.slug])
        return suggestion === null ? [] : [[field.slug, suggestion]]
      }))
      if (Object.keys(result).length === 0) throw new Error("AI tidak menghasilkan saran yang sesuai.")
      setSuggestions(result)
      setSelected(candidates.filter((field) => field.slug in result && !overwrite(field)).map((field) => field.slug))
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return
      setError(err instanceof Error ? err.message : "Smart Fill gagal.")
    } finally {
      onGenerated?.()
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
      }
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={changeOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button type="button" variant="outline" className="h-9 gap-1.5 bg-emerald-500/10 px-3.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
          <Sparkles className="size-4" aria-hidden="true" /> AI Smart Fill
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/20 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onEscapeKeyDown={(e) => { if (loading) e.preventDefault() }}
          onPointerDownOutside={(e) => { if (loading) e.preventDefault() }}
          className="fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col border-l border-border bg-card shadow-2xl duration-300 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:w-[520px] lg:w-[560px]"
        >
          {/* Header */}
          <div className="flex items-center gap-2.5 border-b border-border/70 bg-gradient-to-r from-emerald-500/10 via-primary/5 to-transparent px-5 py-4 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 flex items-center justify-center text-white shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="text-sm font-black text-foreground leading-tight">
                AI Smart Fill
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-[11px] text-muted-foreground truncate">
                Pilih saran yang ingin diterapkan ke formulir {contentTypeName}.
              </DialogPrimitive.Description>
            </div>
            {!loading && (
              <DialogPrimitive.Close
                aria-label="Tutup"
                className="shrink-0 rounded-lg p-1.5 text-muted-foreground opacity-70 transition-all hover:opacity-100 hover:bg-muted focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:outline-hidden cursor-pointer"
              >
                <X className="size-4" />
              </DialogPrimitive.Close>
            )}
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
            <AiModelSelect id={`${baseId}-model`} value={model} onValueChange={setModel} disabled={loading} />

            <div className="space-y-1.5">
              <Label htmlFor={`${baseId}-brief`} className="text-xs font-bold">Informasi sumber</Label>
              <Textarea
                id={`${baseId}-brief`}
                rows={4}
                maxLength={4000}
                disabled={loading}
                placeholder="Masukkan fakta, profil singkat, atau arahan penulisan..."
                value={prompt}
                onChange={(event) => { setPrompt(event.target.value); setSuggestions(null); setSelected([]) }}
                className="rounded-xl text-xs"
              />
            </div>

            <div className="flex items-center gap-2">
              <Checkbox
                id={`${baseId}-include-filled`}
                checked={includeFilled}
                disabled={loading}
                onCheckedChange={(value) => { setIncludeFilled(value === true); setSuggestions(null); setSelected([]) }}
              />
              <Label htmlFor={`${baseId}-include-filled`} className="text-xs cursor-pointer">
                Sertakan field yang sudah berisi
              </Label>
            </div>

            <p className="text-[11px] text-muted-foreground rounded-xl bg-muted/30 border border-border/60 px-3 py-2">
              {SMART_FILL_CREDIT_COST} kredit per generasi. Meninjau dan menerapkan saran tidak memakai kredit tambahan.
            </p>

            {candidates.length === 0 && (
              <p className="text-xs text-muted-foreground">Semua field penulisan sudah terisi.</p>
            )}
            {error && (
              <p role="alert" className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl px-3 py-2">
                {error}
              </p>
            )}

            {suggestions && (
              <fieldset className="space-y-2.5 pt-1">
                <legend className="text-xs font-bold text-foreground mb-1">Pratinjau hasil</legend>
                {proposed.map((field, index) => (
                  <div key={field.slug} className="space-y-2 rounded-xl border border-border/80 bg-muted/10 p-3">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id={"smart-fill-result-" + index}
                        checked={selected.includes(field.slug)}
                        onCheckedChange={(checked) => setSelected((previous) => checked === true
                          ? [...previous, field.slug] : previous.filter((slug) => slug !== field.slug))}
                      />
                      <Label htmlFor={"smart-fill-result-" + index} className="text-xs font-bold cursor-pointer">
                        {field.name}
                      </Label>
                      {overwrite(field) && (
                        <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded-full">
                          Mengganti isi
                        </span>
                      )}
                    </div>
                    <dl className="grid gap-2 text-xs sm:grid-cols-2">
                      <div className="min-w-0 rounded-lg bg-background/60 border border-border/50 p-2">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-0.5">Saat ini</dt>
                        <dd className="whitespace-pre-wrap break-words text-[11px]">{describe(currentValues[field.slug], field)}</dd>
                      </div>
                      <div className="min-w-0 rounded-lg bg-emerald-500/5 border border-emerald-500/20 p-2">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-0.5">Saran</dt>
                        <dd className="whitespace-pre-wrap break-words text-[11px]">{describe(suggestions[field.slug], field)}</dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </fieldset>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 border-t border-border/60 bg-muted/20 px-5 py-3 flex flex-wrap items-center justify-end gap-2">
            {loading ? (
              <Button type="button" variant="outline" size="sm" onClick={cancelGeneration} className="rounded-xl text-xs">
                Batalkan
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" onClick={() => changeOpen(false)} className="rounded-xl text-xs">
                Batal
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" disabled={!canGenerate || loading} onClick={generate} className="rounded-xl text-xs font-bold gap-1.5">
              {loading && <Loader2 className="size-3.5 animate-spin" />}
              {suggestions ? "Buat ulang" : "Pratinjau hasil"}
            </Button>
            {suggestions && (
              <Button
                type="button"
                size="sm"
                disabled={selected.length === 0}
                onClick={() => {
                  onApply(Object.fromEntries(proposed.filter((field) => selected.includes(field.slug)).map((field) => [field.slug, suggestions[field.slug]])))
                  changeOpen(false)
                }}
                className="rounded-xl text-xs font-bold"
              >
                Terapkan yang dipilih
              </Button>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
