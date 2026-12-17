"use client"

import { useCallback, useEffect, useId, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

interface CurrencyFieldProps {
  value: number | null | undefined
  onChange: (value: number | null) => void
  label?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
  error?: string
  currency?: string
}

export function CurrencyField({
  value,
  onChange,
  label,
  placeholder = "0",
  required = false,
  disabled = false,
  error,
  currency = "IDR",
}: CurrencyFieldProps) {
  const inputId = useId()
  const [displayValue, setDisplayValue] = useState<string>("")
  const [focused, setFocused] = useState(false)

  const formatNumber = useCallback(
    (num: number | string) => {
      if (num === null || num === undefined || num === "") return ""
      const cleanNum = String(num).replace(/[^\d.-]/g, "")
      if (!cleanNum || Number.isNaN(Number(cleanNum))) return ""
      const locale = currency === "IDR" ? "id-ID" : "en-US"
      return new Intl.NumberFormat(locale, {
        minimumFractionDigits: 0,
        maximumFractionDigits: currency === "IDR" ? 0 : 2,
      }).format(Number(cleanNum))
    },
    [currency],
  )

  useEffect(() => {
    if (focused) return
    if (value !== null && value !== undefined && !Number.isNaN(Number(value))) {
      setDisplayValue(formatNumber(value))
    } else {
      setDisplayValue("")
    }
  }, [value, focused, formatNumber])

  const parseNumber = (val: string): number | null => {
    const normalized =
      currency === "IDR"
        ? val.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, "")
        : val.replace(/,/g, "").replace(/[^\d.-]/g, "")
    if (!normalized || normalized === "-" || normalized === ".") return null
    const parsed = Number(normalized)
    return Number.isFinite(parsed) ? parsed : null
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setDisplayValue(val)
    onChange(parseNumber(val))
  }

  const handleBlur = () => {
    setFocused(false)
    if (value !== null && value !== undefined && !Number.isNaN(Number(value))) {
      setDisplayValue(formatNumber(value))
    }
  }

  const handleFocus = () => {
    setFocused(true)
    if (value !== null && value !== undefined && !Number.isNaN(Number(value))) {
      setDisplayValue(String(value))
    }
  }

  return (
    <div className="space-y-2">
      {label && (
        <Label htmlFor={inputId} className={cn(error ? "text-destructive" : "")}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      <div className="relative">
        <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-xs text-muted-foreground font-semibold">
          {currency}
        </div>
        <Input
          id={inputId}
          type="text"
          inputMode="decimal"
          value={displayValue}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          className={cn(
            "pl-12 rounded-xl h-10 border-border/80 text-xs font-medium",
            error && "border-destructive focus-visible:ring-destructive",
          )}
        />
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
