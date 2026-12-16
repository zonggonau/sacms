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

import { getEntriesAction } from "@/actions/content"
import { getSingleTypeBySlugAction } from "@/actions/single-types"
import { getMembersAction } from "@/actions/members"

interface Entry {
  id: string
  data: any
}

export type RelationCardinality = "oneToOne" | "oneToMany" | "manyToOne" | "manyToMany"

const RELATION_CARDINALITY_LABEL: Record<RelationCardinality, string> = {
  oneToOne: "Satu ke Satu",
  manyToOne: "Banyak ke Satu",
  oneToMany: "Satu ke Banyak",
  manyToMany: "Banyak ke Banyak",
}

interface RelationSelectFieldProps {
  value: string | string[] | null
  onChange: (value: string | string[]) => void
  tenantSlug: string
  targetSlug: string
  label?: string
  required?: boolean
  disabled?: boolean
  multiple?: boolean
  placeholder?: string
  /** The configured relation cardinality, if known — drives the badge shown
   *  next to the field label so users can see what kind of link this is,
   *  independent of the single/multiple select behavior it renders as. */
  relationType?: RelationCardinality | string | null
  /** "member" targets the tenant's end-user Member table instead of a
   *  Content Type/Single Type — there's no targetSlug to pick for it. */
  targetModel?: string | null
}

export function RelationSelectField({
  value,
  onChange,
  tenantSlug,
  targetSlug,
  label,
  required,
  disabled = false,
  multiple = false,
  placeholder,
  relationType,
  targetModel,
}: RelationSelectFieldProps) {
  const isMemberTarget = targetModel === "member"
  const isSingleTypeTarget = targetModel === "single-type"
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<Entry[]>([])
  const [entryCache, setEntryCache] = useState<Record<string, Entry>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const requestSeqRef = useRef(0)

  // Normalize value to array for easier internal handling if multiple
  const selectedIds = Array.isArray(value) ? value : value ? [value] : []
  const targetLabel = isMemberTarget ? "Member" : targetSlug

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
    setError(null)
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
        const stResult = await getSingleTypeBySlugAction(tenantSlug, targetSlug)
        if (seq !== requestSeqRef.current) return
        if (stResult.error || !stResult.singleType) throw new Error(stResult.error || "Single type tidak ditemukan")
        const mapped = [{ id: stResult.singleType.id, data: stResult.singleType.data || {} }]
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
        const stResult = await getSingleTypeBySlugAction(tenantSlug, targetSlug)
        if (seq !== requestSeqRef.current) return
        if (stResult.error || !stResult.singleType) throw new Error(result.error)
        const mapped = [{ id: stResult.singleType.id, data: stResult.singleType.data || {} }]
        setEntries(mapped)
        mergeIntoCache(mapped)
        return
      }

      const parsedEntries = (result.entries || []).map((e: any) => {
        let parsed = e.data
        if (typeof parsed === "string") {
          try { parsed = JSON.parse(parsed) } catch { parsed = {} }
        }
        return { ...e, data: parsed }
      })

      setEntries(parsedEntries)
      mergeIntoCache(parsedEntries)
    } catch (err: any) {
      if (seq !== requestSeqRef.current) return
      console.warn("Relation fetch warning:", err?.message)
      setError(err?.message || "Gagal memuat data relasi")
    } finally {
      if (seq === requestSeqRef.current) setLoading(false)
    }
  }, [tenantSlug, targetSlug, isMemberTarget, isSingleTypeTarget, mergeIntoCache])

  useEffect(() => {
    fetchEntries()
  }, [fetchEntries])

  // Debounced server-side search when popover is open so collections > 100 entries are searchable
  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => {
      fetchEntries(searchTerm.trim())
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm, open, fetchEntries])

  /**
   * Intelligently resolves the best human-readable label from an entry's data
   */
  const getEntryLabel = (entry: Entry | undefined): string => {
    if (!entry) return "Unknown"
    let d = entry.data || {}
    if (typeof d === "string") {
      try {
        d = JSON.parse(d)
      } catch {
        return d
      }
    }

    // 1. Direct prioritized field keys (including Indonesian governance & enterprise terms)
    const priorityKeys = [
      "nama_pejabat", "namaPejabat", "pejabat",
      "nama_pegawai", "namaPegawai", "pegawai",
      "nama_lengkap", "namaLengkap", "fullName",
      "name", "nama", "title", "judul", "subject", "label",
      "nama_kategori", "namaKategori", "kategori",
      "nama_instansi", "namaInstansi", "instansi",
      "nama_dinas", "namaDinas", "dinas",
      "nama_perusahaan", "namaPerusahaan", "perusahaan",
      "nama_barang", "namaBarang", "nama_produk", "namaProduk",
      "perihal", "nomor_surat", "nomorSurat", "no_surat",
      "username", "email", "slug"
    ]

    for (const key of priorityKeys) {
      const val = d[key]
      if (typeof val === "string" && val.trim().length > 0) {
        return val.trim()
      }
    }

    // 2. Scan all keys for any key containing "nama", "name", "title", "judul", "pejabat", "label", "subject"
    const keys = Object.keys(d)
    for (const k of keys) {
      const lowerKey = k.toLowerCase()
      if (
        lowerKey.includes("nama") ||
        lowerKey.includes("name") ||
        lowerKey.includes("title") ||
        lowerKey.includes("judul") ||
        lowerKey.includes("pejabat") ||
        lowerKey.includes("label") ||
        lowerKey.includes("subject")
      ) {
        const val = d[k]
        if (typeof val === "string" && val.trim().length > 0) {
          return val.trim()
        }
      }
    }

    // 3. Fallback to any string property in entry.data (excluding internal/IDs/dates/URLs)
    for (const k of keys) {
      const lower = k.toLowerCase()
      if (["id", "tenantid", "createdat", "updatedat", "status", "documentid"].includes(lower)) continue
      const val = d[k]
      if (typeof val === "string" && val.trim().length > 0 && val.length < 120 && !val.startsWith("http") && !val.startsWith("data:")) {
        return val.trim()
      }
    }

    return entry.id.substring(0, 8)
  }

  /**
   * Intelligently resolves secondary details (e.g. Jabatan, NIP, Instansi, Email) for subtitles
   */
  const getEntrySubtitle = (entry: Entry | undefined): string => {
    if (!entry) return ""
    let d = entry.data || {}
    if (typeof d === "string") {
      try {
        d = JSON.parse(d)
      } catch {
        return ""
      }
    }

    const mainLabel = getEntryLabel(entry)

    const subtitleKeys = [
      "jabatan", "pangkat", "golongan", "nip", "nik",
      "instansi", "dinas", "unit_kerja", "organisasi",
      "email", "phone", "nomor_telepon", "telepon",
      "kategori", "kode", "kode_surat", "nomor_surat",
      "role", "deskripsi", "keterangan"
    ]

    for (const key of subtitleKeys) {
      const val = d[key]
      if (typeof val === "string" && val.trim().length > 0 && val.trim() !== mainLabel) {
        return val.trim()
      }
    }

    const keys = Object.keys(d)
    for (const k of keys) {
      const lower = k.toLowerCase()
      if (
        lower.includes("jabatan") ||
        lower.includes("nip") ||
        lower.includes("instansi") ||
        lower.includes("email") ||
        lower.includes("pangkat")
      ) {
        const val = d[k]
        if (typeof val === "string" && val.trim().length > 0 && val.trim() !== mainLabel) {
          return val.trim()
        }
      }
    }

    return ""
  }

  const handleSelect = (id: string) => {
    if (multiple) {
      const newSelection = selectedIds.includes(id)
        ? selectedIds.filter((i) => i !== id)
        : [...selectedIds, id]
      onChange(newSelection)
    } else {
      onChange(id)
      setOpen(false)
    }
  }

  const removeSelected = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (multiple) {
      onChange(selectedIds.filter((i) => i !== id))
    } else {
      onChange("")
    }
  }

  if (!isMemberTarget && !targetSlug) {
    return (
      <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-2 text-red-600 dark:text-red-400 text-xs font-semibold">
        <AlertCircle className="h-4 w-4 shrink-0" /> Target relasi belum dikonfigurasi.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {(label || loading || relationType) && (
        <div className={cn("flex items-center gap-2", label ? "justify-between" : "justify-end")}>
          <div className="flex items-center gap-1.5">
            {label && (
              <Label className="text-xs font-bold text-foreground">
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
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
        </div>
      )}

      <div className="space-y-2">
        {/* Selected Items Tags (Multi-select) */}
        {multiple && selectedIds.length > 0 && (
          <div className="flex flex-wrap gap-2 p-2.5 bg-muted/20 rounded-xl border border-dashed border-border/80">
            {selectedIds.map((id) => {
              const entry = entries.find((e) => e.id === id) ?? entryCache[id]
              const entryName = entry ? getEntryLabel(entry) : id.substring(0, 8)
              const entrySub = entry ? getEntrySubtitle(entry) : ""

              return (
                <Badge 
                  key={id} 
                  variant="secondary" 
                  className="rounded-lg py-1 pl-3 pr-1.5 flex items-center gap-1.5 bg-card border border-border/80 shadow-xs"
                >
                  <span className="text-xs font-bold text-foreground">
                    {entryName}
                    {entrySub && <span className="text-[10px] text-muted-foreground font-normal ml-1">({entrySub})</span>}
                  </span>
                  {!disabled && (
                    <button 
                      type="button"
                      aria-label={`Hapus relasi ${entryName}`}
                      onClick={(e) => removeSelected(id, e)}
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
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={open}
              disabled={disabled}
              className={cn(
                "flex-1 justify-between bg-background border-border/80 h-10 rounded-xl font-medium px-3.5 hover:bg-muted/40 transition-all text-xs cursor-pointer",
                !multiple && selectedIds.length > 0 && "text-foreground font-bold",
                selectedIds.length === 0 && "text-muted-foreground font-normal"
              )}
            >
              <div className="flex items-center gap-2 overflow-hidden">
                {!multiple && selectedIds.length > 0 ? (
                  (() => {
                    const selectedEntry = entries.find(e => e.id === selectedIds[0]) ?? entryCache[selectedIds[0]]
                    const label = selectedEntry ? getEntryLabel(selectedEntry) : (loading ? "Memuat..." : selectedIds[0].substring(0, 8))
                    const sub = selectedEntry ? getEntrySubtitle(selectedEntry) : ""
                    return (
                      <span className="truncate flex items-center gap-1.5">
                        <span className="font-bold text-foreground">{label}</span>
                        {sub && <span className="text-[11px] text-muted-foreground font-normal">• {sub}</span>}
                      </span>
                    )
                  })()
                ) : (
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Search className="h-3.5 w-3.5 opacity-50" />
                    {placeholder || `Pilih ${label || targetLabel}...`}
                  </span>
                )}
              </div>
              <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[min(420px,calc(100vw-2rem))] p-0 border border-border bg-popover shadow-xl rounded-2xl overflow-hidden" align="start">
            <Command shouldFilter={false} className="rounded-2xl border-none">
              <CommandInput
                value={searchTerm}
                placeholder={`Cari data ${targetLabel}...`}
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
                      {searchTerm ? `Tidak ada entri untuk "${searchTerm}"` : "Belum ada entri tersedia"}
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
                            {entrySub ? (
                              <span className="text-[10px] text-muted-foreground truncate font-normal mt-0.5">{entrySub}</span>
                            ) : (
                              <span className="text-[10px] text-muted-foreground/60 font-mono truncate mt-0.5">{entry.id}</span>
                            )}
                          </div>
                        </div>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </CommandList>
              <div className="p-2.5 border-t border-border bg-muted/20 flex justify-between items-center">
                 <p className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">
                   Koleksi Target: <span className="font-mono">{targetLabel}</span>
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

      {error && (
        <p className="text-xs text-red-500 font-medium bg-red-500/10 p-2 rounded-xl flex items-center gap-2">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
        </p>
      )}
    </div>
  )
}
