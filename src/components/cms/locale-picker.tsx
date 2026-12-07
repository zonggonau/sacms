"use client"

import { useMemo, useState } from "react"
import { Globe } from "lucide-react"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { WORLD_LOCALES, getWorldLocale, type WorldLocale } from "@/lib/world-locales"

interface LocalePickerProps {
  value: string
  onValueChange: (code: string) => void
  disabled?: boolean
  placeholder?: string
  excludeCodes?: Set<string>
  customLabels?: Record<string, string>
  triggerClassName?: string
}

export function LocalePicker({
  value,
  onValueChange,
  disabled = false,
  placeholder = "Pilih bahasa...",
  excludeCodes,
  customLabels,
  triggerClassName,
}: LocalePickerProps) {
  const [search, setSearch] = useState("")

  const options = useMemo<WorldLocale[]>(() => {
    const base = excludeCodes
      ? WORLD_LOCALES.filter((l) => !excludeCodes.has(l.code))
      : [...WORLD_LOCALES]

    const q = search.trim().toLowerCase()
    if (!q) return base
    return base.filter((l) => {
      const custom = customLabels?.[l.code]?.toLowerCase() || ""
      return (
        l.code.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q) ||
        l.nativeName.toLowerCase().includes(q) ||
        custom.includes(q)
      )
    })
  }, [excludeCodes, search, customLabels])

  const selected = value ? getWorldLocale(value) : null

  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (next) {
          onValueChange(next)
          setSearch("")
        }
      }}
      disabled={disabled}
    >
      <SelectTrigger className={triggerClassName || "h-9 w-full rounded-xl text-xs bg-muted/20 border-border/80"}>
        <SelectValue placeholder={placeholder}>
          {selected ? (
            <span className="inline-flex items-center gap-1.5 truncate">
              <span>{selected.flag}</span>
              <span className="font-semibold truncate">{customLabels?.[selected.code] || selected.name}</span>
              <span className="text-[10px] text-muted-foreground uppercase">({selected.code})</span>
            </span>
          ) : (
            placeholder
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="rounded-xl border-border bg-card max-h-80 w-72">
        <div className="p-1.5 sticky top-0 bg-card z-10 border-b border-border/60 space-y-1">
          <Input
            placeholder={`Cari dari ${WORLD_LOCALES.length} bahasa (id, en, ja, ar...)`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            className="h-7 text-xs rounded-lg"
          />
          <p className="text-[10px] text-muted-foreground px-1 flex items-center gap-1">
            <Globe className="h-3 w-3" /> {options.length} bahasa tersedia
          </p>
        </div>
        {options.length === 0 ? (
          <div className="py-4 text-center text-xs text-muted-foreground">Bahasa tidak ditemukan</div>
        ) : (
          options.map((opt) => (
            <SelectItem key={opt.code} value={opt.code} className="text-xs rounded-lg">
              <span className="mr-1.5">{opt.flag}</span>
              <span className="font-semibold">{customLabels?.[opt.code] || opt.name}</span>
              {opt.nativeName !== opt.name && (
                <span className="text-muted-foreground ml-1">· {opt.nativeName}</span>
              )}
              <span className="text-muted-foreground ml-1 uppercase text-[10px]">({opt.code})</span>
            </SelectItem>
          ))
        )}
      </SelectContent>
    </Select>
  )
}
