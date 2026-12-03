"use client"

import dynamic from "next/dynamic"
import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Sparkles, Loader2, Wand2, Scissors, Languages, Check, X } from "lucide-react"
import { toast } from "@/hooks/use-toast"
import { sanitizeHtml } from "@/lib/sanitize-html"
import type { AiFormTarget } from "@/lib/content/field-ai"
import "react-quill-new/dist/quill.snow.css"

const ReactQuill = dynamic(() => import("react-quill-new"), { ssr: false })
const ReactQuillAny = ReactQuill as any

const fullModules = {
  toolbar: [
    [{ header: [1, 2, 3, false] }],
    ["bold", "italic", "underline", "strike"],
    [{ list: "ordered" }, { list: "bullet" }],
    [{ indent: "-1" }, { indent: "+1" }],
    [{ align: [] }],
    ["link", "image"],
    ["blockquote", "code-block"],
    ["clean"],
  ],
}

const simpleModules = {
  toolbar: [
    ["bold", "italic", "underline"],
    [{ list: "ordered" }, { list: "bullet" }],
    ["link"],
    ["clean"],
  ],
}

const fullFormats = [
  "header",
  "bold",
  "italic",
  "underline",
  "strike",
  "list",
  "align",
  "link",
  "image",
  "blockquote",
  "code-block",
]

const simpleFormats = [
  "bold",
  "italic",
  "underline",
  "list",
  "link",
]

interface RichTextEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  minHeight?: number
  simple?: boolean
  disabled?: boolean
  tenantSlug?: string
  documentId?: string
  fieldSlug?: string
  formTarget?: AiFormTarget
  aiContext?: Record<string, string>
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = "Mulai menulis...",
  minHeight = 260,
  simple = false,
  disabled = false,
  tenantSlug,
  fieldSlug,
  formTarget,
  aiContext,
}: RichTextEditorProps) {
  const editorId = useId().replace(/:/g, "")
  const [aiPrompt, setAiPrompt] = useState("")
  const [isGenerating, setIsGenerating] = useState(false)
  const [isAiOpen, setIsAiOpen] = useState(false)
  const [pendingSuggestion, setPendingSuggestion] = useState<string | null>(null)
  const [pendingMode, setPendingMode] = useState<"replace" | "append">("replace")

  const canUseInlineAi = Boolean(tenantSlug && formTarget && fieldSlug && !disabled)

  const runAiAction = async (
    action: "generate" | "improve" | "summarize" | "translate",
    opts?: { prompt?: string; targetLanguage?: "id" | "en"; mode?: "replace" | "append" },
  ) => {
    if (!tenantSlug || !formTarget || !fieldSlug) return
    setIsGenerating(true)
    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/content-assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          form: formTarget,
          fieldSlug,
          prompt: opts?.prompt,
          content: value || "",
          context: aiContext ?? {},
          ...(opts?.targetLanguage ? { targetLanguage: opts.targetLanguage } : {}),
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || "Gagal memproses konten dengan AI")
      }

      const first = Array.isArray(data.suggestions) ? data.suggestions[0] : data.result
      if (typeof first !== "string" || !first.trim()) {
        throw new Error("AI tidak menghasilkan saran konten.")
      }

      const safeHtml = sanitizeHtml(first)
      setPendingSuggestion(safeHtml)
      setPendingMode(opts?.mode ?? (action === "generate" && value ? "append" : "replace"))
      setIsAiOpen(false)
      setAiPrompt("")
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Terjadi Kesalahan AI",
        description: err?.message || "Gagal membuat konten dengan AI",
      })
    } finally {
      setIsGenerating(false)
    }
  }

  const applySuggestion = (mode: "replace" | "append") => {
    if (!pendingSuggestion) return
    const next = mode === "append" && value ? `${value}<p><br></p>${pendingSuggestion}` : pendingSuggestion
    onChange(sanitizeHtml(next))
    setPendingSuggestion(null)
    toast({ title: "Saran AI diterapkan" })
  }

  return (
    <div
      data-rte-id={editorId}
      className="bg-background relative group rounded-xl border border-border/80 overflow-hidden"
    >
      {canUseInlineAi && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-muted/30 border-b border-border/60">
          <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            AI Writing Assistant
          </span>
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isGenerating}
                  className="h-7 px-2.5 rounded-lg text-[11px] font-semibold text-primary hover:bg-primary/10 gap-1.5"
                >
                  {isGenerating ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Wand2 className="w-3 h-3" />
                  )}
                  Aksi Cepat AI
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 rounded-xl">
                <DropdownMenuLabel className="text-[11px]">Sunting Teks Ini</DropdownMenuLabel>
                <DropdownMenuItem
                  disabled={!value?.trim()}
                  onClick={() => runAiAction("improve", { mode: "replace" })}
                >
                  <Wand2 className="w-3.5 h-3.5 mr-2 text-primary" />
                  Rapikan Gaya & Tata Bahasa
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!value?.trim()}
                  onClick={() => runAiAction("summarize", { mode: "replace" })}
                >
                  <Scissors className="w-3.5 h-3.5 mr-2 text-primary" />
                  Persingkat / Ringkas
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[11px]">Terjemahkan</DropdownMenuLabel>
                <DropdownMenuItem
                  disabled={!value?.trim()}
                  onClick={() => runAiAction("translate", { targetLanguage: "en", mode: "replace" })}
                >
                  <Languages className="w-3.5 h-3.5 mr-2 text-primary" />
                  Terjemahkan ke English
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!value?.trim()}
                  onClick={() => runAiAction("translate", { targetLanguage: "id", mode: "replace" })}
                >
                  <Languages className="w-3.5 h-3.5 mr-2 text-primary" />
                  Terjemahkan ke Indonesia
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Dialog open={isAiOpen} onOpenChange={setIsAiOpen}>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isGenerating}
                  className="h-7 px-2.5 rounded-lg border-primary/30 text-primary text-[11px] font-bold hover:bg-primary/10 gap-1"
                >
                  <Sparkles className="w-3 h-3" /> Buat Draf
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-[440px] rounded-2xl border-border/80 bg-card shadow-xl">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base font-bold">
                    <Sparkles className="w-4 h-4 text-primary" /> Buat Draf Konten dengan AI
                  </DialogTitle>
                </DialogHeader>
                <div className="py-3 space-y-2">
                  <Textarea
                    placeholder="Jelaskan topik atau poin penting yang ingin ditulis... (Contoh: 'Tulis 2 paragraf pengantar tentang keunggulan kopi arabika Gayo')"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    rows={4}
                    className="resize-none rounded-xl border-border/80 text-xs leading-relaxed"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Menggunakan 1 kredit AI • Mengikuti Brand Voice workspace & dapat ditinjau sebelum diterapkan.
                  </p>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsAiOpen(false)}
                    className="rounded-xl text-xs font-semibold"
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    onClick={() => runAiAction("generate", { prompt: aiPrompt.trim() })}
                    disabled={!aiPrompt.trim() || isGenerating}
                    className="rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    {isGenerating ? (
                      <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 mr-2" />
                    )}
                    Generate Draf
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      )}

      {pendingSuggestion && (
        <div className="p-3 bg-primary/5 border-b border-primary/20 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-primary flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Pratinjau Saran AI
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => applySuggestion("append")}
                className="h-7 text-[11px] rounded-lg"
              >
                Sisipkan di Bawah
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => applySuggestion(pendingMode)}
                className="h-7 text-[11px] rounded-lg gap-1"
              >
                <Check className="w-3 h-3" /> {pendingMode === "append" ? "Tambahkan" : "Ganti Isi"}
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Tolak saran AI"
                onClick={() => setPendingSuggestion(null)}
                className="h-7 w-7 rounded-lg"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
          <div
            className="prose prose-sm dark:prose-invert max-w-none max-h-48 overflow-y-auto rounded-lg bg-background p-2.5 border border-border/60 text-xs"
            dangerouslySetInnerHTML={{ __html: pendingSuggestion }}
          />
        </div>
      )}

      <ReactQuillAny
        theme="snow"
        readOnly={disabled}
        value={value || ""}
        onChange={(content: string, _delta: unknown, source: string) => {
          if (source === "user" && !disabled) {
            onChange(sanitizeHtml(content))
          }
        }}
        placeholder={placeholder}
        modules={simple ? simpleModules : fullModules}
        formats={simple ? simpleFormats : fullFormats}
      />
      <style jsx>{`
        [data-rte-id="${editorId}"] :global(.ql-container) {
          min-height: ${minHeight}px;
          font-size: 14px;
          border: none;
        }
        [data-rte-id="${editorId}"] :global(.ql-toolbar) {
          border: none;
          border-bottom: 1px solid hsl(var(--border) / 0.6);
        }
      `}</style>
    </div>
  )
}
