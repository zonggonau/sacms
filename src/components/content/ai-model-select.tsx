"use client"

import { useEffect, useMemo, useState } from "react"
import { Cpu } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export interface AiModelOption {
  value: string
  label: string
  provider: string
}

export const DEFAULT_AI_MODEL = "google/gemini-2.5-flash"

const FALLBACK_MODELS: AiModelOption[] = [
  { value: DEFAULT_AI_MODEL, label: "Gemini 2.5 Flash", provider: "google" },
  { value: "openai/gpt-4o", label: "GPT-4o", provider: "openai" },
  { value: "openai/gpt-4o-mini", label: "GPT-4o Mini", provider: "openai" },
]

let cachedCatalog: AiModelOption[] | null = null
let inflightCatalog: Promise<AiModelOption[]> | null = null

async function loadAiModelCatalog(): Promise<AiModelOption[]> {
  if (cachedCatalog) return cachedCatalog
  if (!inflightCatalog) {
    inflightCatalog = fetch("/api/ai/models")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Gagal memuat katalog model"))))
      .then((data) => {
        const list = Array.isArray(data?.models) && data.models.length > 0 ? data.models : FALLBACK_MODELS
        cachedCatalog = list
        return list
      })
      .catch(() => FALLBACK_MODELS)
      .finally(() => {
        inflightCatalog = null
      })
  }
  return inflightCatalog
}

interface AiModelSelectProps {
  id?: string
  value: string
  onValueChange: (value: string) => void
  disabled?: boolean
  compact?: boolean
}

export function AiModelSelect({
  id = "ai-model-select",
  value,
  onValueChange,
  disabled = false,
  compact = false,
}: AiModelSelectProps) {
  const [models, setModels] = useState<AiModelOption[]>(cachedCatalog || FALLBACK_MODELS)
  const [loadingModels, setLoadingModels] = useState(!cachedCatalog)
  const [search, setSearch] = useState("")

  useEffect(() => {
    let cancelled = false
    loadAiModelCatalog().then((list) => {
      if (!cancelled) {
        setModels(list)
        setLoadingModels(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return models
    return models.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.value.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q),
    )
  }, [models, search])

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className={compact ? "text-[11px] font-bold flex items-center gap-1" : "text-xs font-bold flex items-center gap-1.5"}>
          <Cpu className="h-3.5 w-3.5 text-primary" /> Model AI
        </Label>
        <span className="text-[10px] text-muted-foreground">
          {loadingModels ? "Memuat..." : `${models.length} model`}
        </span>
      </div>
      <Select value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectTrigger id={id} className={compact ? "h-8 w-full rounded-xl text-[11px] bg-background border-border/80" : "h-9 w-full rounded-xl text-xs bg-muted/20 border-border/80"}>
          <SelectValue placeholder="Pilih model AI" />
        </SelectTrigger>
        <SelectContent className="rounded-xl border-border bg-card max-h-80">
          <div className="p-1.5 sticky top-0 bg-card z-10 border-b border-border/60">
            <Input
              placeholder="Cari model (gemini, gpt, claude...)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              className="h-7 text-xs rounded-lg"
            />
          </div>
          {filteredModels.length === 0 ? (
            <div className="py-4 text-center text-xs text-muted-foreground">Model tidak ditemukan</div>
          ) : (
            filteredModels.map((opt) => (
              <SelectItem key={opt.value} value={opt.value} className="text-xs rounded-lg">
                <span className="font-semibold">{opt.label}</span>
                <span className="text-muted-foreground ml-1.5">({opt.value})</span>
              </SelectItem>
            ))
          )}
        </SelectContent>
      </Select>
    </div>
  )
}
