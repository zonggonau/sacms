"use client"

import { useEffect, useId, useState } from "react"
import { format } from "date-fns"
import { Calendar as CalendarIcon, X } from "lucide-react"
import { DateRange } from "react-day-picker"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Label } from "@/components/ui/label"
import { useIsMobile } from "@/hooks/use-mobile"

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

interface DateRangeFieldProps {
  value: { from: string; to: string } | null
  onChange: (value: { from: string; to: string } | null) => void
  label?: string
  required?: boolean
  disabled?: boolean
  error?: string
}

export function DateRangeField({
  value,
  onChange,
  label,
  required = false,
  disabled = false,
  error,
}: DateRangeFieldProps) {
  const triggerId = useId()
  const isMobile = useIsMobile()
  const [date, setDate] = useState<DateRange | undefined>(() => {
    const from = parseLocalDate(value?.from)
    if (!from) return undefined
    return { from, to: parseLocalDate(value?.to) }
  })

  useEffect(() => {
    const from = parseLocalDate(value?.from)
    if (from) {
      setDate({ from, to: parseLocalDate(value?.to) })
    } else {
      setDate(undefined)
    }
  }, [value?.from, value?.to])

  const handleSelect = (range: DateRange | undefined) => {
    setDate(range)
    if (range?.from) {
      onChange({
        from: toLocalDateString(range.from),
        to: range.to ? toLocalDateString(range.to) : "",
      })
    } else {
      onChange(null)
    }
  }

  return (
    <div className="space-y-2">
      {label && (
        <Label htmlFor={triggerId} className={cn(error ? "text-destructive" : "")}>
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      <div className="flex items-center gap-1.5">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              id={triggerId}
              disabled={disabled}
              aria-invalid={Boolean(error)}
              variant="outline"
              className={cn(
                "flex-1 justify-start text-left font-medium rounded-xl h-10 border-border/80 bg-background text-xs cursor-pointer",
                !date?.from && "text-muted-foreground font-normal",
                error && "border-destructive focus-visible:ring-destructive",
              )}
            >
              <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
              {date?.from ? (
                date.to ? (
                  <>
                    {format(date.from, "dd MMM yyyy")} – {format(date.to, "dd MMM yyyy")}
                  </>
                ) : (
                  format(date.from, "dd MMM yyyy")
                )
              ) : (
                <span>Pilih rentang tanggal...</span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0 rounded-2xl border-border bg-card shadow-xl overflow-hidden" align="start">
            <Calendar
              autoFocus
              mode="range"
              defaultMonth={date?.from}
              selected={date}
              onSelect={handleSelect}
              numberOfMonths={isMobile ? 1 : 2}
            />
          </PopoverContent>
        </Popover>
        {date?.from && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Hapus rentang tanggal"
            onClick={() => {
              setDate(undefined)
              onChange(null)
            }}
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
