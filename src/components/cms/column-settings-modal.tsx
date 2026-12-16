"use client"

import React, { useState, useMemo } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Columns,
  Search,
  CheckSquare,
  Square,
  RotateCcw,
  Layers,
  Link2,
  Check,
  Settings2,
  ArrowUp,
  ArrowDown,
  X,
} from "lucide-react"
import { resolveRelationTargetSlug } from "@/lib/relation-labels"
import {
  SYSTEM_COLUMNS,
  getFieldTypeLabel,
  isFieldTableEligible,
} from "@/lib/cms/table-columns"

export interface ColumnDefinition {
  key: string
  label: string
  group: "primary" | "relation" | "system"
  groupLabel?: string
  type?: string
  typeLabel?: string
  relationSlug?: string
  subField?: string
}

interface ColumnSettingsModalProps {
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  contentType: any
  relatedSchemas?: Record<string, { name: string; slug: string; fields: any[] }>
  visibleColumns: string[]
  onChangeVisibleColumns: (columns: string[]) => void
  onResetDefault: () => void
}

export function ColumnSettingsModal({
  isOpen,
  onOpenChange,
  contentType,
  relatedSchemas = {},
  visibleColumns,
  onChangeVisibleColumns,
  onResetDefault,
}: ColumnSettingsModalProps) {
  const [searchTerm, setSearchTerm] = useState("")
  const [selectedKeys, setSelectedKeys] = useState<string[]>(visibleColumns)

  // Build full list of available columns (Primary Fields + Extra Relation Details + Optional System Columns)
  const allColumns = useMemo<ColumnDefinition[]>(() => {
    const list: ColumnDefinition[] = []
    const primaryFields = (contentType?.fields || []).filter(isFieldTableEligible)
    const mainGroupLabel = `Kolom Utama (${contentType?.name || "Koleksi"})`

    // 1. All eligible fields from the main model
    for (const f of primaryFields) {
      const isMemberRel = f.options?.targetModel === "member"
      list.push({
        key: f.slug,
        label: f.name,
        group: "primary",
        groupLabel: mainGroupLabel,
        type: f.type,
        typeLabel: getFieldTypeLabel(f.type),
        relationSlug: isMemberRel ? "__member__" : resolveRelationTargetSlug(f),
      })
    }

    // 2. Extra Sub-fields from Related Models (including Member targets)
    for (const f of primaryFields) {
      const fieldType = (f.type || "").toLowerCase()
      if (fieldType === "relation" || f.relationSlug) {
        const isMemberRel = f.options?.targetModel === "member"
        const targetKey = isMemberRel ? "__member__" : resolveRelationTargetSlug(f)
        const targetSchema = targetKey ? relatedSchemas[targetKey] : null
        if (targetSchema && targetSchema.fields?.length > 0) {
          const relGroupLabel = `Detail Relasi: ${f.name} (${targetSchema.name})`
          for (const rf of targetSchema.fields.filter(isFieldTableEligible)) {
            list.push({
              key: `${f.slug}.${rf.slug}`,
              label: `${f.name} ➔ ${rf.name}`,
              group: "relation",
              groupLabel: relGroupLabel,
              type: rf.type,
              typeLabel: getFieldTypeLabel(rf.type),
              relationSlug: targetKey,
              subField: rf.slug,
            })
          }
        }
      }
    }

    // 3. Optional System Columns (ID, Bahasa/Locale, Tanggal Sistem — off by default)
    for (const sys of SYSTEM_COLUMNS) {
      list.push({
        key: sys.key,
        label: sys.label,
        group: "system",
        groupLabel: "Kolom Sistem (Opsional)",
        type: "system",
        typeLabel: sys.typeLabel,
      })
    }

    return list
  }, [contentType, relatedSchemas])

  const columnByKey = useMemo(
    () => new Map(allColumns.map((col) => [col.key, col])),
    [allColumns],
  )

  // Sync & prune selected keys when modal opens or visibleColumns prop changes
  React.useEffect(() => {
    if (isOpen) {
      const valid = visibleColumns.filter((key) => columnByKey.has(key))
      setSelectedKeys(valid)
      setSearchTerm("")
    }
  }, [isOpen, visibleColumns, columnByKey])

  // Filtered by search
  const filteredColumns = useMemo(() => {
    if (!searchTerm.trim()) return allColumns
    const q = searchTerm.toLowerCase()
    return allColumns.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.key.toLowerCase().includes(q) ||
        (c.typeLabel && c.typeLabel.toLowerCase().includes(q)) ||
        (c.groupLabel && c.groupLabel.toLowerCase().includes(q))
    )
  }, [allColumns, searchTerm])

  // Group columns for structured display
  const groupedColumns = useMemo(() => {
    const groups: Record<string, ColumnDefinition[]> = {}
    for (const col of filteredColumns) {
      const gLabel = col.groupLabel || "Kolom Utama"
      if (!groups[gLabel]) groups[gLabel] = []
      groups[gLabel].push(col)
    }
    return groups
  }, [filteredColumns])

  const handleToggle = (key: string) => {
    if (selectedKeys.includes(key)) {
      if (selectedKeys.length <= 1) return // Keep at least 1 column
      setSelectedKeys(selectedKeys.filter((k) => k !== key))
    } else {
      setSelectedKeys([...selectedKeys, key])
    }
  }

  const handleMoveSelected = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= selectedKeys.length) return
    setSelectedKeys((prev) => {
      const next = [...prev]
      const [moved] = next.splice(index, 1)
      next.splice(target, 0, moved)
      return next
    })
  }

  const handleSelectAll = () => {
    // Select all primary + relation columns (leave optional technical system columns unchecked unless chosen)
    const keys = allColumns.filter((c) => c.group !== "system").map((c) => c.key)
    setSelectedKeys(keys.length > 0 ? keys : allColumns.slice(0, 1).map((c) => c.key))
  }

  const handleDeselectAll = () => {
    if (allColumns.length > 0) {
      setSelectedKeys([allColumns[0].key])
    }
  }

  const handleApply = () => {
    const valid = selectedKeys.filter((k) => columnByKey.has(k))
    onChangeVisibleColumns(valid.length > 0 ? valid : allColumns.slice(0, 1).map((c) => c.key))
    onOpenChange(false)
  }

  const handleReset = () => {
    onResetDefault()
    onOpenChange(false)
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] flex flex-col p-0 rounded-2xl border-border bg-card shadow-2xl overflow-hidden">
        <DialogHeader className="p-5 pb-3 pr-12 border-b border-border/80 bg-muted/20 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                <Columns className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-base font-black tracking-tight text-foreground">
                  Pengaturan Kolom Tabel
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Pilih, urutkan, dan sesuaikan data yang ditampilkan di tabel entri.
                </DialogDescription>
              </div>
            </div>
            <Badge variant="outline" className="text-xs font-mono font-bold py-1 px-2.5 rounded-lg bg-background shrink-0">
              {selectedKeys.length} / {allColumns.length} Aktif
            </Badge>
          </div>

          {/* Search inside modal */}
          <div className="relative mt-3">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Cari kolom, relasi, atau tipe data..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 h-9 text-xs rounded-xl bg-background border-border/80"
            />
          </div>
        </DialogHeader>

        {/* Quick batch selectors */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 bg-muted/40 border-b border-border/60 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs font-bold px-2 rounded-lg text-primary hover:bg-primary/10 cursor-pointer"
              onClick={handleSelectAll}
            >
              <CheckSquare className="h-3.5 w-3.5 mr-1" /> Pilih Semua Field
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs font-bold px-2 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
              onClick={handleDeselectAll}
            >
              <Square className="h-3.5 w-3.5 mr-1" /> Minimal (1 Kolom)
            </Button>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs font-bold px-2 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
            onClick={handleReset}
          >
            <RotateCcw className="h-3 w-3 mr-1" /> Reset Bawaan
          </Button>
        </div>

        {/* Active Column Order Strip */}
        {selectedKeys.length > 0 && (
          <div className="px-5 py-2.5 border-b border-border/60 bg-background/60 shrink-0 space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Urutan Kolom Aktif ({selectedKeys.length})
            </p>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {selectedKeys.map((key, idx) => {
                const col = columnByKey.get(key)
                if (!col) return null
                return (
                  <div
                    key={key}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 pl-2 pr-1 py-0.5 text-[11px] font-semibold text-foreground"
                  >
                    <span className="truncate max-w-[140px]">{col.label}</span>
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={`Geser kolom ${col.label} ke kiri`}
                      onClick={() => handleMoveSelected(idx, -1)}
                      className="h-4 w-4 rounded hover:bg-muted disabled:opacity-30 flex items-center justify-center cursor-pointer"
                    >
                      <ArrowUp className="h-2.5 w-2.5 -rotate-90" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedKeys.length - 1}
                      aria-label={`Geser kolom ${col.label} ke kanan`}
                      onClick={() => handleMoveSelected(idx, 1)}
                      className="h-4 w-4 rounded hover:bg-muted disabled:opacity-30 flex items-center justify-center cursor-pointer"
                    >
                      <ArrowDown className="h-2.5 w-2.5 -rotate-90" />
                    </button>
                    {selectedKeys.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Sembunyikan kolom ${col.label}`}
                        onClick={() => handleToggle(key)}
                        className="h-4 w-4 rounded hover:bg-destructive/15 hover:text-destructive flex items-center justify-center cursor-pointer"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Column Checkboxes List */}
        <ScrollArea className="flex-1 min-h-0 max-h-[340px] p-5">
          {Object.keys(groupedColumns).length === 0 ? (
            <div className="text-center py-10 text-xs text-muted-foreground">
              Tidak ada kolom yang cocok dengan &quot;{searchTerm}&quot;
            </div>
          ) : (
            <div className="space-y-5">
              {Object.entries(groupedColumns).map(([groupTitle, cols]) => (
                <div key={groupTitle} className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    {groupTitle.startsWith("Detail Relasi:") ? (
                      <Link2 className="h-3.5 w-3.5 text-primary" />
                    ) : groupTitle.startsWith("Kolom Sistem") ? (
                      <Settings2 className="h-3.5 w-3.5 text-muted-foreground" />
                    ) : (
                      <Layers className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                    <span>{groupTitle}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {cols.map((col) => {
                      const isChecked = selectedKeys.includes(col.key)
                      return (
                        <div
                          key={col.key}
                          role="button"
                          tabIndex={0}
                          onClick={() => handleToggle(col.key)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault()
                              handleToggle(col.key)
                            }
                          }}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            isChecked
                              ? "bg-primary/5 border-primary/40 text-foreground font-semibold shadow-2xs"
                              : "bg-background/60 border-border/70 text-muted-foreground hover:border-border hover:bg-muted/30"
                          }`}
                        >
                          <Checkbox
                            checked={isChecked}
                            tabIndex={-1}
                            onClick={(e) => e.stopPropagation()}
                            onCheckedChange={() => handleToggle(col.key)}
                            className="rounded-md"
                          />
                          <div className="flex flex-col min-w-0 flex-1">
                            <span className="text-xs truncate">{col.label}</span>
                            <span className="text-[10px] text-muted-foreground truncate">
                              {col.typeLabel || "Teks"}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </ScrollArea>

        {/* Footer */}
        <DialogFooter className="p-4 border-t border-border/80 bg-muted/20 flex items-center justify-between sm:justify-between shrink-0">
          <p className="text-[11px] text-muted-foreground">
            Preferensi kolom disimpan otomatis di peramban Anda.
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-xl text-xs font-bold"
              onClick={() => onOpenChange(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs gap-1.5"
              onClick={handleApply}
            >
              <Check className="h-3.5 w-3.5" /> Terapkan Kolom
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
