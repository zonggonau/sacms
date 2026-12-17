"use client"

import { useState, useMemo, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { 
  ArrowLeft, Plus, Edit, Trash2, FileText, Eye, 
  Clock, CheckCircle2, Archive, Search, Filter,
  CheckSquare, Square, Download, MoreHorizontal, ImageIcon, AlertCircle,
  Sparkles, Table2, Kanban,
  Columns, ChevronDown, X, FileDown, Loader2,
  ArrowUpDown, ArrowUp, ArrowDown, Copy, CalendarRange, FileSpreadsheet, RotateCcw,
  ListFilter, User, Star
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select as UiSelect,
  SelectContent as UiSelectContent,
  SelectItem as UiSelectItem,
  SelectTrigger as UiSelectTrigger,
  SelectValue as UiSelectValue,
} from "@/components/ui/select"
import { ContentKanbanBoard } from "@/components/cms/content-kanban-board"
import { ContentCalendarView } from "@/components/cms/content-calendar-view"
import { ColumnSettingsModal } from "@/components/cms/column-settings-modal"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { 
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow 
} from "@/components/ui/table"
import { Separator } from "@/components/ui/separator"
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { toast } from "@/hooks/use-toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { cn } from "@/lib/utils"
import { copyToClipboard } from "@/lib/clipboard"
import {
  bulkContentAction,
  deleteEntryAction,
  updateContentEntryStatusAction,
  getEntriesAction,
  duplicateEntryAction,
  restoreEntryAction,
  permanentlyDeleteEntryAction,
} from "@/actions/content"
import { extractEntryLabel, resolveRelationTargetSlug, RelationLabelItem } from "@/lib/relation-labels"
import {
  SYSTEM_COLUMNS,
  SYSTEM_COLUMN_KEYS,
  SYSTEM_COLUMN_LABEL_MAP,
  isFieldTableEligible,
  selectDefaultColumns,
  sanitizeVisibleColumns,
  formatCellTextValue,
  resolveSelectLabel,
} from "@/lib/cms/table-columns"
import { allowedUserTransitions, CONTENT_STATUSES, isWorkflowStatus, WorkflowStatus } from "@/lib/content-workflow-rules"
import { normalizeSelectOptions } from "@/lib/select-options"
import { safeHrefOrUndefined } from "@/lib/safe-href"
import { aiFormContext, SMART_FILL_CREDIT_COST, smartFillFields } from "@/lib/content/field-ai"
import { updateEntryAction } from "@/actions/content"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: any }> = {
  DRAFT:     { label: "Draft",      color: "bg-muted text-muted-foreground border-border/80", icon: FileText },
  IN_REVIEW: { label: "In Review",  color: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20", icon: Clock },
  APPROVED:  { label: "Approved",   color: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20", icon: CheckCircle2 },
  SCHEDULED: { label: "Scheduled",  color: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20", icon: Clock },
  PUBLISHED: { label: "Published",  color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20", icon: CheckCircle2 },
  ARCHIVED:  { label: "Archived",   color: "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20", icon: Archive },
  REJECTED:  { label: "Rejected",   color: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20", icon: AlertCircle },
}

// Mirrors TRASH_RESTORE_WINDOW_DAYS in entry-service.ts — kept as a literal
// here rather than imported since that module pulls in server-only Prisma/DB
// code that must never end up in the client bundle.
const TRASH_RESTORE_WINDOW_DAYS = 30
const ENTRIES_PAGE_SIZE = 100
const EMPTY_RELATION_LABELS: Record<string, RelationLabelItem> = {}
const BULK_EDITABLE_TYPES = new Set([
  "text", "textarea", "richText", "markdown", "number", "currency", "percent",
  "date", "datetime", "time", "select", "boolean", "email", "url", "phone", "uid", "rating", "color",
])

function entryPageForCount(count: number) {
  return Math.max(1, Math.ceil(count / ENTRIES_PAGE_SIZE))
}

function localDateBoundary(value: string, offsetDays = 0) {
  if (!value) return undefined
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return undefined
  if (offsetDays) date.setDate(date.getDate() + offsetDays)
  return date.toISOString()
}

function parseEntryData(entry: any) {
  if (typeof entry.data !== "string") return entry
  try {
    return { ...entry, data: JSON.parse(entry.data) }
  } catch {
    return { ...entry, data: {} }
  }
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value)
  // Neutralize spreadsheet formula injection (=, +, -, @, TAB, CR)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  if (/[",\n\r]/.test(neutralized)) return `"${neutralized.replace(/"/g, '""')}"`
  return neutralized
}

export function ContentEntriesManager({
  contentType,
  initialEntries,
  initialTotalCount,
  initialRelationLabels = EMPTY_RELATION_LABELS,
  relatedSchemas = {},
  authors = [],
  tenantSlug,
  contentTypeSlug,
  isLimitReached = false,
  limit = 0,
  currentCount = 0,
  basePath,
  userRole = "owner",
  customPermissions = null,
}: {
  contentType: any,
  initialEntries: any[],
  initialTotalCount?: number,
  initialRelationLabels?: Record<string, RelationLabelItem>,
  relatedSchemas?: Record<string, { name: string; slug: string; fields: any[] }>,
  authors?: { id: string; name: string | null; email: string }[],
  tenantSlug: string,
  contentTypeSlug: string,
  isLimitReached?: boolean,
  limit?: number,
  currentCount?: number,
  basePath?: string,
  userRole?: string,
  customPermissions?: string[] | null,
}) {
  const router = useRouter()
  const navBasePath = basePath || `/dashboard/${tenantSlug}/cms`
  
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [searchQuery, setSearchQuery] = useState("")
  const [searchTargetField, setSearchTargetField] = useState<string>("all")
  const [statusFilter, setStatusFilter] = useState<WorkflowStatus[]>([...CONTENT_STATUSES])
  const [isColumnModalOpen, setIsColumnModalOpen] = useState(false)
  const [viewMode, setViewMode] = useState<"table" | "kanban" | "calendar">("table")
  const [relationLabelsMap, setRelationLabelsMap] = useState<Record<string, RelationLabelItem>>(initialRelationLabels)

  const initialHasMore =
    typeof initialTotalCount === "number"
      ? initialEntries.length < initialTotalCount
      : initialEntries.length >= 200
  const [entries, setEntries] = useState<any[]>(initialEntries)
  const [totalCount, setTotalCount] = useState<number>(initialTotalCount ?? initialEntries.length)
  const [entriesPage, setEntriesPage] = useState(() => entryPageForCount(initialEntries.length))
  const [hasMoreEntries, setHasMoreEntries] = useState(initialHasMore)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [sortBy, setSortBy] = useState<"createdAt" | "updatedAt" | "status">("createdAt")
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [isServerSearching, setIsServerSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchAttempt, setSearchAttempt] = useState(0)
  const activeQuery = useRef<{ cancelled: boolean } | null>(null)

  const [dateField, setDateField] = useState<"createdAt" | "publishedAt">("createdAt")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [authorFilter, setAuthorFilter] = useState("")
  const hasDateFilter = Boolean(dateFrom || dateTo)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 400)
    return () => clearTimeout(timer)
  }, [searchQuery])

  const query = useMemo(() => ({
    search: debouncedSearch || undefined,
    searchField: debouncedSearch ? searchTargetField : undefined,
    statuses: statusFilter.length === CONTENT_STATUSES.length ? undefined : statusFilter,
    sortBy,
    sortOrder,
    authorId: authorFilter || undefined,
    dateField,
    dateFrom: localDateBoundary(dateFrom),
    dateBefore: localDateBoundary(dateTo, 1),
  }), [debouncedSearch, searchTargetField, statusFilter, sortBy, sortOrder, authorFilter, dateField, dateFrom, dateTo])

  const [isTrashView, setIsTrashView] = useState(false)

  useEffect(() => {
    if (isTrashView) return
    const request = { cancelled: false }
    activeQuery.current = request
    const useInitial = !query.search && !query.statuses && !query.authorId && !query.dateFrom &&
      !query.dateBefore && query.sortBy === "createdAt" && query.sortOrder === "desc"

    setSearchError(null)
    setIsLoadingMore(false)
    setSelectedIds([])

    if (useInitial) {
      setEntries(initialEntries)
      setTotalCount(initialTotalCount ?? initialEntries.length)
      setRelationLabelsMap(initialRelationLabels)
      setEntriesPage(entryPageForCount(initialEntries.length))
      setHasMoreEntries(initialHasMore)
      setIsServerSearching(false)
    } else {
      setIsServerSearching(true)
      void getEntriesAction(tenantSlug, contentTypeSlug, { ...query, page: 1, pageSize: ENTRIES_PAGE_SIZE })
        .then((result) => {
          if (request.cancelled) return
          if (result.error) {
            setSearchError("Filter entri gagal dimuat.")
            return
          }
          const newEntries = (result.entries || []).map(parseEntryData)
          const total = result.meta?.pagination?.total ?? newEntries.length
          setEntries(newEntries)
          setTotalCount(total)
          setRelationLabelsMap(result.relationLabels || {})
          setEntriesPage(1)
          setHasMoreEntries(newEntries.length < total)
        })
        .catch(() => {
          if (!request.cancelled) setSearchError("Filter entri gagal dimuat.")
        })
        .finally(() => {
          if (!request.cancelled) setIsServerSearching(false)
        })
    }

    return () => { request.cancelled = true }
  }, [query, tenantSlug, contentTypeSlug, initialEntries, initialTotalCount, initialRelationLabels, initialHasMore, searchAttempt, isTrashView])

  const toggleSort = (column: "createdAt" | "updatedAt" | "status") => {
    if (sortBy === column) {
      setSortOrder(prev => (prev === "asc" ? "desc" : "asc"))
    } else {
      setSortBy(column)
      setSortOrder("desc")
    }
  }

  const handleLoadMoreEntries = async () => {
    if (isLoadingMore || isServerSearching || searchError || searchQuery.trim() !== debouncedSearch) return
    const request = activeQuery.current
    if (!request || request.cancelled) return
    setIsLoadingMore(true)
    try {
      const nextPage = entriesPage + 1
      const result = await getEntriesAction(tenantSlug, contentTypeSlug, { ...query, page: nextPage, pageSize: ENTRIES_PAGE_SIZE })
      if (request.cancelled) return
      if (result.error) {
        toast({ variant: "destructive", title: "Gagal Memuat Data", description: result.error })
        return
      }

      const newEntries = (result.entries || []).map(parseEntryData)
      setEntries(prev => {
        const existingIds = new Set(prev.map((entry) => entry.id))
        return [...prev, ...newEntries.filter((entry) => !existingIds.has(entry.id))]
      })
      setRelationLabelsMap(prev => ({ ...prev, ...result.relationLabels }))
      setEntriesPage(nextPage)
      const total = result.meta?.pagination?.total
      if (typeof total === "number") setTotalCount(total)
      setHasMoreEntries(nextPage * ENTRIES_PAGE_SIZE < (total ?? 0))
    } catch {
      if (!request.cancelled) toast({ variant: "destructive", title: "Gagal Memuat Data" })
    } finally {
      if (!request.cancelled) setIsLoadingMore(false)
    }
  }

  // Eligible non-password, CMS-visible fields & smart default columns (never showing technical ID by default)
  const eligibleFields = useMemo(
    () => (contentType?.fields || []).filter(isFieldTableEligible),
    [contentType],
  )

  const defaultColumns = useMemo(() => {
    const selected = selectDefaultColumns(eligibleFields, 5)
    return selected.length > 0 ? selected : [SYSTEM_COLUMN_KEYS.CREATED_AT]
  }, [eligibleFields])

  const validColumnKeys = useMemo(() => {
    const valid = new Set<string>()
    for (const f of eligibleFields) {
      valid.add(f.slug)
      const ft = String(f.type || "").toLowerCase()
      if (ft === "relation" || f.relationSlug) {
        const targetKey = f.options?.targetModel === "member" ? "__member__" : resolveRelationTargetSlug(f)
        const relSchema = targetKey ? relatedSchemas[targetKey] : null
        if (relSchema?.fields) {
          for (const rf of relSchema.fields.filter(isFieldTableEligible)) {
            valid.add(`${f.slug}.${rf.slug}`)
          }
        }
      }
    }
    for (const sys of SYSTEM_COLUMNS) {
      valid.add(sys.key)
    }
    return valid
  }, [eligibleFields, relatedSchemas])

  const storageKey = `sacms_cols_${tenantSlug}_${contentTypeSlug}`

  // Load visible columns from localStorage or use smart defaults
  const [visibleColumns, setVisibleColumns] = useState<string[]>(defaultColumns)
  const [downloadingDocxId, setDownloadingDocxId] = useState<string | null>(null)

  // Check if content type has active document/docx template plugin
  const hasDocxTemplate = useMemo(() => {
    if (contentType?.docxTemplateUrl) return true
    if (contentType?.fields?.some((f: any) => f.type === "document_template")) return true
    return false
  }, [contentType])

  const handleDownloadDocx = async (entryId: string, entryTitle?: string) => {
    try {
      setDownloadingDocxId(entryId)
      const res = await fetch(`/api/tenant/${tenantSlug}/content-types/slug/${contentTypeSlug}/export-docx/${entryId}`)
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || "Gagal mengunduh berkas surat")
      }

      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      const safeTitle = entryTitle ? `_${String(entryTitle).replace(/[^a-zA-Z0-9_-]/g, "_")}` : ""
      a.download = `${contentTypeSlug}${safeTitle}.docx`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)

      toast({
        title: "Surat Berhasil Diunduh",
        description: "Berkas Word (.docx) dengan data terisi telah siap.",
      })
    } catch (err: any) {
      toast({
        title: "Gagal Mengunduh Surat",
        description: err.message || "Terjadi kesalahan saat memproses template surat.",
        variant: "destructive",
      })
    } finally {
      setDownloadingDocxId(null)
    }
  }

  // ── Export / Import entry data (JSON) ──────────────────────────────────
  const importFileInputRef = useRef<HTMLInputElement>(null)
  const [isExportingEntries, setIsExportingEntries] = useState(false)
  const [isImportingEntries, setIsImportingEntries] = useState(false)
  const [importResult, setImportResult] = useState<{
    imported: number
    failed: number
    failures: Array<{ index: number; error: string }>
  } | null>(null)

  const handleExportEntries = async () => {
    setIsExportingEntries(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/content-types/slug/${contentTypeSlug}/entries/export`)
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || "Gagal mengekspor data")
      }
      const payload = await res.json()

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `sacms-entries-${contentTypeSlug}-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)

      toast({
        title: payload.truncated ? "Data Diekspor (Terpotong)" : "Data Diekspor",
        description: payload.truncated
          ? `${payload.count} entri pertama diunduh sebagai JSON (sebagian data melebihi batas ekspor sekaligus).`
          : `${payload.count} entri berhasil diunduh sebagai JSON.`,
      })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Mengekspor Data", description: err.message })
    } finally {
      setIsExportingEntries(false)
    }
  }

  const csvCell = sanitizeCsvCell

  const [isExportingCsv, setIsExportingCsv] = useState(false)

  const handleExportEntriesCsv = async () => {
    setIsExportingCsv(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/content-types/slug/${contentTypeSlug}/entries/export`)
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || "Gagal mengekspor data")
      }
      const payload = await res.json()
      const exportFields = (contentType?.fields || []).filter(
        (f: any) => String(f.type || "").toLowerCase() !== "password",
      )

      const headers = ["id", "status", "locale", ...exportFields.map((f: any) => f.name || f.slug), "publishedAt", "createdAt"]
      const rows = (payload.entries || []).map((e: any) => {
        const row: unknown[] = [e.sourceId, e.status, e.locale || "id"]
        for (const f of exportFields) {
          const raw = e.data?.[f.slug]
          if (raw === undefined || raw === null || raw === "") {
            row.push("")
          } else if (String(f.type || "").toLowerCase() === "relation" || f.relationSlug) {
            const ids = Array.isArray(raw) ? raw : [raw]
            const labels = ids
              .map((item: unknown) => {
                const id =
                  typeof item === "string"
                    ? item
                    : item && typeof item === "object" && "id" in item
                      ? String((item as any).id)
                      : ""
                if (!id) return ""
                return relationLabelsMap[id]?.label || id
              })
              .filter(Boolean)
            row.push(labels.join(", "))
          } else {
            const formatted = formatCellTextValue(raw, f.type, f.options, relationLabelsMap)
            row.push(formatted === "-" ? "" : formatted)
          }
        }
        row.push(e.publishedAt || "", e.createdAt || "")
        return row
      })

      const csv = [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n")
      // BOM so Excel detects UTF-8 instead of mangling non-ASCII (e.g. Indonesian diacritics).
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `sacms-entries-${contentTypeSlug}-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)

      toast({
        title: payload.truncated ? "Data Diekspor (Terpotong)" : "Data Diekspor",
        description: payload.truncated
          ? `${rows.length} entri pertama diunduh sebagai CSV (sebagian data melebihi batas ekspor sekaligus).`
          : `${rows.length} entri berhasil diunduh sebagai CSV.`,
      })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Mengekspor Data", description: err.message })
    } finally {
      setIsExportingCsv(false)
    }
  }

  const handleImportFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = "" // allow re-selecting the same file
    if (!file) return

    setIsImportingEntries(true)
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      if (!parsed || !Array.isArray(parsed.entries)) {
        throw new Error("Format JSON tidak valid — berkas harus berisi { entries: [...] } (hasil dari fitur Ekspor Data)")
      }

      const res = await fetch(`/api/tenant/${tenantSlug}/content-types/slug/${contentTypeSlug}/entries/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: parsed.entries }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || "Gagal mengimpor data")

      if (data.failed > 0) {
        setImportResult(data)
      } else {
        toast({ title: "Data Diimpor", description: `${data.imported} entri baru ditambahkan sebagai draf.` })
      }
      if (data.imported > 0) router.refresh()
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Mengimpor Data", description: err.message })
    } finally {
      setIsImportingEntries(false)
    }
  }

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        setVisibleColumns(sanitizeVisibleColumns(parsed, validColumnKeys, defaultColumns))
      } else {
        setVisibleColumns(defaultColumns)
      }
    } catch {
      setVisibleColumns(defaultColumns)
    }
  }, [storageKey, validColumnKeys, defaultColumns])

  const handleSaveVisibleColumns = (cols: string[]) => {
    const cleaned = sanitizeVisibleColumns(cols, validColumnKeys, defaultColumns)
    setVisibleColumns(cleaned)
    try {
      localStorage.setItem(storageKey, JSON.stringify(cleaned))
      toast({ title: "Pengaturan Kolom Disimpan", description: `${cleaned.length} kolom aktif dipilih.` })
    } catch {}
  }

  const handleResetDefaultColumns = () => {
    setVisibleColumns(defaultColumns)
    try {
      localStorage.removeItem(storageKey)
      toast({ title: "Kolom Direset ke Bawaan" })
    } catch {}
  }

  // Load preferred view mode from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("sacms_cms_view_mode")
      if (saved === "table" || saved === "kanban" || saved === "calendar") {
        setViewMode(saved)
      }
    } catch {}
  }, [])

  const handleViewModeChange = (mode: "table" | "kanban" | "calendar") => {
    setViewMode(mode)
    try {
      localStorage.setItem("sacms_cms_view_mode", mode)
    } catch {}
  }

  // Available search target options
  const searchOptions = useMemo(() => {
    const opts = [{ value: "all", label: "Semua Kolom" }]
    for (const f of eligibleFields) {
      opts.push({ value: f.slug, label: f.name })
      // If relation, also add eligible sub-fields (including Member targets)
      const targetKey = f.options?.targetModel === "member" ? "__member__" : resolveRelationTargetSlug(f)
      const relSchema = targetKey ? relatedSchemas[targetKey] : null
      if (relSchema && relSchema.fields?.length > 0) {
        for (const rf of relSchema.fields.filter(isFieldTableEligible)) {
          opts.push({
            value: `${f.slug}.${rf.slug}`,
            label: `${f.name} ➔ ${rf.name}`
          })
        }
      }
    }
    return opts
  }, [eligibleFields, relatedSchemas])

  const filteredEntries = entries

  const handleToggleSelectAll = () => {
    if (selectedIds.length === filteredEntries.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(filteredEntries.map(e => e.id))
    }
  }

  const handleToggleSelect = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(item => item !== id))
    } else {
      setSelectedIds([...selectedIds, id])
    }
  }

  // Bulk "set field value" — scalar field types only (see bulkContentAction's
  // SCALAR_BULK_TYPES guard server-side); relations/media/components need
  // structural merging that isn't safe to mass-apply from a single value.
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false)
  const [bulkEditFieldSlug, setBulkEditFieldSlug] = useState<string>("")
  const [bulkEditValue, setBulkEditValue] = useState<string>("")
  const [isBulkEditSubmitting, setIsBulkEditSubmitting] = useState(false)
  const [isBulkAiEnriching, setIsBulkAiEnriching] = useState(false)
  const [bulkAiProgress, setBulkAiProgress] = useState<{ done: number; total: number } | null>(null)

  const bulkEditableFields = useMemo(
    () => (contentType?.fields || []).filter((f: any) => BULK_EDITABLE_TYPES.has(f.type)),
    [contentType]
  )
  const bulkEditField = bulkEditableFields.find((f: any) => f.slug === bulkEditFieldSlug)
  const aiEnrichableFields = useMemo(
    () => smartFillFields(contentType?.fields || [], { kind: "contentType", slug: contentTypeSlug }),
    [contentType, contentTypeSlug],
  )

  const handleBulkAiEnrich = async () => {
    if (selectedIds.length === 0 || aiEnrichableFields.length === 0) return
    const targetEntries = entries.filter((e) => selectedIds.includes(e.id))
    const estimatedCredits = targetEntries.length * SMART_FILL_CREDIT_COST
    const confirmed = await confirm({
      title: `Perkaya ${targetEntries.length} entri dengan AI?`,
      description: `AI akan melengkapi field kosong (seperti SEO & ringkasan) dari konteks entri yang sudah ada. Perkiraan biaya: hingga ${estimatedCredits} kredit AI.`,
      confirmLabel: "Jalankan AI Enrichment",
    })
    if (!confirmed) return

    setIsBulkAiEnriching(true)
    setBulkAiProgress({ done: 0, total: targetEntries.length })
    const formTarget = { kind: "contentType", slug: contentTypeSlug } as const
    let updatedCount = 0
    let skippedCount = 0

    try {
      for (let i = 0; i < targetEntries.length; i++) {
        const entry = targetEntries[i]
        const data = (entry.data || {}) as Record<string, unknown>
        const missingSlugs = aiEnrichableFields
          .filter((f) => {
            const v = data[f.slug]
            if (f.type === "seo") {
              const s = v as Record<string, unknown> | undefined
              return !s?.meta_title || !s?.meta_description
            }
            return v === undefined || v === null || String(v).trim() === ""
          })
          .map((f) => f.slug)

        if (missingSlugs.length === 0) {
          skippedCount++
          setBulkAiProgress({ done: i + 1, total: targetEntries.length })
          continue
        }

        const context = aiFormContext(contentType?.fields || [], data, formTarget)
        const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/smart-fill`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            form: formTarget,
            fieldSlugs: missingSlugs,
            prompt: "Lengkapi field yang kosong secara ringkas, faktual, dan optimal untuk SEO.",
            context,
          }),
        })
        if (res.ok) {
          const payload = await res.json().catch(() => ({}))
          if (payload?.content && Object.keys(payload.content).length > 0) {
            const saveRes = await updateEntryAction(tenantSlug, contentTypeSlug, entry.id, {
              data: { ...data, ...payload.content },
            })
            if (saveRes?.success) updatedCount++
          }
        }
        setBulkAiProgress({ done: i + 1, total: targetEntries.length })
      }

      toast({
        title: "AI Enrichment Selesai",
        description: `${updatedCount} entri diperkaya dengan AI${skippedCount ? `, ${skippedCount} sudah lengkap` : ""}.`,
      })
      setSelectedIds([])
      router.refresh()
    } catch {
      toast({ variant: "destructive", title: "AI Enrichment Terhenti", description: "Sebagian entri gagal diproses." })
    } finally {
      setIsBulkAiEnriching(false)
      setBulkAiProgress(null)
    }
  }

  const handleSubmitBulkEdit = async () => {
    if (!bulkEditField) return
    let value: unknown = bulkEditValue
    if (bulkEditField.type === "boolean") {
      if (bulkEditValue !== "true" && bulkEditValue !== "false") {
        toast({ variant: "destructive", title: "Nilai Wajib Dipilih", description: "Pilih Ya atau Tidak." })
        return
      }
      value = bulkEditValue === "true"
    } else if (["number", "currency", "percent", "rating"].includes(bulkEditField.type)) {
      if (bulkEditValue.trim() === "" || Number.isNaN(Number(bulkEditValue))) {
        toast({ variant: "destructive", title: "Angka Tidak Valid", description: "Masukkan nilai numerik yang valid." })
        return
      }
      value = Number(bulkEditValue)
    }
    setIsBulkEditSubmitting(true)
    try {
      const res = await bulkContentAction(tenantSlug, contentTypeSlug, selectedIds, "setField", {
        slug: bulkEditField.slug,
        value,
      })
      if (res.success && "count" in res) {
        toast({ title: "Edit Massal Berhasil", description: `${res.count} entri diperbarui.` })
        setIsBulkEditOpen(false)
        setBulkEditFieldSlug("")
        setBulkEditValue("")
        setSelectedIds([])
        router.refresh()
      } else {
        const failedCount = "failed" in res ? res.failed : undefined
        toast({
          variant: "destructive",
          title: "Edit Massal Gagal",
          description: ("error" in res && res.error) || (failedCount ? `${failedCount} entri gagal diperbarui.` : "Gagal memproses edit massal"),
        })
      }
    } catch (error: any) {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: error.message || "Gagal memproses edit massal" })
    } finally {
      setIsBulkEditSubmitting(false)
    }
  }

  const handleBulkAction = async (action: "publish" | "draft" | "delete") => {
    if (selectedIds.length === 0) return
    const confirmConfig =
      action === "delete"
        ? {
            title: `Hapus ${selectedIds.length} entri terpilih?`,
            description: `Entri akan dipindahkan ke Sampah dan masih bisa dipulihkan selama ${TRASH_RESTORE_WINDOW_DAYS} hari.`,
            confirmLabel: "Hapus entri",
            variant: "destructive" as const,
          }
        : action === "publish"
          ? {
              title: `Publikasikan ${selectedIds.length} entri terpilih?`,
              description: "Entri yang dipilih akan segera tayang ke API publik dan website Anda.",
              confirmLabel: "Publikasikan",
            }
          : {
              title: `Kembalikan ${selectedIds.length} entri ke Draft?`,
              description: "Entri yang sebelumnya tayang tidak lagi muncul di API publik.",
              confirmLabel: "Jadikan Draft",
            }

    if (!(await confirm(confirmConfig))) {
      return
    }

    try {
      const res = await bulkContentAction(tenantSlug, contentTypeSlug, selectedIds, action)
      if (res.success) {
        toast({ title: "Aksi Massal Berhasil", description: `${selectedIds.length} entri telah diproses.` })
        setSelectedIds([])
        router.refresh()
      } else {
        toast({ variant: "destructive", title: "Aksi Gagal", description: res.error })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal memproses aksi massal" })
    }
  }

  const handleDeleteEntry = async (id: string) => {
    if (
      !(await confirm({
        title: "Hapus entri konten ini?",
        confirmLabel: "Hapus entri",
        variant: "destructive",
      }))
    )
      return
    try {
      const res = await deleteEntryAction(tenantSlug, contentTypeSlug, id)
      if (res.success) {
        toast({ title: "Entri Dihapus" })
        router.refresh()
      } else {
        toast({ variant: "destructive", title: "Gagal Menghapus", description: res.error })
      }
    } catch (error) {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghapus entri" })
    }
  }

  const [duplicatingEntryId, setDuplicatingEntryId] = useState<string | null>(null)

  const handleDuplicateEntry = async (id: string) => {
    setDuplicatingEntryId(id)
    try {
      const res = await duplicateEntryAction(tenantSlug, contentTypeSlug, id)
      if (res.success && res.entry) {
        toast({ title: "Entri Diduplikasi", description: "Salinan baru dibuat sebagai Draft." })
        router.push(`${navBasePath}/content/${contentTypeSlug}/edit/${res.entry.id}`)
      } else {
        const detailMsg = res.details && typeof res.details === "object"
          ? Object.values(res.details).filter(Boolean).join(", ")
          : ""
        toast({
          variant: "destructive",
          title: "Gagal Menduplikasi",
          description: detailMsg ? `${res.error || "Validasi gagal"} (${detailMsg})` : res.error,
        })
      }
    } catch (error: any) {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: error.message || "Gagal menduplikasi entri" })
    } finally {
      setDuplicatingEntryId(null)
    }
  }

  // ── Trash (soft-delete restore window) ───────────────────────────────────
  // "Hapus Entri" soft-deletes now (entry-service.ts's deleteContentEntry) —
  // this toggles a separate view fetching those trashed rows via the same
  // getEntriesAction, just with trashed: true, so Restore/Delete Forever has
  // somewhere to live without duplicating the pagination/search plumbing.
  const [trashedEntries, setTrashedEntries] = useState<any[]>([])
  const [isLoadingTrash, setIsLoadingTrash] = useState(false)
  const [restoringEntryId, setRestoringEntryId] = useState<string | null>(null)
  const [purgingEntryId, setPurgingEntryId] = useState<string | null>(null)

  const loadTrashedEntries = async () => {
    setIsLoadingTrash(true)
    try {
      const result = await getEntriesAction(tenantSlug, contentTypeSlug, {
        page: 1,
        pageSize: 100,
        trashed: true,
        sortBy: "updatedAt",
        sortOrder: "desc",
      })
      if ("error" in result && result.error) {
        toast({ variant: "destructive", title: "Gagal Memuat Sampah", description: result.error })
        return
      }
      setTrashedEntries((result.entries || []).map(parseEntryData))
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Memuat Sampah", description: err.message || "Terjadi kesalahan" })
    } finally {
      setIsLoadingTrash(false)
    }
  }

  const handleToggleTrashView = () => {
    const next = !isTrashView
    setIsTrashView(next)
    if (next) loadTrashedEntries()
  }

  const handleRestoreEntry = async (id: string) => {
    setRestoringEntryId(id)
    try {
      const res = await restoreEntryAction(tenantSlug, contentTypeSlug, id)
      if (res.success) {
        toast({ title: "Entri Dipulihkan", description: "Entri telah dikembalikan sebagai Draft." })
        setTrashedEntries(prev => prev.filter(e => e.id !== id))
        router.refresh()
      } else {
        toast({ variant: "destructive", title: "Gagal Memulihkan", description: res.error })
      }
    } catch (error: any) {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: error.message || "Gagal memulihkan entri" })
    } finally {
      setRestoringEntryId(null)
    }
  }

  const handlePermanentlyDeleteEntry = async (id: string) => {
    if (
      !(await confirm({
        title: "Hapus permanen entri ini?",
        description: "Tindakan ini tidak dapat dibatalkan — entri akan dihapus selamanya.",
        confirmLabel: "Hapus Selamanya",
        variant: "destructive",
      }))
    )
      return
    setPurgingEntryId(id)
    try {
      const res = await permanentlyDeleteEntryAction(tenantSlug, contentTypeSlug, id)
      if (res.success) {
        toast({ title: "Entri Dihapus Permanen" })
        setTrashedEntries(prev => prev.filter(e => e.id !== id))
      } else {
        toast({ variant: "destructive", title: "Gagal Menghapus", description: res.error })
      }
    } catch (error: any) {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: error.message || "Gagal menghapus entri" })
    } finally {
      setPurgingEntryId(null)
    }
  }

  const [scheduleTarget, setScheduleTarget] = useState<{ entryId: string; title: string } | null>(null)
  const [scheduleValue, setScheduleValue] = useState("")
  const [isSchedulingEntry, setIsSchedulingEntry] = useState(false)

  const handleStatusChange = async (entryId: string, newStatus: string, scheduledAt?: string) => {
    if (newStatus === "SCHEDULED" && !scheduledAt) {
      const target = entries.find((e) => e.id === entryId)
      const d = new Date(Date.now() + 60 * 60 * 1000)
      const pad = (n: number) => String(n).padStart(2, "0")
      setScheduleValue(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`)
      setScheduleTarget({ entryId, title: target ? extractEntryLabel(target.data || {}, target.id, { relationLabels: relationLabelsMap }) : "entri ini" })
      return
    }
    try {
      const res = await updateContentEntryStatusAction(tenantSlug, contentTypeSlug, entryId, newStatus, scheduledAt)
      if ("entry" in res && res.entry) {
        const statusLabel = STATUS_CONFIG[newStatus]?.label || newStatus
        toast({ title: "Status Diperbarui", description: `Entri dipindahkan ke status ${statusLabel}` })
        router.refresh()
      } else {
        toast({ variant: "destructive", title: "Gagal Mengubah Status", description: "error" in res ? (res as any).error : "Gagal mengubah status" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal memperbarui status entri" })
    }
  }

  const handleConfirmScheduleEntry = async () => {
    if (!scheduleTarget) return
    const parsed = new Date(scheduleValue)
    if (!scheduleValue || Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      toast({ variant: "destructive", title: "Jadwal Tidak Valid", description: "Pilih tanggal & jam terbit di masa depan." })
      return
    }
    setIsSchedulingEntry(true)
    try {
      await handleStatusChange(scheduleTarget.entryId, "SCHEDULED", parsed.toISOString())
      setScheduleTarget(null)
    } finally {
      setIsSchedulingEntry(false)
    }
  }

  // Resolve column header title
  const getColumnHeader = (colKey: string): string => {
    if (SYSTEM_COLUMN_LABEL_MAP[colKey]) {
      return SYSTEM_COLUMN_LABEL_MAP[colKey]
    }
    if (colKey.includes(".")) {
      const [relSlug, subSlug] = colKey.split(".")
      const relField = contentType?.fields.find((f: any) => f.slug === relSlug)
      const targetKey = relField?.options?.targetModel === "member" ? "__member__" : resolveRelationTargetSlug(relField)
      const relSchema = targetKey ? relatedSchemas[targetKey] : null
      const subField = relSchema?.fields.find((f: any) => f.slug === subSlug)
      return `${relField?.name || relSlug} ➔ ${subField?.name || subSlug}`
    }
    const field = contentType?.fields.find((f: any) => f.slug === colKey)
    return field?.name || colKey
  }

  const canCreateEntry = roleHasPermission(userRole, PERMISSIONS.CONTENT_CREATE)
  const canEditEntry =
    roleHasPermission(userRole, PERMISSIONS.CONTENT_UPDATE) ||
    roleHasPermission(userRole, PERMISSIONS.CONTENT_UPDATE_OWN)
  const canPublishEntry = roleHasPermission(userRole, PERMISSIONS.CONTENT_PUBLISH)
  const canDeleteEntry =
    roleHasPermission(userRole, PERMISSIONS.CONTENT_DELETE) ||
    roleHasPermission(userRole, PERMISSIONS.CONTENT_DELETE_OWN)
  const canUseAiEnrich = ["owner", "admin", "editor", "super_admin", "developer"].includes(userRole)

  return (
    <div className="flex flex-1 flex-col w-full">
      {confirmDialog}

      <Dialog open={importResult !== null} onOpenChange={(open) => { if (!open) setImportResult(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hasil Impor Data</DialogTitle>
            <DialogDescription>
              {importResult?.imported} entri ditambahkan sebagai draf. {importResult?.failed} entri gagal.
            </DialogDescription>
          </DialogHeader>
          {importResult && (
            <div className="max-h-64 space-y-2 overflow-y-auto text-sm">
              <ul className="list-disc space-y-1 pl-5">
                {importResult.failures.map(({ index, error }) => (
                  <li key={index} className="break-words">Entri ke-{index + 1} — {error}</li>
                ))}
              </ul>
              {importResult.failed > importResult.failures.length && (
                <p className="text-muted-foreground">Ditampilkan {importResult.failures.length} kegagalan pertama.</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button type="button" onClick={() => setImportResult(null)}>Tutup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={scheduleTarget !== null} onOpenChange={(open) => { if (!open && !isSchedulingEntry) setScheduleTarget(null) }}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Jadwalkan Terbit</DialogTitle>
            <DialogDescription className="text-xs">
              Tentukan kapan <span className="font-semibold text-foreground">{scheduleTarget?.title}</span> otomatis dipublikasikan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 py-1">
            <label htmlFor="table-schedule-at" className="text-xs font-bold text-foreground">Tanggal &amp; Jam Terbit</label>
            <Input
              id="table-schedule-at"
              type="datetime-local"
              value={scheduleValue}
              onChange={(e) => setScheduleValue(e.target.value)}
              className="h-10 rounded-xl text-sm"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" className="rounded-xl text-xs" disabled={isSchedulingEntry} onClick={() => setScheduleTarget(null)}>
              Batal
            </Button>
            <Button className="rounded-xl text-xs font-bold gap-1.5" disabled={isSchedulingEntry} onClick={handleConfirmScheduleEntry}>
              {isSchedulingEntry ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Clock className="h-3.5 w-3.5" />}
              Jadwalkan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isBulkEditOpen} onOpenChange={setIsBulkEditOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-foreground">Edit Massal ({selectedIds.length} Entri)</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Pilih satu field dan nilai baru — akan diterapkan ke semua entri yang dipilih.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Field</label>
              <UiSelect
                value={bulkEditFieldSlug}
                onValueChange={(slug) => {
                  setBulkEditFieldSlug(slug)
                  setBulkEditValue("")
                }}
              >
                <UiSelectTrigger className="h-9 rounded-xl text-xs">
                  <UiSelectValue placeholder="Pilih field..." />
                </UiSelectTrigger>
                <UiSelectContent>
                  {bulkEditableFields.map((f: any) => (
                    <UiSelectItem key={f.slug} value={f.slug} className="text-xs">{f.name}</UiSelectItem>
                  ))}
                </UiSelectContent>
              </UiSelect>
            </div>

            {bulkEditField && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">Nilai Baru</label>
                {bulkEditField.type === "boolean" ? (
                  <UiSelect value={bulkEditValue} onValueChange={setBulkEditValue}>
                    <UiSelectTrigger className="h-9 rounded-xl text-xs">
                      <UiSelectValue placeholder="Pilih nilai..." />
                    </UiSelectTrigger>
                    <UiSelectContent>
                      <UiSelectItem value="true" className="text-xs">Ya</UiSelectItem>
                      <UiSelectItem value="false" className="text-xs">Tidak</UiSelectItem>
                    </UiSelectContent>
                  </UiSelect>
                ) : bulkEditField.type === "select" ? (
                  <UiSelect value={bulkEditValue} onValueChange={setBulkEditValue}>
                    <UiSelectTrigger className="h-9 rounded-xl text-xs">
                      <UiSelectValue placeholder="Pilih nilai..." />
                    </UiSelectTrigger>
                    <UiSelectContent>
                      {normalizeSelectOptions(bulkEditField.options).map((opt) => (
                        <UiSelectItem key={opt.value} value={opt.value} className="text-xs">{opt.label}</UiSelectItem>
                      ))}
                    </UiSelectContent>
                  </UiSelect>
                ) : (
                  <Input
                    className="h-9 rounded-xl text-xs"
                    type={["number", "currency", "percent", "rating"].includes(bulkEditField.type) ? "number" : bulkEditField.type === "date" ? "date" : bulkEditField.type === "datetime" ? "datetime-local" : bulkEditField.type === "time" ? "time" : bulkEditField.type === "email" ? "email" : "text"}
                    value={bulkEditValue}
                    onChange={e => setBulkEditValue(e.target.value)}
                    placeholder={`Nilai baru untuk ${bulkEditField.name}...`}
                  />
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setIsBulkEditOpen(false)} className="rounded-xl text-xs">
              Batal
            </Button>
            <Button
              onClick={handleSubmitBulkEdit}
              disabled={!bulkEditField || isBulkEditSubmitting}
              className="rounded-xl text-xs font-bold gap-1.5"
            >
              {isBulkEditSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Terapkan ke {selectedIds.length} Entri
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ColumnSettingsModal
        isOpen={isColumnModalOpen}
        onOpenChange={setIsColumnModalOpen}
        contentType={contentType}
        relatedSchemas={relatedSchemas}
        visibleColumns={visibleColumns}
        onChangeVisibleColumns={handleSaveVisibleColumns}
        onResetDefault={handleResetDefaultColumns}
      />

      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">

          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Button 
                variant="outline" 
                size="icon" 
                aria-label="Kembali ke dashboard CMS"
                className="h-9 w-9 rounded-xl border-border/80 hover:bg-muted shrink-0" 
                onClick={() => router.push(navBasePath)}
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">
                    {contentType?.name || "Entri Konten"}
                  </h1>
                  <Badge variant="outline" className="text-[10px] font-mono rounded-md font-semibold">
                    {filteredEntries.length < totalCount
                      ? `${filteredEntries.length} / ${totalCount} Entri`
                      : `${totalCount} Entri`}
                  </Badge>
                  {hasDocxTemplate && (
                    <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold rounded-md gap-1 px-2 py-0.5 shadow-2xs">
                      <FileText className="h-3 w-3" /> Format Surat Aktif
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Kelola dan publikasikan entri data untuk model koleksi <code className="font-mono font-bold text-foreground">{contentTypeSlug}</code>.
                </p>
              </div>
            </div>

            {canCreateEntry && (
              <Button
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold rounded-xl h-9 px-4 text-xs shadow-xs shrink-0 self-start sm:self-auto"
                onClick={() => router.push(`${navBasePath}/content/${contentTypeSlug}/new`)}
                disabled={isLimitReached}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Buat Entri Baru
              </Button>
            )}
          </div>

          {/* Limit Reached Warning Banner */}
          {isLimitReached && (
            <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl flex items-center gap-3 text-xs text-red-600 dark:text-red-400 animate-in fade-in">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <div className="font-medium">
                Workspace Anda telah mencapai batas kuota entri konten ({limit} entri). Hapus entri lama atau tingkatkan paket langganan untuk menambah entri baru.
              </div>
            </div>
          )}

          {/* Search, Targeted Search, Filter & Toolbar Bar */}
          {isTrashView ? (
            <Card className="rounded-2xl border-border/80 shadow-xs bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <Trash2 className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-foreground">Tampilan Sampah</p>
                    <p className="text-[11px] text-muted-foreground">
                      {trashedEntries.length} entri terhapus tersedia untuk dipulihkan
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={loadTrashedEntries}
                    disabled={isLoadingTrash}
                    className="h-8 rounded-xl text-xs font-semibold gap-1.5"
                  >
                    {isLoadingTrash ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                    Muat Ulang
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleToggleTrashView}
                    className="h-8 rounded-xl text-xs font-bold gap-1.5"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke Entri Aktif
                  </Button>
                </div>
              </div>
            </Card>
          ) : (
            <Card className="rounded-2xl border-border/80 shadow-xs bg-card p-3">
              <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                
                {/* Left Toolbar: Targeted Search & Status Filter */}
                <div className="flex flex-wrap items-center gap-2 flex-1 max-w-2xl">
                  
                  {/* Search Target Selector */}
                  <DropdownMenu>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="outline"
                            size="icon"
                            aria-label="Pilih target field pencarian"
                            className="h-9 w-9 rounded-xl border-border/80 shrink-0 bg-muted/20 hover:bg-muted/40"
                          >
                            <ListFilter className="h-3.5 w-3.5 text-primary" />
                          </Button>
                        </DropdownMenuTrigger>
                      </TooltipTrigger>
                      <TooltipContent>
                        Cari di: {searchOptions.find(o => o.value === searchTargetField)?.label || "Semua Kolom"}
                      </TooltipContent>
                    </Tooltip>
                    <DropdownMenuContent align="start" className="w-56 max-h-[300px] overflow-y-auto rounded-xl border-border bg-card shadow-lg">
                      <DropdownMenuLabel className="text-[10px] uppercase font-bold text-muted-foreground">Target Field Pencarian</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuRadioGroup value={searchTargetField} onValueChange={setSearchTargetField}>
                        {searchOptions.map((opt) => (
                          <DropdownMenuRadioItem key={opt.value} value={opt.value} className="text-xs font-medium cursor-pointer rounded-lg">
                            {opt.label}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* Search Input */}
                  <div className="relative flex-1 min-w-[200px]">
                    {isServerSearching ? (
                      <Loader2 className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground animate-spin" />
                    ) : (
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    )}
                    <Input
                      aria-label="Cari entri konten"
                      placeholder={`Cari ${searchTargetField === 'all' ? 'semua data' : searchOptions.find(o => o.value === searchTargetField)?.label || 'data'}...`}
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      className="pl-9 pr-8 h-9 bg-muted/30 border-border/80 rounded-xl text-xs"
                    />
                    {searchQuery && (
                      <button 
                        type="button"
                        aria-label="Hapus pencarian"
                        onClick={() => setSearchQuery("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {/* Status Filter */}
                  <DropdownMenu>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" size="icon" aria-label={`Filter status (${statusFilter.length} aktif)`} className="h-9 w-9 rounded-xl border-border/80 shrink-0 relative">
                            <Filter className="h-3.5 w-3.5" />
                            <Badge variant="secondary" className="absolute -top-1.5 -right-1.5 h-4 min-w-4 px-1 text-[9px] font-bold rounded-full flex items-center justify-center">
                              {statusFilter.length}
                            </Badge>
                          </Button>
                        </DropdownMenuTrigger>
                      </TooltipTrigger>
                      <TooltipContent>Status ({statusFilter.length})</TooltipContent>
                    </Tooltip>
                    <DropdownMenuContent align="end" className="w-48 rounded-xl border-border bg-card shadow-xs">
                      {CONTENT_STATUSES.map(s => (
                        <DropdownMenuCheckboxItem
                          key={s}
                          checked={statusFilter.includes(s)}
                          onCheckedChange={(checked) => {
                            setStatusFilter(prev => checked ? [...prev, s] : prev.filter(i => i !== s))
                          }}
                          className="text-xs font-medium rounded-lg"
                        >
                          {STATUS_CONFIG[s].label}
                        </DropdownMenuCheckboxItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* Author Filter */}
                  {authors.length > 0 && (
                    <DropdownMenu>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <DropdownMenuTrigger asChild>
                            <Button variant={authorFilter ? "default" : "outline"} size="icon" aria-label="Filter berdasarkan penulis" className="h-9 w-9 rounded-xl shrink-0">
                              <User className="h-3.5 w-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent>
                          {authorFilter
                            ? `Penulis: ${authors.find(a => a.id === authorFilter)?.name || authors.find(a => a.id === authorFilter)?.email || "Penulis"}`
                            : "Semua Penulis"}
                        </TooltipContent>
                      </Tooltip>
                      <DropdownMenuContent align="end" className="w-56 max-h-[300px] overflow-y-auto rounded-xl border-border bg-card shadow-xs">
                        <DropdownMenuLabel className="text-[10px] uppercase font-bold text-muted-foreground">Filter Berdasarkan Penulis</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuRadioGroup value={authorFilter} onValueChange={setAuthorFilter}>
                          <DropdownMenuRadioItem value="" className="text-xs font-medium cursor-pointer rounded-lg">
                            Semua Penulis
                          </DropdownMenuRadioItem>
                          {authors.map((a) => (
                            <DropdownMenuRadioItem key={a.id} value={a.id} className="text-xs font-medium cursor-pointer rounded-lg">
                              {a.name || a.email}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {/* Date Range Filter */}
                  <Popover>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <PopoverTrigger asChild>
                          <Button variant={hasDateFilter ? "default" : "outline"} size="icon" aria-label="Filter berdasarkan tanggal" className="h-9 w-9 rounded-xl shrink-0">
                            <CalendarRange className="h-3.5 w-3.5" />
                          </Button>
                        </PopoverTrigger>
                      </TooltipTrigger>
                      <TooltipContent>Tanggal{hasDateFilter ? " (aktif)" : ""}</TooltipContent>
                    </Tooltip>
                    <PopoverContent align="end" className="w-72 rounded-xl p-3 space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-[10px] uppercase font-bold text-muted-foreground">Berdasarkan</label>
                        <UiSelect value={dateField} onValueChange={(v) => setDateField(v as "createdAt" | "publishedAt")}>
                          <UiSelectTrigger className="h-8 text-xs rounded-lg">
                            <UiSelectValue />
                          </UiSelectTrigger>
                          <UiSelectContent>
                            <UiSelectItem value="createdAt" className="text-xs">Tanggal Dibuat</UiSelectItem>
                            <UiSelectItem value="publishedAt" className="text-xs">Tanggal Dipublikasikan</UiSelectItem>
                          </UiSelectContent>
                        </UiSelect>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1.5">
                          <label className="text-[10px] uppercase font-bold text-muted-foreground">Dari</label>
                          <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-8 text-xs rounded-lg" />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[10px] uppercase font-bold text-muted-foreground">Sampai</label>
                          <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-8 text-xs rounded-lg" />
                        </div>
                      </div>
                      {hasDateFilter && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs font-bold w-full rounded-lg"
                          onClick={() => { setDateFrom(""); setDateTo("") }}
                        >
                          <X className="h-3 w-3 mr-1" /> Reset Filter Tanggal
                        </Button>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>

                {/* Right Toolbar: Trash, Export/Import, Column Configurator & View Switcher */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {/* Trash toggle */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Buka sampah entri"
                        onClick={handleToggleTrashView}
                        className="h-9 w-9 rounded-xl shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Sampah</TooltipContent>
                  </Tooltip>

                  {/* Export entries as JSON */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Ekspor data sebagai JSON"
                        onClick={handleExportEntries}
                        disabled={isExportingEntries}
                        className="h-9 w-9 rounded-xl border-border/80 shadow-xs hover:bg-muted/40"
                      >
                        {isExportingEntries ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5 text-primary" />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Ekspor Data (JSON)</TooltipContent>
                  </Tooltip>

                  {/* Export entries as CSV (flattened report view, not for re-import) */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Ekspor data sebagai CSV"
                        onClick={handleExportEntriesCsv}
                        disabled={isExportingCsv}
                        className="h-9 w-9 rounded-xl border-border/80 shadow-xs hover:bg-muted/40"
                      >
                        {isExportingCsv ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5 text-primary" />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Ekspor Data (CSV)</TooltipContent>
                  </Tooltip>

                  {/* Import entries from JSON */}
                  {canCreateEntry && (
                    <>
                      <input
                        ref={importFileInputRef}
                        type="file"
                        accept="application/json"
                        className="hidden"
                        onChange={handleImportFileSelected}
                      />
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            aria-label="Impor data dari JSON"
                            onClick={() => importFileInputRef.current?.click()}
                            disabled={isImportingEntries}
                            className="h-9 w-9 rounded-xl border-border/80 shadow-xs hover:bg-muted/40"
                          >
                            {isImportingEntries ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5 text-primary rotate-180" />}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Impor Data (JSON)</TooltipContent>
                      </Tooltip>
                    </>
                  )}

                  {/* Column Visibility Manager Button */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`Atur kolom tabel (${visibleColumns.length} aktif)`}
                        onClick={() => setIsColumnModalOpen(true)}
                        className="h-9 w-9 rounded-xl border-border/80 shadow-xs hover:bg-muted/40 relative"
                      >
                        <Columns className="h-3.5 w-3.5 text-primary" />
                        <Badge variant="secondary" className="absolute -top-1.5 -right-1.5 h-4 min-w-4 px-1 text-[9px] font-bold rounded-full flex items-center justify-center">
                          {visibleColumns.length}
                        </Badge>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Atur Kolom ({visibleColumns.length})</TooltipContent>
                  </Tooltip>

                  {/* View Mode Switcher (Table vs Kanban vs Calendar) */}
                  <div className="flex items-center p-1 bg-muted/40 rounded-xl border border-border/80 shadow-xs gap-1" role="group" aria-label="Mode tampilan">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Tampilan Tabel"
                          aria-pressed={viewMode === "table"}
                          className={cn(
                            "h-7 w-7 rounded-lg transition-all border-none",
                            viewMode === "table" ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                          )}
                          onClick={() => handleViewModeChange("table")}
                        >
                          <Table2 className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Tampilan Tabel</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Tampilan Kanban"
                          aria-pressed={viewMode === "kanban"}
                          className={cn(
                            "h-7 w-7 rounded-lg transition-all border-none",
                            viewMode === "kanban" ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                          )}
                          onClick={() => handleViewModeChange("kanban")}
                        >
                          <Kanban className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Tampilan Kanban</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Tampilan Kalender"
                          aria-pressed={viewMode === "calendar"}
                          className={cn(
                            "h-7 w-7 rounded-lg transition-all border-none",
                            viewMode === "calendar" ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                          )}
                          onClick={() => handleViewModeChange("calendar")}
                        >
                          <CalendarRange className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Tampilan Kalender</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

              </div>
            </Card>
          )}

          {/* Dedicated Contextual Bulk Actions Bar */}
          {selectedIds.length > 0 && (canEditEntry || canPublishEntry || canDeleteEntry) && !isTrashView && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-primary/5 rounded-2xl border border-primary/25 shadow-xs animate-in fade-in">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-foreground mr-2">
                  {selectedIds.length} Entri Terpilih
                </span>
                {canPublishEntry && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs font-bold rounded-lg bg-background"
                      onClick={() => handleBulkAction("publish")}
                    >
                      <CheckCircle2 className="h-3 w-3 mr-1 text-emerald-500" /> Publikasikan
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs font-bold rounded-lg bg-background"
                      onClick={() => handleBulkAction("draft")}
                    >
                      <FileText className="h-3 w-3 mr-1 text-muted-foreground" /> Draft
                    </Button>
                  </>
                )}
                {canEditEntry && bulkEditableFields.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs font-bold rounded-lg bg-background"
                    onClick={() => setIsBulkEditOpen(true)}
                    title="Ubah nilai satu field di semua entri terpilih"
                  >
                    <Edit className="h-3 w-3 mr-1 text-primary" /> Edit Field
                  </Button>
                )}
                {canEditEntry && canUseAiEnrich && aiEnrichableFields.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isBulkAiEnriching}
                    className="h-7 text-xs font-bold text-primary border-primary/30 bg-background hover:bg-primary/10 rounded-lg"
                    onClick={handleBulkAiEnrich}
                    title="Lengkapi field SEO & teks kosong menggunakan AI"
                  >
                    {isBulkAiEnriching ? (
                      <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3 mr-1" />
                    )}
                    {bulkAiProgress ? `AI (${bulkAiProgress.done}/${bulkAiProgress.total})` : "Perkaya AI"}
                  </Button>
                )}
                {canDeleteEntry && (
                  <>
                    <Separator orientation="vertical" className="h-4 bg-border mx-0.5" />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs font-bold text-destructive hover:bg-destructive/10 hover:text-destructive rounded-lg"
                      onClick={() => handleBulkAction("delete")}
                    >
                      <Trash2 className="h-3 w-3 mr-1" /> Hapus
                    </Button>
                  </>
                )}
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setSelectedIds([])}
                className="h-7 text-xs text-muted-foreground hover:text-foreground rounded-lg"
              >
                <X className="h-3 w-3 mr-1" /> Batal Pilih
              </Button>
            </div>
          )}

          {isTrashView ? (
            <TrashPanel
              entries={trashedEntries}
              isLoading={isLoadingTrash}
              restoringEntryId={restoringEntryId}
              purgingEntryId={purgingEntryId}
              onRestore={handleRestoreEntry}
              onPermanentlyDelete={handlePermanentlyDeleteEntry}
              canDelete={canDeleteEntry}
              restoreWindowDays={TRASH_RESTORE_WINDOW_DAYS}
              relationLabels={relationLabelsMap}
            />
          ) : isServerSearching || searchQuery.trim() !== debouncedSearch ? (
            <p role="status" className="py-6 text-center text-sm text-muted-foreground">Memuat entri…</p>
          ) : searchError ? (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 p-4">
              <p className="text-sm text-destructive">{searchError}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setSearchAttempt(value => value + 1)}>
                Coba lagi
              </Button>
            </div>
          ) : (
          <>
          {/* Conditional View: Kanban Board vs Table vs Calendar */}
          {viewMode === "kanban" ? (
            <div className="pt-1 animate-in fade-in duration-200">
              <ContentKanbanBoard
                entries={filteredEntries}
                tenantSlug={tenantSlug}
                contentTypeSlug={contentTypeSlug}
                userRole={userRole}
                customPermissions={customPermissions}
                navBasePath={navBasePath}
                relationLabels={relationLabelsMap}
                visibleStatuses={statusFilter.length === CONTENT_STATUSES.length ? undefined : statusFilter}
                onStatusChange={() => router.refresh()}
                onDeleteEntry={() => router.refresh()}
              />
            </div>
          ) : viewMode === "calendar" ? (
            <div className="pt-1 animate-in fade-in duration-200">
              <ContentCalendarView
                entries={filteredEntries}
                tenantSlug={tenantSlug}
                contentTypeSlug={contentTypeSlug}
                navBasePath={navBasePath}
                relationLabels={relationLabelsMap}
                fields={eligibleFields}
              />
            </div>
          ) : (
          <Card className="rounded-2xl border-border/80 shadow-xs overflow-hidden bg-card animate-in fade-in duration-200">
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/20 border-b border-border/60">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[40px] pl-5">
                      <button
                        type="button"
                        aria-label="Pilih semua entri"
                        onClick={handleToggleSelectAll}
                        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded cursor-pointer flex items-center justify-center"
                      >
                        {selectedIds.length === filteredEntries.length && filteredEntries.length > 0 ? (
                          <CheckSquare className="h-4 w-4 text-primary" />
                        ) : (
                          <Square className="h-4 w-4 text-muted-foreground" />
                        )}
                      </button>
                    </TableHead>

                    {/* Dynamic Visible Columns Header */}
                    {visibleColumns.map((colKey) => (
                      <TableHead key={colKey} className="font-bold text-[10px] uppercase tracking-wider text-muted-foreground py-3 whitespace-nowrap">
                        {getColumnHeader(colKey)}
                      </TableHead>
                    ))}

                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-muted-foreground text-center py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("status")}
                        className="inline-flex items-center gap-1 cursor-pointer hover:text-foreground"
                      >
                        Status
                        {sortBy === "status" ? (
                          sortOrder === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40" />
                        )}
                      </button>
                    </TableHead>
                    <TableHead className="font-bold text-[10px] uppercase tracking-wider text-muted-foreground py-3">
                      <button
                        type="button"
                        onClick={() => toggleSort("updatedAt")}
                        className="inline-flex items-center gap-1 cursor-pointer hover:text-foreground"
                      >
                        Terakhir Diubah
                        {sortBy === "updatedAt" ? (
                          sortOrder === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40" />
                        )}
                      </button>
                    </TableHead>
                    <TableHead className="text-right pr-5 font-bold text-[10px] uppercase tracking-wider text-muted-foreground py-3">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEntries.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={visibleColumns.length + 4} className="text-center py-20 text-muted-foreground">
                        <div className="flex flex-col items-center gap-2">
                          <div className="w-12 h-12 rounded-2xl bg-muted/40 flex items-center justify-center border border-border/60">
                            <Search className="h-5 w-5 text-muted-foreground" />
                          </div>
                          <p className="font-bold text-xs text-foreground mt-1">Tidak ada entri data yang cocok</p>
                          <p className="text-[11px] text-muted-foreground">
                            {searchQuery ? `Tidak ada hasil untuk kata kunci "${searchQuery}" pada filter ${searchOptions.find(o => o.value === searchTargetField)?.label}.` : "Belum ada entri konten yang tersedia."}
                          </p>
                          <Button 
                            variant="link" 
                            size="sm" 
                            className="text-primary text-xs font-bold mt-1" 
                            onClick={() => {
                              setSearchQuery("")
                              setSearchTargetField("all")
                              setStatusFilter([...CONTENT_STATUSES])
                              setAuthorFilter("")
                              setDateFrom("")
                              setDateTo("")
                            }}
                          >
                            Reset Semua Filter
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredEntries.map((entry) => {
                      const data = entry.data || {}
                      const statusCfg = STATUS_CONFIG[entry.status] || STATUS_CONFIG.DRAFT
                      const StatusIcon = statusCfg.icon
                      
                      return (
                        <TableRow 
                          key={entry.id} 
                          className={cn(
                            "group hover:bg-muted/20 transition-colors border-b border-border/60 last:border-b-0",
                            selectedIds.includes(entry.id) && "bg-muted/30"
                          )}
                        >
                          <TableCell className="pl-5">
                            <button
                              type="button"
                              aria-label={`Pilih entri ${extractEntryLabel(data, entry.id)}`}
                              onClick={() => handleToggleSelect(entry.id)}
                              className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded cursor-pointer flex items-center justify-center"
                            >
                              {selectedIds.includes(entry.id) ? (
                                <CheckSquare className="h-4 w-4 text-primary" />
                              ) : (
                                <Square className="h-4 w-4 text-muted-foreground opacity-60 group-hover:opacity-100" />
                              )}
                            </button>
                          </TableCell>
                          
                          {/* Dynamic Cells Rendering */}
                          {visibleColumns.map((colKey) => {
                            // 1. Optional System Columns
                            if (colKey === SYSTEM_COLUMN_KEYS.LOCALE) {
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  <Badge variant="outline" className="text-[10px] font-mono uppercase rounded-md px-1.5 py-0.5">
                                    {entry.locale || "id"}
                                  </Badge>
                                </TableCell>
                              )
                            }
                            if (
                              colKey === SYSTEM_COLUMN_KEYS.CREATED_AT ||
                              colKey === SYSTEM_COLUMN_KEYS.PUBLISHED_AT ||
                              colKey === SYSTEM_COLUMN_KEYS.SCHEDULED_AT
                            ) {
                              const rawDate =
                                colKey === SYSTEM_COLUMN_KEYS.CREATED_AT
                                  ? entry.createdAt
                                  : colKey === SYSTEM_COLUMN_KEYS.PUBLISHED_AT
                                    ? entry.publishedAt
                                    : entry.scheduledAt
                              return (
                                <TableCell key={colKey} className="py-3 text-xs text-muted-foreground whitespace-nowrap" suppressHydrationWarning>
                                  {rawDate ? formatCellTextValue(String(rawDate), "datetime") : "-"}
                                </TableCell>
                              )
                            }
                            if (colKey === SYSTEM_COLUMN_KEYS.ID) {
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  <div className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                                    <span title={entry.id}>{entry.id.substring(0, 10)}…</span>
                                    <button
                                      type="button"
                                      aria-label="Salin ID entri"
                                      onClick={() => {
                                        copyToClipboard(entry.id)
                                        toast({ title: "ID Entri Disalin" })
                                      }}
                                      className="p-0.5 rounded hover:bg-muted hover:text-foreground cursor-pointer"
                                    >
                                      <Copy className="h-3 w-3" />
                                    </button>
                                  </div>
                                </TableCell>
                              )
                            }

                            // 2. Nested Relation Sub-Field (e.g. "category.slug" or "author.email")
                            if (colKey.includes(".")) {
                              const [relSlug, subSlug] = colKey.split(".")
                              const relField = contentType?.fields.find((f: any) => f.slug === relSlug)
                              const targetKey =
                                relField?.options?.targetModel === "member"
                                  ? "__member__"
                                  : resolveRelationTargetSlug(relField)
                              const relSchema = targetKey ? relatedSchemas[targetKey] : null
                              const subFieldDef = relSchema?.fields?.find((f: any) => f.slug === subSlug)

                              const relRaw = data[relSlug]
                              const rawList = Array.isArray(relRaw) ? relRaw : relRaw ? [relRaw] : []
                              const ids = rawList
                                .map((item: unknown) =>
                                  typeof item === "string"
                                    ? item
                                    : item && typeof item === "object" && "id" in item
                                      ? String((item as any).id)
                                      : "",
                                )
                                .filter(Boolean)

                              if (ids.length === 0) {
                                return (
                                  <TableCell key={colKey} className="py-3 text-xs text-muted-foreground">
                                    -
                                  </TableCell>
                                )
                              }

                              const formattedValues = ids
                                .map((id: string) => {
                                  const relData = relationLabelsMap[id]?.data
                                  const subVal = relData ? relData[subSlug] : undefined
                                  return formatCellTextValue(subVal, subFieldDef?.type, subFieldDef?.options, relationLabelsMap)
                                })
                                .filter((v) => v && v !== "-")

                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  {formattedValues.length === 0 ? (
                                    <span className="text-muted-foreground">-</span>
                                  ) : formattedValues.length === 1 ? (
                                    <span className="font-medium text-foreground truncate max-w-[240px] block" title={formattedValues[0]}>
                                      {formattedValues[0]}
                                    </span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1 max-w-[240px]">
                                      {formattedValues.map((v, i) => (
                                        <Badge key={i} variant="outline" className="text-[11px] font-medium rounded-md px-1.5 py-0">
                                          {v}
                                        </Badge>
                                      ))}
                                    </div>
                                  )}
                                </TableCell>
                              )
                            }

                            // 3. Primary Field Column (clean data per field type, no forced ID subtitle)
                            const field = contentType?.fields.find((f: any) => f.slug === colKey)
                            const val = data[colKey]
                            const fieldType = (field?.type || "").toLowerCase()
                            const isFile = fieldType === "file"
                            const isMedia = ["media", "image", "mediamultiple", "media_multiple", "gallery", "picture"].includes(fieldType)
                            const isRelation =
                              fieldType === "relation" ||
                              !!field?.relationSlug ||
                              (typeof val === "string" && !!relationLabelsMap[val])

                            if (isFile) {
                              const rawFirst = Array.isArray(val) ? val[0] : val
                              const fileUrl =
                                typeof rawFirst === "string"
                                  ? rawFirst
                                  : rawFirst && typeof rawFirst === "object" && "url" in rawFirst
                                    ? String((rawFirst as any).url || "")
                                    : ""
                              const fileName =
                                rawFirst && typeof rawFirst === "object" && typeof (rawFirst as any).name === "string"
                                  ? (rawFirst as any).name
                                  : fileUrl
                                    ? decodeURIComponent(fileUrl.split("/").pop()?.split("?")[0] || "Berkas")
                                    : ""
                              const extraCount = Array.isArray(val) && val.length > 1 ? val.length - 1 : 0
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  {fileName ? (
                                    <div className="inline-flex items-center gap-1.5 max-w-[220px] rounded-lg border border-border/70 bg-muted/30 px-2 py-1">
                                      <FileText className="h-3.5 w-3.5 text-primary shrink-0" />
                                      <span className="truncate font-medium text-foreground" title={fileName}>
                                        {fileName}
                                      </span>
                                      {extraCount > 0 && (
                                        <span className="text-[10px] font-bold text-muted-foreground shrink-0">+{extraCount}</span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground">-</span>
                                  )}
                                </TableCell>
                              )
                            }

                            if (isMedia) {
                              const rawList = Array.isArray(val) ? val : val ? [val] : []
                              const rawFirst = rawList[0]
                              const rawUrl =
                                typeof rawFirst === "string"
                                  ? rawFirst
                                  : rawFirst && typeof rawFirst === "object" && "url" in rawFirst
                                    ? (rawFirst as { url?: unknown }).url
                                    : undefined
                              const safeImg = safeHrefOrUndefined(rawUrl)
                              const extraCount = rawList.length > 1 ? rawList.length - 1 : 0
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  <div className="inline-flex items-center gap-1.5">
                                    <div className="w-10 h-10 rounded-xl bg-muted/40 flex items-center justify-center overflow-hidden border border-border/80 shrink-0">
                                      {safeImg ? (
                                        <img
                                          src={safeImg}
                                          alt=""
                                          className="w-full h-full object-cover"
                                          onError={(e) => {
                                            ;(e.target as HTMLImageElement).style.display = "none"
                                          }}
                                        />
                                      ) : (
                                        <ImageIcon className="h-4 w-4 text-muted-foreground/30" />
                                      )}
                                    </div>
                                    {extraCount > 0 && (
                                      <Badge variant="secondary" className="text-[10px] font-bold px-1.5 py-0 rounded-md">
                                        +{extraCount}
                                      </Badge>
                                    )}
                                  </div>
                                </TableCell>
                              )
                            }

                            if (isRelation) {
                              const rawList = Array.isArray(val) ? val : val ? [val] : []
                              const ids = rawList
                                .map((item: unknown) =>
                                  typeof item === "string"
                                    ? item
                                    : item && typeof item === "object" && "id" in item
                                      ? String((item as any).id)
                                      : "",
                                )
                                .filter(Boolean)
                              if (ids.length === 0) {
                                return (
                                  <TableCell key={colKey} className="py-3 text-xs text-muted-foreground">
                                    -
                                  </TableCell>
                                )
                              }
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  <div className="flex flex-wrap gap-1.5 max-w-[260px]">
                                    {ids.map((id: string, idx: number) => {
                                      const item = relationLabelsMap[id]
                                      const isMissing = !item
                                      const isDeleted = item?.label?.includes("(Terhapus)")
                                      const label = item?.label || "Data tidak ditemukan"
                                      const sub = item?.subtitle

                                      return (
                                        <Badge
                                          key={`${id}-${idx}`}
                                          variant="secondary"
                                          title={isMissing ? "Data relasi tidak ditemukan atau telah dihapus" : label}
                                          className={cn(
                                            "text-xs font-semibold py-0.5 px-2.5 border inline-flex items-center gap-1 rounded-lg shadow-2xs",
                                            isMissing || isDeleted
                                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25"
                                              : "bg-muted/50 hover:bg-muted/80 border-border/80 text-foreground",
                                          )}
                                        >
                                          <span className="truncate max-w-[180px]">{label}</span>
                                          {sub && (
                                            <span className="text-[10px] text-muted-foreground font-normal ml-0.5 opacity-80 truncate max-w-[100px]">
                                              • {sub}
                                            </span>
                                          )}
                                        </Badge>
                                      )
                                    })}
                                  </div>
                                </TableCell>
                              )
                            }

                            if (fieldType === "boolean" || typeof val === "boolean") {
                              const hasBool = val !== undefined && val !== null && val !== ""
                              const isTrue = val === true || val === "true"
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  {!hasBool ? (
                                    <span className="text-muted-foreground">-</span>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        "text-[11px] font-bold rounded-full px-2.5 py-0.5",
                                        isTrue
                                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"
                                          : "bg-muted text-muted-foreground border-border/80",
                                      )}
                                    >
                                      {isTrue ? "Ya" : "Tidak"}
                                    </Badge>
                                  )}
                                </TableCell>
                              )
                            }

                            if (fieldType === "rating") {
                              const num = Number(val)
                              const hasRating = val !== undefined && val !== null && val !== "" && !Number.isNaN(num)
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  {hasRating ? (
                                    <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-foreground">
                                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                                      {formatCellTextValue(val, "rating", field?.options)}
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground">-</span>
                                  )}
                                </TableCell>
                              )
                            }

                            if (fieldType === "color") {
                              const colorStr = typeof val === "string" ? val.trim() : ""
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  {colorStr ? (
                                    <span className="inline-flex items-center gap-2 font-mono text-[11px] text-foreground">
                                      <span
                                        className="h-4 w-4 rounded-md border border-border shrink-0 shadow-2xs"
                                        style={{ backgroundColor: colorStr }}
                                      />
                                      {colorStr}
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground">-</span>
                                  )}
                                </TableCell>
                              )
                            }

                            if (fieldType === "select") {
                              const label = resolveSelectLabel(val, field?.options)
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  {label !== "-" ? (
                                    <Badge variant="outline" className="text-[11px] font-medium rounded-lg px-2 py-0.5 bg-muted/30">
                                      {label}
                                    </Badge>
                                  ) : (
                                    <span className="text-muted-foreground">-</span>
                                  )}
                                </TableCell>
                              )
                            }

                            if (fieldType === "multiselect" || fieldType === "tags") {
                              const rawItems = Array.isArray(val)
                                ? val
                                : typeof val === "string"
                                  ? val.split(",").map((s) => s.trim()).filter(Boolean)
                                  : []
                              const displayItems = rawItems
                                .map((item) =>
                                  fieldType === "multiselect"
                                    ? resolveSelectLabel(item, field?.options)
                                    : String(item),
                                )
                                .filter((s) => s && s !== "-")
                              return (
                                <TableCell key={colKey} className="py-3 text-xs">
                                  {displayItems.length === 0 ? (
                                    <span className="text-muted-foreground">-</span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1 max-w-[240px]">
                                      {displayItems.slice(0, 3).map((item, idx) => (
                                        <Badge key={idx} variant="secondary" className="text-[11px] font-medium rounded-md px-1.5 py-0">
                                          {item}
                                        </Badge>
                                      ))}
                                      {displayItems.length > 3 && (
                                        <Badge variant="outline" className="text-[10px] font-bold rounded-md px-1.5 py-0">
                                          +{displayItems.length - 3}
                                        </Badge>
                                      )}
                                    </div>
                                  )}
                                </TableCell>
                              )
                            }

                            const formatted = formatCellTextValue(val, field?.type, field?.options, relationLabelsMap)
                            const isNumeric = ["currency", "percent", "number", "integer", "decimal", "float", "biginteger"].includes(fieldType)
                            return (
                              <TableCell key={colKey} className="py-3 text-xs">
                                <span
                                  className={cn(
                                    "font-semibold text-foreground truncate max-w-[240px] block",
                                    isNumeric && "tabular-nums whitespace-nowrap",
                                    formatted === "-" && "font-normal text-muted-foreground",
                                  )}
                                  title={formatted !== "-" ? formatted : undefined}
                                >
                                  {formatted}
                                </span>
                              </TableCell>
                            )
                          })}

                          {/* Status Badge with Quick Workflow Switcher */}
                          <TableCell className="text-center py-3">
                            {(() => {
                              const nextStatuses = isWorkflowStatus(entry.status) 
                                ? allowedUserTransitions(entry.status as WorkflowStatus, userRole, customPermissions)
                                : []

                              if (nextStatuses.length === 0) {
                                return (
                                  <Badge variant="outline" className={cn("text-[10px] font-bold px-2.5 py-0.5 rounded-full border shadow-none", statusCfg.color)}>
                                    <StatusIcon className="h-3 w-3 mr-1" />
                                    {statusCfg.label}
                                  </Badge>
                                )
                              }

                              return (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <button 
                                      className={cn(
                                        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all cursor-pointer shadow-2xs hover:opacity-80",
                                        statusCfg.color
                                      )}
                                      title="Klik untuk mengubah status workflow"
                                    >
                                      <StatusIcon className="h-3 w-3" />
                                      {statusCfg.label}
                                      <ChevronDown className="h-2.5 w-2.5 opacity-60 ml-0.5" />
                                    </button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="center" className="w-44 rounded-xl border-border bg-card shadow-lg p-1">
                                    <DropdownMenuLabel className="text-[10px] uppercase font-bold text-muted-foreground px-2 py-1">
                                      Transisi Status
                                    </DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    {nextStatuses.map((st) => {
                                      const cfg = STATUS_CONFIG[st] || STATUS_CONFIG.DRAFT
                                      const Icon = cfg.icon
                                      return (
                                        <DropdownMenuItem 
                                          key={st}
                                          onClick={() => handleStatusChange(entry.id, st)}
                                          className="text-xs font-bold py-1.5 rounded-lg cursor-pointer"
                                        >
                                          <Icon className="mr-2 h-3.5 w-3.5" />
                                          {cfg.label}
                                        </DropdownMenuItem>
                                      )
                                    })}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              )
                            })()}
                          </TableCell>

                          {/* Timestamp */}
                          <TableCell className="py-3">
                            <div className="flex flex-col text-xs" suppressHydrationWarning>
                              <span className="font-semibold text-foreground" suppressHydrationWarning>
                                {new Date(entry.updatedAt).toLocaleDateString('id-ID')}
                              </span>
                              <span className="text-[10px] text-muted-foreground" suppressHydrationWarning>
                                {new Date(entry.updatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                          </TableCell>

                          {/* Actions */}
                          <TableCell className="text-right pr-5 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {hasDocxTemplate && (
                                <Button 
                                  variant="outline" 
                                  size="sm" 
                                  className="h-8 px-2.5 rounded-xl border-primary/30 bg-primary/5 hover:bg-primary/10 text-primary text-xs font-bold gap-1.5 shadow-2xs transition-all"
                                  onClick={() => handleDownloadDocx(entry.id, entry.data?.nama || entry.data?.nama_pemohon || entry.data?.title || entry.data?.judul || entry.data?.nomor_surat)}
                                  disabled={downloadingDocxId === entry.id}
                                  title="Download Surat Word (.docx) dengan data terisi"
                                >
                                  {downloadingDocxId === entry.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <FileDown className="h-3.5 w-3.5" />
                                  )}
                                  <span className="hidden md:inline">Download Surat</span>
                                </Button>
                              )}

                              <Button 
                                variant="ghost" 
                                size="icon" 
                                aria-label="Edit entri"
                                className="h-8 w-8 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground"
                                onClick={() => router.push(`${navBasePath}/content/${contentTypeSlug}/edit/${entry.id}`)}
                                title="Edit Entri"
                              >
                                <Edit className="h-3.5 w-3.5" />
                              </Button>

                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" aria-label="Menu aksi entri" className="h-8 w-8 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground">
                                    <MoreHorizontal className="h-3.5 w-3.5" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-44 rounded-xl border-border bg-card shadow-lg p-1">
                                  {hasDocxTemplate && (
                                    <DropdownMenuItem 
                                      className="text-xs font-bold text-primary focus:text-primary rounded-lg cursor-pointer gap-2 py-1.5"
                                      onClick={() => handleDownloadDocx(entry.id, entry.data?.nama || entry.data?.nama_pemohon || entry.data?.title || entry.data?.judul || entry.data?.nomor_surat)}
                                    >
                                      <FileDown className="h-3.5 w-3.5" /> Download Surat (.docx)
                                    </DropdownMenuItem>
                                  )}

                                  <DropdownMenuItem
                                    className="text-xs font-medium rounded-lg cursor-pointer gap-2 py-1.5"
                                    onClick={() =>
                                      window.open(
                                        `/dashboard/${encodeURIComponent(tenantSlug)}/cms/preview/entry/${encodeURIComponent(entry.id)}`,
                                        "_blank",
                                        "noopener,noreferrer",
                                      )
                                    }
                                  >
                                    <Eye className="h-3.5 w-3.5 text-primary" /> Pratinjau
                                  </DropdownMenuItem>

                                  <DropdownMenuItem
                                    className="text-xs font-medium rounded-lg cursor-pointer gap-2 py-1.5"
                                    onClick={() => {
                                      copyToClipboard(JSON.stringify(entry.data, null, 2))
                                      toast({ title: "JSON Disalin ke Clipboard" })
                                    }}
                                  >
                                    <Download className="h-3.5 w-3.5" /> Salin JSON
                                  </DropdownMenuItem>

                                  {canCreateEntry && (
                                    <DropdownMenuItem
                                      className="text-xs font-medium rounded-lg cursor-pointer gap-2 py-1.5"
                                      disabled={duplicatingEntryId === entry.id}
                                      onClick={() => handleDuplicateEntry(entry.id)}
                                    >
                                      {duplicatingEntryId === entry.id ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                      )}
                                      Duplikat Entri
                                    </DropdownMenuItem>
                                  )}

                                  {canDeleteEntry && (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem 
                                        className="text-red-600 focus:text-red-700 font-bold text-xs rounded-lg hover:bg-red-500/10 cursor-pointer gap-2 py-1.5" 
                                        onClick={() => handleDeleteEntry(entry.id)}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" /> Hapus Entri
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          )}

          {hasMoreEntries && (
            <div className="flex justify-center pt-4">
              <Button
                variant="outline"
                onClick={handleLoadMoreEntries}
                disabled={isLoadingMore || isServerSearching || searchQuery.trim() !== debouncedSearch}
                className="h-9 text-xs font-bold rounded-xl gap-1.5"
              >
                {isLoadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Muat Lebih Banyak ({entries.length} dimuat)
              </Button>
            </div>
          )}
          </>
          )}

        </div>
      </div>
    </div>
  )
}

function TrashPanel({
  entries,
  isLoading,
  restoringEntryId,
  purgingEntryId,
  onRestore,
  onPermanentlyDelete,
  canDelete,
  restoreWindowDays,
  relationLabels = {},
}: {
  entries: any[]
  isLoading: boolean
  restoringEntryId: string | null
  purgingEntryId: string | null
  onRestore: (id: string) => void
  onPermanentlyDelete: (id: string) => void
  canDelete: boolean
  restoreWindowDays: number
  relationLabels?: Record<string, RelationLabelItem>
}) {
  const [trashSearch, setTrashSearch] = useState("")
  const visibleTrash = useMemo(() => {
    const q = trashSearch.trim().toLowerCase()
    if (!q) return entries
    return entries.filter((entry) =>
      extractEntryLabel(entry.data, entry.id, { relationLabels }).toLowerCase().includes(q),
    )
  }, [entries, trashSearch, relationLabels])

  return (
    <Card className="rounded-2xl border-border/80 shadow-xs overflow-hidden bg-card animate-in fade-in duration-200">
      <div className="px-4 py-3 border-b border-border/60 bg-amber-500/5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          Entri di sini otomatis dihapus permanen setelah <span className="font-bold text-foreground">{restoreWindowDays} hari</span>. Pulihkan sebelum itu jika masih dibutuhkan.
        </p>
        {entries.length > 0 && (
          <div className="relative w-full sm:w-60">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              aria-label="Cari entri di sampah"
              placeholder="Cari entri terhapus..."
              value={trashSearch}
              onChange={(e) => setTrashSearch(e.target.value)}
              className="pl-8 h-8 text-xs rounded-lg bg-background"
            />
          </div>
        )}
      </div>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : entries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-muted-foreground">
            <div className="w-12 h-12 rounded-2xl bg-muted/40 flex items-center justify-center border border-border/60">
              <Trash2 className="h-5 w-5 text-muted-foreground" />
            </div>
            <p className="font-bold text-xs text-foreground mt-1">Sampah kosong</p>
            <p className="text-[11px] text-muted-foreground">Entri yang dihapus akan muncul di sini.</p>
          </div>
        ) : visibleTrash.length === 0 ? (
          <p className="py-12 text-center text-xs text-muted-foreground">
            Tidak ada entri terhapus yang cocok dengan &quot;{trashSearch}&quot;.
          </p>
        ) : (
          <Table>
            <TableHeader className="bg-muted/20 border-b border-border/60">
              <TableRow className="hover:bg-transparent">
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-muted-foreground py-3 pl-5">Entri</TableHead>
                <TableHead className="font-bold text-[10px] uppercase tracking-wider text-muted-foreground py-3">Dihapus Pada</TableHead>
                <TableHead className="text-right pr-5 font-bold text-[10px] uppercase tracking-wider text-muted-foreground py-3">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleTrash.map((entry) => (
                <TableRow key={entry.id} className="hover:bg-muted/20 transition-colors border-b border-border/60 last:border-b-0">
                  <TableCell className="pl-5 py-3 text-xs font-semibold text-foreground">
                    {extractEntryLabel(entry.data, entry.id, { relationLabels })}
                  </TableCell>
                  <TableCell className="py-3 text-xs text-muted-foreground" suppressHydrationWarning>
                    {entry.deletedAt ? new Date(entry.deletedAt).toLocaleString('id-ID') : "-"}
                  </TableCell>
                  <TableCell className="text-right pr-5 py-3">
                    {canDelete ? (
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 rounded-xl text-xs font-bold gap-1.5"
                          disabled={restoringEntryId === entry.id}
                          onClick={() => onRestore(entry.id)}
                        >
                          {restoringEntryId === entry.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                          Pulihkan
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2.5 rounded-xl text-red-600 hover:bg-red-500/10 hover:text-red-700 text-xs font-bold gap-1.5"
                          disabled={purgingEntryId === entry.id}
                          onClick={() => onPermanentlyDelete(entry.id)}
                        >
                          {purgingEntryId === entry.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                          Hapus Permanen
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">Hanya baca</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
