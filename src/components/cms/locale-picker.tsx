"use client"

import { useMemo, useState } from "react"
import { Check, ChevronsUpDown, Globe } from "lucide-react"
import { Button } from "@/components/ui/button"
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
import { WORLD_LOCALES, getWorldLocale, type WorldLocale } from "@/lib/world-locales"

interface LocalePickerProps {
  value: string
  onValueChange: (code: string) => void
  disabled?: boolean
  placeholder?: string
  excludeCodes?: Set<string>
  customLabels?: Record<string, string>
  triggerClassName?: string
  id?: string
}

export function LocalePicker({
  value,
  onValueChange,
  disabled = false,
  placeholder = "Pilih bahasa...",
  excludeCodes,
  customLabels,
  triggerClassName,
  id,
}: LocalePickerProps) {
  const [open, setOpen] = useState(false)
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
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setSearch("")
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label="Pilih bahasa"
          disabled={disabled}
          className={cn(
            "h-9 w-full justify-between rounded-xl text-xs bg-muted/20 border-border/80 px-3 font-normal",
            triggerClassName,
          )}
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            {selected ? (
              <>
                <span>{selected.flag}</span>
                <span className="font-semibold truncate">
                  {customLabels?.[selected.code] || selected.name}
                </span>
                <span className="text-[10px] text-muted-foreground uppercase">
                  ({selected.code})
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">{placeholder}</span>
            )}
          </span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(20rem,calc(100vw-2rem))] rounded-xl border-border bg-card p-0 shadow-lg"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={`Cari dari ${WORLD_LOCALES.length} bahasa (id, en, ja, ar...)`}
            value={search}
            onValueChange={setSearch}
            className="h-9 text-xs"
          />
          <div className="border-b border-border/60 px-3 py-1.5 text-[10px] text-muted-foreground flex items-center gap-1">
            <Globe className="h-3 w-3 shrink-0" />
            <span>{options.length} bahasa tersedia</span>
          </div>
          <CommandList className="max-h-64">
            <CommandEmpty className="py-6 text-center text-xs text-muted-foreground">
              Bahasa tidak ditemukan.
            </CommandEmpty>
            <CommandGroup>
              {options.map((opt) => {
                const isSelected = value === opt.code
                return (
                  <CommandItem
                    key={opt.code}
                    value={opt.code}
                    onSelect={() => {
                      onValueChange(opt.code)
                      setSearch("")
                      setOpen(false)
                    }}
                    className="text-xs rounded-lg cursor-pointer flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center min-w-0 truncate">
                      <span className="mr-1.5 shrink-0">{opt.flag}</span>
                      <span className="font-semibold truncate">
                        {customLabels?.[opt.code] || opt.name}
                      </span>
                      {opt.nativeName !== opt.name && (
                        <span className="text-muted-foreground ml-1 truncate">
                          · {opt.nativeName}
                        </span>
                      )}
                      <span className="text-muted-foreground ml-1 uppercase text-[10px] shrink-0">
                        ({opt.code})
                      </span>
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
  )
}
