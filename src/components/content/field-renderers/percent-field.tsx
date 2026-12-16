"use client"

import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Percent } from "lucide-react"

interface PercentFieldProps {
  value: number | string | null | undefined
  onChange: (value: number | null) => void
  required?: boolean
  disabled?: boolean
  min?: number
  max?: number
  step?: number
}

export function PercentField({
  value,
  onChange,
  required = false,
  disabled = false,
  min = 0,
  max = 100,
  step = 1,
}: PercentFieldProps) {
  const isEmpty = value === null || value === undefined || value === ""
  const numericValue = isEmpty ? min : Number(value)
  const safeNumeric = Number.isFinite(numericValue) ? numericValue : min
  const rangeSpan = Math.max(1, max - min)
  const normalizedProgress = Math.min(Math.max(((safeNumeric - min) / rangeSpan) * 100, 0), 100)

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    if (raw === "") {
      onChange(null)
      return
    }
    const val = parseFloat(raw)
    if (!Number.isNaN(val)) {
      const clamped = Math.min(Math.max(val, min), max)
      onChange(clamped)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Input
            type="number"
            value={isEmpty ? "" : value}
            onChange={handleInputChange}
            min={min}
            max={max}
            step={step}
            required={required}
            disabled={disabled}
            placeholder="0"
            className="pr-9 h-10 bg-background border-border/80 rounded-xl text-xs font-mono font-bold"
          />
          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-muted-foreground">
            <Percent className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Mini Range Slider */}
        <input
          type="range"
          aria-label="Penggeser persentase"
          min={min}
          max={max}
          step={step}
          value={safeNumeric}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          disabled={disabled}
          className="w-28 sm:w-32 h-2 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
        />

        <span className="text-xs font-bold font-mono text-primary w-12 text-right tabular-nums">
          {isEmpty ? "—" : `${safeNumeric}%`}
        </span>
      </div>

      {/* Progress Bar Visualization */}
      <Progress value={isEmpty ? 0 : normalizedProgress} className="h-1.5 bg-muted/60" />
    </div>
  )
}
