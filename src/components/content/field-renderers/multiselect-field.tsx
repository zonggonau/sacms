"use client"

import { useState, useMemo, useId } from "react"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Check, X, ChevronDown, Search } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { normalizeSelectOptions } from "@/lib/select-options"

interface MultiSelectFieldProps {
  value: string[] | string | null
  onChange: (value: string[]) => void
  label?: string | React.ReactNode
  placeholder?: string
  required?: boolean
  disabled?: boolean
  error?: string
  options?: any
}

export function MultiSelectField({
  value,
  onChange,
  label,
  placeholder = "Pilih opsi...",
  required = false,
  disabled = false,
  error,
  options = [],
}: MultiSelectFieldProps) {
  const triggerId = useId()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")

  const normalizedOptions = useMemo(() => normalizeSelectOptions(options), [options])

  const selected: string[] = Array.isArray(value)
    ? value.map((v) => String(v))
    : typeof value === "string" && value.trim()
      ? value.split(",").map((v) => v.trim()).filter(Boolean)
      : []

  const filteredOptions = normalizedOptions.filter(
    (opt) =>
      opt.label.toLowerCase().includes(search.toLowerCase()) ||
      opt.value.toLowerCase().includes(search.toLowerCase()),
  )

  const toggleOption = (optValue: string) => {
    if (selected.includes(optValue)) {
      onChange(selected.filter((v) => v !== optValue))
    } else {
      onChange([...selected, optValue])
    }
  }

  const removeOption = (optValue: string) => {
    onChange(selected.filter((v) => v !== optValue))
  }

  return (
    <div className="space-y-2">
      {label &&
        (typeof label === "string" ? (
          <Label htmlFor={triggerId} className={cn(error ? "text-destructive" : "")}>
            {label}
            {required && <span className="text-destructive ml-1">*</span>}
          </Label>
        ) : (
          label
        ))}

      {/* Selected chips rendered outside the combobox button (avoids nested interactive elements) */}
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {selected.map((val) => {
            const matched = normalizedOptions.find((o) => o.value === val)
            const displayLabel = matched ? matched.label : val
            return (
              <Badge
                key={val}
                variant="secondary"
                className="px-2 py-0.5 h-6 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center gap-1 text-[11px] font-bold"
              >
                <span>{displayLabel}</span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={`Hapus ${displayLabel}`}
                    onClick={() => removeOption(val)}
                    className="ml-0.5 rounded-sm hover:bg-primary/20 p-0.5 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </Badge>
            )
          })}
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[11px] font-semibold text-muted-foreground hover:text-destructive px-1.5 py-0.5 rounded-md transition-colors cursor-pointer"
            >
              Hapus semua
            </button>
          )}
        </div>
      )}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={triggerId}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-invalid={Boolean(error)}
            disabled={disabled}
            className={cn(
              "w-full h-10 justify-between rounded-xl border-border/80 bg-background px-3 text-xs font-normal hover:bg-accent/50",
              error && "border-destructive focus-visible:ring-destructive",
            )}
          >
            <span className={selected.length === 0 ? "text-muted-foreground" : "text-foreground font-semibold"}>
              {selected.length === 0 ? placeholder : `${selected.length} opsi dipilih`}
            </span>
            <ChevronDown
              className={cn("h-4 w-4 text-muted-foreground transition-transform shrink-0", open && "rotate-180")}
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) p-0 rounded-xl border-border bg-card shadow-lg" align="start">
          <div className="p-2 border-b border-border/60">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                aria-label="Cari opsi"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari opsi..."
                className="pl-8 h-8 border-none shadow-none focus-visible:ring-0 bg-muted/30 text-xs rounded-lg"
              />
            </div>
          </div>
          <div className="max-h-[200px] overflow-y-auto p-1">
            {filteredOptions.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                Tidak ada opsi ditemukan
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = selected.includes(opt.value)
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleOption(opt.value)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs cursor-pointer transition-colors text-left",
                      isSelected
                        ? "bg-primary/10 text-primary font-bold"
                        : "hover:bg-accent text-foreground",
                    )}
                  >
                    <div
                      className={cn(
                        "h-4 w-4 rounded-sm border-2 flex items-center justify-center shrink-0 transition-all",
                        isSelected ? "bg-primary border-primary" : "border-muted-foreground/30",
                      )}
                    >
                      {isSelected && <Check className="h-3 w-3 text-primary-foreground" />}
                    </div>
                    <span className="truncate">{opt.label}</span>
                  </button>
                )
              })
            )}
          </div>
          {selected.length > 0 && (
            <div className="px-3 py-2 border-t border-border/60 bg-muted/10">
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                {selected.length} opsi dipilih
              </p>
            </div>
          )}
        </PopoverContent>
      </Popover>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
