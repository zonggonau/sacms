"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronLeft, ChevronRight, Clock, CheckCircle2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { extractEntryLabel, type RelationLabelItem } from "@/lib/relation-labels"

const WEEKDAY_LABELS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"]
const MONTH_LABELS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
]

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** Local YYYY-MM-DD key so UTC+7 / WIB dates never drift by -1 day vs `toISOString()`. */
function toLocalDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

interface CalendarEntry {
  id: string
  status: string
  data: any
  scheduledAt?: string | null
  publishedAt?: string | null
}

const SYSTEM_DATE_SOURCE = "__system__"

function getCalendarDate(entry: CalendarEntry, dateSource: string = SYSTEM_DATE_SOURCE): Date | null {
  if (dateSource !== SYSTEM_DATE_SOURCE) {
    const raw = entry.data?.[dateSource]
    if (typeof raw !== "string" || !raw) return null
    // Plain YYYY-MM-DD values are local calendar dates — avoid UTC shifting.
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
    if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    const parsed = new Date(raw)
    return Number.isNaN(parsed.getTime()) ? null : startOfDay(parsed)
  }
  if (entry.status === "SCHEDULED" && entry.scheduledAt) return startOfDay(new Date(entry.scheduledAt))
  if (entry.publishedAt) return startOfDay(new Date(entry.publishedAt))
  return null
}

export function ContentCalendarView({
  entries,
  contentTypeSlug,
  navBasePath,
  relationLabels = {},
  fields = [],
}: {
  entries: CalendarEntry[]
  tenantSlug: string
  contentTypeSlug: string
  navBasePath: string
  relationLabels?: Record<string, RelationLabelItem>
  /** Content type schema fields — date/datetime fields become alternative calendar sources. */
  fields?: any[]
}) {
  const router = useRouter()
  const [cursor, setCursor] = useState(() => startOfDay(new Date()))
  const dateFields = useMemo(
    () =>
      (fields || []).filter((f: any) => {
        const t = String(f?.type || "").toLowerCase()
        return f?.slug && (t === "date" || t === "datetime")
      }),
    [fields],
  )
  const [dateSource, setDateSource] = useState<string>(SYSTEM_DATE_SOURCE)
  const activeDateSource = dateSource === SYSTEM_DATE_SOURCE || dateFields.some((f: any) => f.slug === dateSource)
    ? dateSource
    : SYSTEM_DATE_SOURCE
  const isSystemSource = activeDateSource === SYSTEM_DATE_SOURCE
  const activeDateFieldName = dateFields.find((f: any) => f.slug === activeDateSource)?.name

  const { entriesByDay, undatedCount } = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>()
    let undated = 0
    for (const entry of entries) {
      const date = getCalendarDate(entry, activeDateSource)
      if (!date || Number.isNaN(date.getTime())) {
        undated++
        continue
      }
      const key = toLocalDateKey(date)
      const list = map.get(key) || []
      list.push(entry)
      map.set(key, list)
    }
    return { entriesByDay: map, undatedCount: undated }
  }, [entries, activeDateSource])

  const monthGrid = useMemo(() => {
    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    const firstOfMonth = new Date(year, month, 1)
    const gridStart = new Date(firstOfMonth)
    gridStart.setDate(firstOfMonth.getDate() - firstOfMonth.getDay())

    const days: Date[] = []
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart)
      d.setDate(gridStart.getDate() + i)
      days.push(d)
    }
    return days
  }, [cursor])

  const today = startOfDay(new Date())

  const renderEntryChip = (entry: CalendarEntry) => {
    const isScheduled = entry.status === "SCHEDULED"
    const isPublished = entry.status === "PUBLISHED"
    return (
      <Tooltip key={entry.id}>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => router.push(`${navBasePath}/content/${contentTypeSlug}/edit/${entry.id}`)}
            className={cn(
              "flex items-center gap-1 w-full rounded-md px-1.5 py-1 text-[10px] font-semibold truncate text-left cursor-pointer",
              isScheduled
                ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 hover:bg-purple-500/20"
                : isPublished
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
                  : "bg-muted text-muted-foreground hover:bg-muted/80",
            )}
          >
            {isScheduled ? (
              <Clock className="h-2.5 w-2.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
            )}
            <span className="truncate">{extractEntryLabel(entry.data, entry.id, { relationLabels })}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>{extractEntryLabel(entry.data, entry.id, { relationLabels })}</TooltipContent>
      </Tooltip>
    )
  }

  return (
    <Card className="rounded-2xl border-border/80 shadow-xs overflow-hidden bg-card animate-in fade-in duration-200">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/60">
        <h3 className="text-sm font-bold text-foreground">
          {MONTH_LABELS[cursor.getMonth()]} {cursor.getFullYear()}
        </h3>
        <div className="flex items-center gap-1">
          {dateFields.length > 0 && (
            <Select value={activeDateSource} onValueChange={setDateSource}>
              <SelectTrigger aria-label="Sumber tanggal kalender" className="h-7 w-[190px] rounded-lg text-xs mr-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SYSTEM_DATE_SOURCE} className="text-xs">Jadwal &amp; Terbit (Sistem)</SelectItem>
                {dateFields.map((f: any) => (
                  <SelectItem key={f.slug} value={f.slug} className="text-xs">{f.name || f.slug}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Bulan sebelumnya"
            className="h-7 w-7 rounded-lg"
            onClick={() => setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-lg text-xs font-bold"
            onClick={() => setCursor(startOfDay(new Date()))}
          >
            Hari Ini
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Bulan berikutnya"
            className="h-7 w-7 rounded-lg"
            onClick={() => setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <div className="grid grid-cols-7 border-b border-border/60 bg-muted/20">
            {WEEKDAY_LABELS.map((label) => (
              <div key={label} className="py-2 text-center text-[10px] uppercase font-bold text-muted-foreground">
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {monthGrid.map((day, idx) => {
              const key = toLocalDateKey(day)
              const dayEntries = entriesByDay.get(key) || []
              const isCurrentMonth = day.getMonth() === cursor.getMonth()
              const isToday = day.getTime() === today.getTime()

              return (
                <div
                  key={idx}
                  className={cn(
                    "min-h-[104px] border-b border-r border-border/60 p-1.5 [&:nth-child(7n)]:border-r-0",
                    !isCurrentMonth && "bg-muted/10",
                  )}
                >
                  <div
                    className={cn(
                      "text-[11px] font-bold mb-1 h-5 w-5 flex items-center justify-center rounded-full",
                      isToday
                        ? "bg-primary text-primary-foreground"
                        : isCurrentMonth
                          ? "text-foreground"
                          : "text-muted-foreground/50",
                    )}
                  >
                    {day.getDate()}
                  </div>
                  <div className="space-y-1">
                    {dayEntries.slice(0, 3).map(renderEntryChip)}
                    {dayEntries.length > 3 && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="text-[10px] font-semibold text-primary hover:underline px-1.5 cursor-pointer"
                          >
                            +{dayEntries.length - 3} lainnya
                          </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64 p-2.5 rounded-xl space-y-1.5" align="start">
                          <p className="text-[11px] font-bold text-foreground px-1">
                            {day.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })} ({dayEntries.length})
                          </p>
                          <div className="space-y-1 max-h-56 overflow-y-auto">
                            {dayEntries.map(renderEntryChip)}
                          </div>
                        </PopoverContent>
                      </Popover>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-border/60 bg-muted/10">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <span className="h-2.5 w-2.5 rounded-full bg-purple-500/60" /> Terjadwal
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/60" /> Dipublikasikan
          </div>
        </div>
        {undatedCount > 0 && (
          <p className="text-[11px] text-muted-foreground">
            {isSystemSource
              ? `${undatedCount} entri (Draft/Review tanpa jadwal) tidak ditampilkan di kalender.`
              : `${undatedCount} entri tanpa nilai "${activeDateFieldName || activeDateSource}" tidak ditampilkan di kalender.`}
          </p>
        )}
      </div>
    </Card>
  )
}
