"use client"

import { useId, useState } from "react"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Calendar, X } from "lucide-react"
import { Calendar as CalendarComponent } from "@/components/ui/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { cn } from "@/lib/utils"

function parseLocalDate(raw?: string | null): Date | undefined {
  if (!raw || typeof raw !== "string") return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (ymd) {
    const d = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]))
    return Number.isNaN(d.getTime()) ? undefined : d
  }
  const d = new Date(trimmed)
  return Number.isNaN(d.getTime()) ? undefined : d
}

function toLocalDateString(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

interface DateFieldProps {
  value: string | null
  onChange: (value: string | null) => void
  label?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
  error?: string
  includeTime?: boolean
}

export function DateField({
  value,
  onChange,
  label,
  placeholder = "Pilih tanggal...",
  required = false,
  disabled = false,
  error,
}: DateFieldProps) {
  const triggerId = useId()
  const [open, setOpen] = useState(false)
  const parsedDate = parseLocalDate(value)

  const displayLabel = parsedDate
    ? parsedDate.toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : placeholder

  return (
    <div className="space-y-2">
      {label && (
        <Label htmlFor={triggerId} className={error ? "text-destructive" : ""}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      <div className="flex items-center gap-1.5">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id={triggerId}
              type="button"
              variant="outline"
              disabled={disabled}
              aria-invalid={Boolean(error)}
              className={cn(
                "flex-1 justify-start text-left font-medium rounded-xl h-10 bg-background border-border/80 text-xs cursor-pointer",
                !parsedDate && "text-muted-foreground font-normal",
                error && "border-destructive focus-visible:ring-destructive",
              )}
            >
              <Calendar className="mr-2 h-4 w-4 shrink-0" />
              {displayLabel}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0 rounded-2xl border border-border bg-card shadow-xl overflow-hidden" align="start">
            <CalendarComponent
              mode="single"
              selected={parsedDate}
              defaultMonth={parsedDate}
              onSelect={(date) => {
                onChange(date ? toLocalDateString(date) : null)
                setOpen(false)
              }}
              autoFocus
            />
          </PopoverContent>
        </Popover>
        {parsedDate && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Hapus tanggal"
            onClick={() => onChange(null)}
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
