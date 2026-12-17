"use client"

import { useId } from "react"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"

interface BooleanFieldProps {
  id?: string
  value: boolean
  onChange: (value: boolean) => void
  label?: string
  required?: boolean
  disabled?: boolean
  error?: string
  showStatusLabel?: boolean
}

export function BooleanField({
  id,
  value,
  onChange,
  label,
  required = false,
  disabled = false,
  error,
  showStatusLabel = false,
}: BooleanFieldProps) {
  const fallbackId = useId()
  const switchId = id || fallbackId
  const checked = Boolean(value)
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2.5 h-10 px-3 rounded-xl border border-border/80 bg-background/80">
        <Switch
          id={switchId}
          checked={checked}
          onCheckedChange={onChange}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          className={error ? "border-destructive" : ""}
        />
        {label ? (
          <Label htmlFor={switchId} className={`text-xs font-semibold cursor-pointer ${error ? "text-destructive" : "text-foreground"}`}>
            {label}
            {required && <span className="text-destructive ml-1">*</span>}
          </Label>
        ) : showStatusLabel ? (
          <Label htmlFor={switchId} className="text-xs font-medium text-muted-foreground cursor-pointer select-none">
            {checked ? "Aktif / Ya" : "Nonaktif / Tidak"}
          </Label>
        ) : null}
      </div>
      {error && label && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
