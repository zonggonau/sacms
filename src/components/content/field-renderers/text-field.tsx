"use client"

import { useId } from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

interface TextFieldProps {
  value: string | number
  onChange: (value: string) => void
  label?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
  multiline?: boolean
  rows?: number
  error?: string
  type?: "text" | "number" | "email" | "password"
}

export function TextField({
  value,
  onChange,
  label,
  placeholder,
  required = false,
  disabled = false,
  multiline = false,
  rows = 3,
  error,
  type = "text",
}: TextFieldProps) {
  const inputId = useId()
  return (
    <div className="space-y-2">
      {label && (
        <Label htmlFor={inputId} className={error ? "text-destructive" : ""}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      {multiline ? (
        <Textarea
          id={inputId}
          value={value?.toString() || ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          rows={rows}
          className={cn("rounded-xl text-xs border-border/80", error && "border-destructive focus-visible:ring-destructive")}
        />
      ) : (
        <Input
          id={inputId}
          type={type}
          value={value?.toString() || ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          className={cn("h-10 rounded-xl text-xs border-border/80", error && "border-destructive focus-visible:ring-destructive")}
        />
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
