"use client"

import { useId } from "react"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"

interface BooleanFieldProps {
  value: boolean
  onChange: (value: boolean) => void
  label?: string
  required?: boolean
  disabled?: boolean
  error?: string
}

export function BooleanField({
  value,
  onChange,
  label,
  required = false,
  disabled = false,
  error,
}: BooleanFieldProps) {
  const switchId = useId()
  return (
    <div className="space-y-2">
      <div className="flex items-center space-x-2">
        <Switch
          id={switchId}
          checked={Boolean(value)}
          onCheckedChange={onChange}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          className={error ? "border-destructive" : ""}
        />
        {label && (
          <Label htmlFor={switchId} className={error ? "text-destructive" : ""}>
            {label}
            {required && <span className="text-destructive ml-1">*</span>}
          </Label>
        )}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
