"use client"

import { useEffect, useId, useMemo, useState } from "react"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Loader2, X } from "lucide-react"
import { normalizeSelectOptions, type SelectOption } from "@/lib/select-options"
import { cn } from "@/lib/utils"

export type { SelectOption }

interface SelectFieldProps {
  value: string
  onChange: (value: string) => void
  label?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
  error?: string
  options?: any
  jsonPath?: string
  tenantSlug?: string
}

export function SelectField({
  value,
  onChange,
  label,
  placeholder = "Pilih opsi...",
  required = false,
  disabled = false,
  error,
  options = [],
  jsonPath,
  tenantSlug,
}: SelectFieldProps) {
  const triggerId = useId()
  const staticOptions = useMemo(() => normalizeSelectOptions(options), [options])
  const [fetchedOptions, setFetchedOptions] = useState<SelectOption[] | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!jsonPath || !tenantSlug) {
      setFetchedOptions(null)
      return
    }

    let active = true
    const fetchOptions = async () => {
      setLoading(true)
      try {
        const response = await fetch(jsonPath)
        if (response.ok) {
          const data = await response.json()
          if (active) setFetchedOptions(normalizeSelectOptions(data))
        } else if (active) {
          setFetchedOptions(null)
        }
      } catch (err) {
        console.error("Error fetching options:", err)
        if (active) setFetchedOptions(null)
      } finally {
        if (active) setLoading(false)
      }
    }

    void fetchOptions()
    return () => {
      active = false
    }
  }, [jsonPath, tenantSlug])

  const safeOptions = fetchedOptions ?? staticOptions

  return (
    <div className="space-y-2">
      {label && (
        <Label htmlFor={triggerId} className={error ? "text-destructive" : ""}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      <div className="flex items-center gap-1.5">
        <Select value={value || ""} onValueChange={onChange} disabled={loading || disabled}>
          <SelectTrigger
            id={triggerId}
            aria-invalid={Boolean(error)}
            className={cn(
              "w-full h-10 rounded-xl text-xs border-border/80",
              error && "border-destructive focus-visible:ring-destructive",
            )}
          >
            {loading ? (
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Memuat...</span>
              </div>
            ) : (
              <SelectValue placeholder={placeholder} />
            )}
          </SelectTrigger>
          <SelectContent className="rounded-xl">
            {safeOptions.length === 0 ? (
              <SelectItem value="no-options" disabled>
                Tidak ada opsi tersedia
              </SelectItem>
            ) : (
              safeOptions.map((option, index) => {
                const optLabel = option.label
                const optValue = option.value || `opt-${index}`
                const optKey = `opt-${index}-${optValue}`

                return (
                  <SelectItem key={optKey} value={optValue} className="text-xs">
                    {optLabel}
                  </SelectItem>
                )
              })
            )}
          </SelectContent>
        </Select>
        {!required && value && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Hapus pilihan"
            onClick={() => onChange("")}
            className="h-10 w-10 shrink-0 rounded-xl text-muted-foreground hover:text-destructive"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
