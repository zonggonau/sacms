"use client"

import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

interface TextareaFieldProps {
  value: string
  onChange: (value: string) => void
  required?: boolean
  placeholder?: string
  label?: string
  error?: string
  disabled?: boolean
  rows?: number
}

export function TextareaField({
  value,
  onChange,
  required,
  placeholder,
  label,
  error,
  disabled,
  rows = 4,
}: TextareaFieldProps) {
  return (
    <div className="space-y-2">
      {label && (
        <Label className={error ? "text-destructive" : ""}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      <Textarea
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder || "Tulis teks..."}
        required={required}
        disabled={disabled}
        rows={rows}
        className={cn(
          "rounded-xl border-border/80 bg-background text-sm leading-relaxed resize-y min-h-[100px]",
          error && "border-destructive focus-visible:ring-destructive",
        )}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
