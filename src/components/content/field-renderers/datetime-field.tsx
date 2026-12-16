"use client"

import { useId } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

function normalizeDateTimeValue(raw: string, type: "time" | "datetime" | "timestamp"): string {
  if (!raw || typeof raw !== "string") return ""
  if (type === "time") {
    const match = /(\d{2}:\d{2})/.exec(raw)
    return match ? match[1] : raw
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return raw
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return raw.slice(0, 16)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  const hh = String(d.getHours()).padStart(2, "0")
  const mm = String(d.getMinutes()).padStart(2, "0")
  return `${y}-${m}-${day}T${hh}:${mm}`
}

interface DateTimeFieldProps {
  value: string
  onChange: (value: string) => void
  required?: boolean
  disabled?: boolean
  error?: string
  placeholder?: string
  label?: string
  type?: "time" | "datetime" | "timestamp"
}

export function DateTimeField({
  value,
  onChange,
  required,
  disabled = false,
  error,
  placeholder,
  label,
  type = "datetime",
}: DateTimeFieldProps) {
  const inputId = useId()
  const inputType = type === "time" ? "time" : "datetime-local"
  const normalizedValue = normalizeDateTimeValue(value, type)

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
        type={inputType}
        value={normalizedValue}
        onChange={(e) => onChange(e.target.value)}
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
