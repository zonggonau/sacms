"use client"

import { useEffect, useId, useMemo, useState } from "react"
import { Check, ChevronsUpDown, Cpu } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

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
  id,
  value,
  onValueChange,
  disabled = false,
  compact = false,
}: AiModelSelectProps) {
  const autoId = useId()
  const triggerId = id || autoId
  const [open, setOpen] = useState(false)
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

  const selectedModel = models.find((m) => m.value === value)

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label
          htmlFor={triggerId}
          className={
            compact
              ? "text-[11px] font-bold flex items-center gap-1"
              : "text-xs font-bold flex items-center gap-1.5"
          }
        >
          <Cpu className="h-3.5 w-3.5 text-primary" /> Model AI
        </Label>
        <span className="text-[10px] text-muted-foreground">
          {loadingModels ? "Memuat..." : `${models.length} model`}
        </span>
      </div>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (!nextOpen) setSearch("")
        }}
      >
        <PopoverTrigger asChild>
          <Button
            id={triggerId}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className={cn(
              "w-full justify-between rounded-xl border-border/80 px-3 font-normal",
              compact
                ? "h-8 text-[11px] bg-background"
                : "h-9 text-xs bg-muted/20",
            )}
          >
            <span className="truncate font-semibold text-foreground">
              {selectedModel ? selectedModel.label : value || "Pilih model AI"}
            </span>
            <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-(--radix-popover-trigger-width) min-w-[260px] rounded-xl border-border bg-card p-0 shadow-lg"
        >
          <Command shouldFilter={false}>
            <CommandInput
              placeholder="Cari model (gemini, gpt, claude...)"
              value={search}
              onValueChange={setSearch}
              className="h-9 text-xs"
            />
            <CommandList className="max-h-64">
              <CommandEmpty className="py-5 text-center text-xs text-muted-foreground">
                Model tidak ditemukan.
              </CommandEmpty>
              <CommandGroup>
                {filteredModels.map((opt) => {
                  const isSelected = value === opt.value
                  return (
                    <CommandItem
                      key={opt.value}
                      value={opt.value}
                      onSelect={() => {
                        onValueChange(opt.value)
                        setSearch("")
                        setOpen(false)
                      }}
                      className="text-xs rounded-lg cursor-pointer flex items-center justify-between gap-2"
                    >
                      <span className="truncate">
                        <span className="font-semibold">{opt.label}</span>
                        <span className="text-muted-foreground ml-1.5 text-[11px]">({opt.value})</span>
                      </span>
                      <Check
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 text-primary",
                          isSelected ? "opacity-100" : "opacity-0",
                        )}
                      />
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
