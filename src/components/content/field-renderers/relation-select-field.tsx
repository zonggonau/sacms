"use client"

import * as React from "react"
import { useState, useEffect, useCallback, useRef } from "react"
import { 
  Check, 
  ChevronsUpDown, 
  X, 
  Loader2, 
  AlertCircle,
  Search
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"

import { getEntriesAction, resolveRelationEntriesAction } from "@/actions/content"
import { getMembersAction } from "@/actions/members"
import { extractEntryLabel, extractEntrySubtitle, humanizeSlug } from "@/lib/relation-labels"

interface Entry {
  id: string
  data: any
  deleted?: boolean
}

export type RelationCardinality = "oneToOne" | "oneToMany" | "manyToOne" | "manyToMany"

export const RELATION_CARDINALITY_LABEL: Record<RelationCardinality, string> = {
  oneToOne: "Satu ke Satu",
  manyToOne: "Banyak ke Satu",
  oneToMany: "Satu ke Banyak",
  manyToMany: "Banyak ke Banyak",
}

interface RelationSelectFieldProps {
  id?: string
  value: string | string[] | null
  onChange: (value: string | string[]) => void
  tenantSlug: string
  targetSlug: string
  targetName?: string
  label?: string
  required?: boolean
  disabled?: boolean
  multiple?: boolean
  placeholder?: string
  error?: string
  /** Optional explicit field slug on the target model to use as the display label */
  displayField?: string | null
  /** Optional explicit field slug on the target model to use as subtitle */
  subtitleField?: string | null
  /** The configured relation cardinality, if known — drives the badge shown
   *  next to the field label so users can see what kind of link this is,
   *  independent of the single/multiple select behavior it renders as. */
  relationType?: RelationCardinality | string | null
  /** "member" targets the tenant's end-user Member table instead of a
   *  Content Type/Single Type — there's no targetSlug to pick for it. */
  targetModel?: string | null
  /** Hide internal label/cardinality header when an outer FieldFrame renders them in a single unified row */
  hideHeader?: boolean
}

export function RelationSelectField({
  id,
  value,
  onChange,
  tenantSlug,
  targetSlug,
  targetName,
  label,
  required,
  disabled = false,
  multiple = false,
  placeholder,
  error: externalError,
  displayField,
  subtitleField,
  relationType,
  targetModel,
  hideHeader = false,
}: RelationSelectFieldProps) {
  const isMemberTarget = targetModel === "member"
  const isSingleTypeTarget = targetModel === "single-type"
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<Entry[]>([])
  const [entryCache, setEntryCache] = useState<Record<string, Entry>>({})
  const [resolvedTargetName, setResolvedTargetName] = useState<string>(targetName || "")
  const [loading, setLoading] = useState(false)
  const [hydrating, setHydrating] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const requestSeqRef = useRef(0)
  const hydratedIdsRef = useRef<Set<string>>(new Set())

  // Normalize value to array for easier internal handling if multiple
  const selectedIds = React.useMemo(
    () => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0) : typeof value === "string" && value.trim().length > 0 ? [value] : []),
    [value],
  )
  const targetLabel = isMemberTarget
    ? "Member"
    : resolvedTargetName || targetName || humanizeSlug(targetSlug)

  const mergeIntoCache = useCallback((list: Entry[]) => {
    if (list.length === 0) return
    setEntryCache((prev) => {
      const next = { ...prev }
      for (const item of list) {
        next[item.id] = item
      }
      return next
    })
  }, [])

  const fetchEntries = useCallback(async (search: string = "") => {
    if (!tenantSlug) return
    if (!isMemberTarget && !targetSlug) return
    const seq = ++requestSeqRef.current
    setLoading(true)
    setFetchError(null)
    try {
      if (isMemberTarget) {
        const result = await getMembersAction(tenantSlug, { page: 1, pageSize: 100, search })
        if (seq !== requestSeqRef.current) return
        if (result.error) throw new Error(result.error)
        const mapped = (result.members || []).map((m: any) => ({ id: m.id, data: m }))
        setEntries(mapped)
        mergeIntoCache(mapped)
        return
      }

      if (isSingleTypeTarget) {
        const stResult = await resolveRelationEntriesAction(tenantSlug, targetSlug, [], "single-type")
        if (seq !== requestSeqRef.current) return
        if (stResult.error || !stResult.entries) throw new Error(stResult.error || "Halaman statis tidak ditemukan")
        if (stResult.targetName) setResolvedTargetName(stResult.targetName)
        const mapped: Entry[] = stResult.entries.map((e: any) => ({ id: e.id, data: e.data || {} }))
        setEntries(mapped)
        mergeIntoCache(mapped)
        return
      }

      const result = await getEntriesAction(tenantSlug, targetSlug, {
        page: 1,
        pageSize: 100,
        search,
      })
      if (seq !== requestSeqRef.current) return

      if (result.error) {
        const stResult = await resolveRelationEntriesAction(tenantSlug, targetSlug, [], "single-type")
        if (seq !== requestSeqRef.current) return
        if (stResult.error || !stResult.entries) throw new Error(result.error)
        if (stResult.targetName) setResolvedTargetName(stResult.targetName)
        const mapped: Entry[] = stResult.entries.map((e: any) => ({ id: e.id, data: e.data || {} }))
        setEntries(mapped)
        mergeIntoCache(mapped)
        return
      }

      if (result.targetName) setResolvedTargetName(result.targetName)
      const parsedEntries: Entry[] = (result.entries || []).map((e: any) => {
        let parsed = e.data
        if (typeof parsed === "string") {
          try { parsed = JSON.parse(parsed) } catch { parsed = {} }
        }
        return { id: e.id, data: parsed }
      })

      setEntries(parsedEntries)
      mergeIntoCache(parsedEntries)
    } catch (err: any) {
      if (seq !== requestSeqRef.current) return
      console.warn("Relation fetch warning:", err?.message)
      setFetchError(err?.message || "Gagal memuat data relasi")
    } finally {
      if (seq === requestSeqRef.current) setLoading(false)
    }
  }, [tenantSlug, targetSlug, isMemberTarget, isSingleTypeTarget, mergeIntoCache])

  useEffect(() => {
    hydratedIdsRef.current.clear()
    fetchEntries()
  }, [fetchEntries])

  // Hydrate any selected IDs that are not yet in `entryCache` (e.g., collections > 100 entries or soft-deleted targets)
  useEffect(() => {
    if (!tenantSlug || (!isMemberTarget && !targetSlug)) return
    const missing = selectedIds.filter((selId) => !entryCache[selId] && !hydratedIdsRef.current.has(selId))
    if (missing.length === 0) return

    let active = true
    missing.forEach((m) => hydratedIdsRef.current.add(m))
    setHydrating(true)
    resolveRelationEntriesAction(tenantSlug, targetSlug, missing, targetModel)
      .then((res) => {
        if (!active || !res || res.error || !Array.isArray(res.entries)) return
        if (res.targetName) setResolvedTargetName(res.targetName)
        mergeIntoCache(res.entries as Entry[])
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHydrating(false)
      })

    return () => {
      active = false
    }
  }, [selectedIds, entryCache, tenantSlug, targetSlug, targetModel, isMemberTarget, mergeIntoCache])

  // Debounced server-side search when popover is open so collections > 100 entries are searchable
  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => {
      fetchEntries(searchTerm.trim())
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm, open, fetchEntries])

  const getEntryLabel = (entry: Entry | undefined): string => {
    if (!entry) return "Tanpa Judul"
    const base = extractEntryLabel(entry.data, entry.id, { displayField })
    return entry.deleted ? `${base} (Terhapus)` : base
  }

  const getEntrySubtitle = (entry: Entry | undefined): string => {
    if (!entry) return ""
    const mainLabel = extractEntryLabel(entry.data, entry.id, { displayField })
    return extractEntrySubtitle(entry.data, mainLabel, { displayField, subtitleField })
  }

  const handleSelect = (selectedId: string) => {
    if (multiple) {
      const newSelection = selectedIds.includes(selectedId)
        ? selectedIds.filter((i) => i !== selectedId)
        : [...selectedIds, selectedId]
      onChange(newSelection)
    } else {
      onChange(selectedId)
      setOpen(false)
    }
  }

  const removeSelected = (selectedId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (multiple) {
      onChange(selectedIds.filter((i) => i !== selectedId))
    } else {
      onChange("")
    }
  }

  if (!isMemberTarget && !targetSlug) {
    return (
      <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-xl flex items-center gap-2 text-destructive text-xs font-semibold">
        <AlertCircle className="h-4 w-4 shrink-0" /> Target relasi belum dikonfigurasi.
      </div>
    )
  }

  const isBusy = loading || hydrating
  const displayError = externalError || fetchError

  return (
    <div className="space-y-2.5">
      {!hideHeader && (label || isBusy || relationType) && (
        <div className={cn("flex items-center gap-2", label ? "justify-between" : "justify-end")}>
          <div className="flex items-center gap-1.5">
            {label && (
              <Label htmlFor={id} className="text-xs font-bold text-foreground">
                {label} {required && <span className="text-destructive">*</span>}
              </Label>
            )}
            {relationType && relationType in RELATION_CARDINALITY_LABEL && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge
                    variant="outline"
                    className="text-[9px] font-mono font-bold px-1.5 py-0 h-4 border-border/60 text-muted-foreground"
                  >
                    {RELATION_CARDINALITY_LABEL[relationType as RelationCardinality]}
                  </Badge>
                </TooltipTrigger>
                <TooltipContent>{`Relasi ${RELATION_CARDINALITY_LABEL[relationType as RelationCardinality]} ke ${targetLabel}`}</TooltipContent>
              </Tooltip>
            )}
          </div>
          {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
        </div>
      )}

      <div className="space-y-2">
        {/* Selected Items Tags (Multi-select) */}
        {multiple && selectedIds.length > 0 && (
          <div className="flex flex-wrap gap-2 p-2.5 bg-muted/20 rounded-xl border border-dashed border-border/80">
            {selectedIds.map((selId) => {
              const entry = entries.find((e) => e.id === selId) ?? entryCache[selId]
              const entryName = entry
                ? getEntryLabel(entry)
                : isBusy
                  ? "Memuat..."
                  : "Data tidak ditemukan"
              const entrySub = entry ? getEntrySubtitle(entry) : ""

              return (
                <Badge
                  key={selId}
                  variant="secondary"
                  className={cn(
                    "rounded-lg py-1 pl-3 pr-1.5 flex items-center gap-1.5 bg-card border shadow-xs",
                    entry?.deleted || (!entry && !isBusy) ? "border-amber-500/40 text-amber-700 dark:text-amber-300" : "border-border/80",
                  )}
                >
                  <span className="text-xs font-bold text-foreground">
                    {entryName}
                    {entrySub && <span className="text-[10px] text-muted-foreground font-normal ml-1">({entrySub})</span>}
                  </span>
                  {!disabled && (
                    <button
                      type="button"
                      aria-label={`Hapus relasi ${entryName}`}
                      onClick={(e) => removeSelected(selId, e)}
                      className="h-4 w-4 rounded-md hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer flex items-center justify-center"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </Badge>
              )
            })}
          </div>
        )}

        <div className="flex items-center gap-1.5">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={open}
              aria-invalid={Boolean(externalError)}
              disabled={disabled}
              className={cn(
                "flex-1 justify-between bg-background border-border/80 h-10 rounded-xl font-medium px-3.5 hover:bg-muted/40 transition-all text-xs cursor-pointer",
                !multiple && selectedIds.length > 0 && "text-foreground font-bold",
                selectedIds.length === 0 && "text-muted-foreground font-normal",
                externalError && "border-destructive focus-visible:ring-destructive",
              )}
            >
              <div className="flex items-center gap-2 overflow-hidden">
                {!multiple && selectedIds.length > 0 ? (
                  (() => {
                    const selectedEntry = entries.find((e) => e.id === selectedIds[0]) ?? entryCache[selectedIds[0]]
                    const displayLabel = selectedEntry
                      ? getEntryLabel(selectedEntry)
                      : isBusy
                        ? "Memuat..."
                        : "Data tidak ditemukan"
                    const sub = selectedEntry ? getEntrySubtitle(selectedEntry) : ""
                    return (
                      <span className="truncate flex items-center gap-1.5">
                        <span className={cn("font-bold", !selectedEntry && !isBusy ? "text-amber-600 dark:text-amber-400" : "text-foreground")}>
                          {displayLabel}
                        </span>
                        {sub && <span className="text-[11px] text-muted-foreground font-normal">• {sub}</span>}
                      </span>
                    )
                  })()
                ) : (
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Search className="h-3.5 w-3.5 opacity-50" />
                    {placeholder || `Pilih ${targetLabel}...`}
                  </span>
                )}
              </div>
              {isBusy ? (
                <Loader2 className="ml-2 h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
              ) : (
                <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[min(420px,calc(100vw-2rem))] p-0 border border-border bg-popover shadow-xl rounded-2xl overflow-hidden" align="start">
            <Command shouldFilter={false} className="rounded-2xl border-none">
              <CommandInput
                value={searchTerm}
                placeholder={`Cari ${targetLabel}...`}
                onValueChange={(val) => {
                  setSearchTerm(val)
                }}
                className="h-10 border-none text-xs"
              />
              <CommandList className="max-h-[280px]">
                <CommandEmpty className="p-6 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <Search className="h-8 w-8 text-muted-foreground/30" />
                    <p className="text-xs font-bold text-muted-foreground">
                      {searchTerm ? `Tidak ada data untuk "${searchTerm}"` : `Belum ada data ${targetLabel}`}
                    </p>
                  </div>
                </CommandEmpty>
                <CommandGroup className="p-1.5">
                  {entries.map((entry) => {
                    const entryLabel = getEntryLabel(entry)
                    const entrySub = getEntrySubtitle(entry)
                    const isSelected = selectedIds.includes(entry.id)

                    return (
                      <CommandItem
                        key={entry.id}
                        value={`${entryLabel} ${entrySub} ${entry.id}`}
                        onSelect={() => handleSelect(entry.id)}
                        className="rounded-lg p-2.5 font-medium cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2.5 w-full">
                          <div className={cn(
                            "h-4 w-4 rounded-md border flex items-center justify-center transition-all shrink-0",
                            isSelected
                              ? "bg-primary border-primary"
                              : "border-muted-foreground/30 bg-transparent"
                          )}>
                            <Check className={cn(
                              "h-3 w-3 text-primary-foreground transition-opacity",
                              isSelected ? "opacity-100" : "opacity-0"
                            )} />
                          </div>
                          <div className="flex flex-col min-w-0 flex-1">
                            <span className="text-xs font-bold truncate text-foreground">{entryLabel}</span>
                            {entrySub && (
                              <span className="text-[10px] text-muted-foreground truncate font-normal mt-0.5">{entrySub}</span>
                            )}
                          </div>
                        </div>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </CommandList>
              <div className="p-2.5 border-t border-border bg-muted/20 flex justify-between items-center">
                 <p className="text-[10px] font-semibold text-muted-foreground truncate">
                   Sumber: <span className="font-bold text-foreground">{targetLabel}</span>
                 </p>
                 <Button
                   type="button"
                   variant="ghost"
                   size="sm"
                   className="h-6 text-[10px] font-bold px-2 rounded-lg cursor-pointer hover:bg-muted"
                   onClick={() => fetchEntries(searchTerm)}
                 >
                   Muat Ulang
                 </Button>
              </div>
            </Command>
          </PopoverContent>
        </Popover>
        {!multiple && selectedIds.length > 0 && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Hapus relasi terpilih"
            onClick={(e) => removeSelected(selectedIds[0], e)}
            className="h-10 w-10 shrink-0 rounded-xl text-muted-foreground hover:text-destructive"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
        </div>
      </div>

      {displayError && !externalError && (
        <p className="text-xs text-destructive font-medium bg-destructive/10 p-2 rounded-xl flex items-center gap-2">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {displayError}
        </p>
      )}
    </div>
  )
}
