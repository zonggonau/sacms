"use client"

import { useEffect, useId, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

interface NumberFieldProps {
  value: string | number | null | undefined
  onChange: (value: string | number) => void
  required?: boolean
  disabled?: boolean
  error?: string
  placeholder?: string
  label?: string
  type?: "number" | "integer" | "decimal" | "biginteger" | "float"
}

export function NumberField({
  value,
  onChange,
  required,
  disabled = false,
  error,
  placeholder,
  label,
  type = "number",
}: NumberFieldProps) {
  const inputId = useId()
  const [rawValue, setRawValue] = useState<string>(() => (value === null || value === undefined ? "" : String(value)))
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (focused) return
    setRawValue(value === null || value === undefined ? "" : String(value))
  }, [value, focused])

  const isInt = type === "integer" || type === "biginteger"

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setRawValue(val)
    if (val === "") {
      onChange("")
      return
    }

    if (isInt) {
      const intVal = parseInt(val, 10)
      onChange(Number.isNaN(intVal) ? val : intVal)
    } else {
      const floatVal = parseFloat(val)
      onChange(Number.isNaN(floatVal) ? val : floatVal)
    }
  }

  return (
    <div className="space-y-2">
      {label && (
        <Label htmlFor={inputId} className={error ? "text-destructive" : ""}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      <Input
        id={inputId}
        type="number"
        step={isInt ? "1" : "any"}
        value={rawValue}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={handleChange}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        className={cn(
          "h-10 rounded-xl text-xs border-border/80",
          error && "border-destructive focus-visible:ring-destructive",
        )}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
