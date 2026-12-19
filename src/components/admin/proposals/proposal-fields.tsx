"use client"

import type { ReactNode } from "react"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { CLIENT_TYPES } from "@/lib/proposal-document"
import { cn } from "@/lib/utils"

export function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string
  hint?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label className="flex flex-col items-stretch gap-1.5 text-sm font-medium">
        <span>{label}</span>
        {children}
      </Label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function ClientTypeSelect({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) {
  // Older offers hold free text here; keep it selectable instead of dropping it.
  const options: string[] = value && !CLIENT_TYPES.some((type) => type === value) ? [value, ...CLIENT_TYPES] : [...CLIENT_TYPES]
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className="w-full font-normal">
        <SelectValue placeholder="Pilih jenis klien" />
      </SelectTrigger>
      <SelectContent>
        {options.map((type) => (
          <SelectItem key={type} value={type}>
            {type}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
