import { isStudioFieldEnabled } from "@/lib/field-visibility"
import { extractEntryLabel, type RelationLabelItem } from "@/lib/relation-labels"
import { normalizeSelectOptions } from "@/lib/select-options"

export const SYSTEM_COLUMN_KEYS = {
  LOCALE: "__locale",
  CREATED_AT: "__createdAt",
  PUBLISHED_AT: "__publishedAt",
  SCHEDULED_AT: "__scheduledAt",
  ID: "__id",
} as const

export interface SystemColumnMeta {
  key: string
  label: string
  typeLabel: string
}

export const SYSTEM_COLUMNS: SystemColumnMeta[] = [
  { key: SYSTEM_COLUMN_KEYS.LOCALE, label: "Bahasa (Locale)", typeLabel: "Sistem" },
  { key: SYSTEM_COLUMN_KEYS.CREATED_AT, label: "Tanggal Dibuat", typeLabel: "Tanggal" },
  { key: SYSTEM_COLUMN_KEYS.PUBLISHED_AT, label: "Tanggal Terbit", typeLabel: "Tanggal" },
  { key: SYSTEM_COLUMN_KEYS.SCHEDULED_AT, label: "Jadwal Terbit", typeLabel: "Tanggal" },
  { key: SYSTEM_COLUMN_KEYS.ID, label: "ID Entri (Teknis)", typeLabel: "ID" },
]

export const SYSTEM_COLUMN_LABEL_MAP: Record<string, string> = Object.fromEntries(
  SYSTEM_COLUMNS.map((c) => [c.key, c.label]),
)

export const FIELD_TYPE_LABEL_ID: Record<string, string> = {
  text: "Teks",
  textarea: "Teks Panjang",
  richText: "Teks Kaya",
  markdown: "Markdown",
  slug: "Slug URL",
  uid: "Kode Unik",
  number: "Angka",
  integer: "Bilangan Bulat",
  decimal: "Desimal",
  float: "Desimal",
  biginteger: "Angka Besar",
  currency: "Mata Uang",
  percent: "Persentase",
  boolean: "Ya / Tidak",
  date: "Tanggal",
  datetime: "Tanggal & Waktu",
  timestamp: "Waktu",
  time: "Jam",
  dateRange: "Rentang Tanggal",
  select: "Pilihan",
  multiselect: "Multi Pilihan",
  tags: "Tag",
  email: "Email",
  phone: "Telepon",
  url: "Tautan URL",
  media: "Gambar",
  image: "Gambar",
  mediaMultiple: "Galeri Media",
  media_multiple: "Galeri Media",
  file: "Berkas",
  relation: "Relasi",
  component: "Komponen",
  repeater: "Blok Konten",
  dynamicZone: "Blok Konten",
  dynamic_zone: "Blok Konten",
  rating: "Rating",
  color: "Warna",
  icon: "Ikon",
  location: "Lokasi",
  button: "Tombol",
  seo: "SEO",
  code: "Kode",
  json: "JSON",
  document_template: "Templat Surat",
}

export function getFieldTypeLabel(type?: string | null): string {
  if (!type) return "Teks"
  return FIELD_TYPE_LABEL_ID[type] || FIELD_TYPE_LABEL_ID[type.toLowerCase()] || type
}

/**
 * Only non-password, CMS-visible fields are eligible for CMS table columns and ColumnSettingsModal.
 */
export function isFieldTableEligible(field: any): boolean {
  if (!field || !field.slug) return false
  const t = String(field.type || "").toLowerCase()
  if (t === "password") return false
  if (!isStudioFieldEnabled(field)) return false
  return true
}

const UNSUITABLE_DEFAULT_TYPES = new Set([
  "password",
  "seo",
  "json",
  "code",
  "richtext",
  "markdown",
  "textarea",
  "longtext",
  "component",
  "repeater",
  "dynamiczone",
  "dynamic_zone",
  "document_template",
  "location",
])

const TITLE_SLUG_RE =
  /^(name|nama|title|judul|headline|heading|customer[-_]?name|full[-_]?name|subject|label|perihal|nomor[-_]?surat|product[-_]?name)/i

/**
 * Selects up to `maxColumns` clean, human-readable default table columns.
 * Never includes `id` / `__id` by default, skips hidden/password/noisy rich-text/JSON fields,
 * and prioritizes primary title, thumbnail media, relations, and compact structured data.
 */
export function selectDefaultColumns(fields: any[], maxColumns = 5): string[] {
  const eligible = (fields || []).filter(isFieldTableEligible)
  if (eligible.length === 0) return []

  const scored = eligible.map((field, index) => {
    const slug = String(field.slug)
    const type = String(field.type || "").toLowerCase()
    let priority = 50

    if (type === "text" && TITLE_SLUG_RE.test(slug)) {
      priority = 1
    } else if (type === "text" && index <= 2) {
      priority = 5
    } else if (type === "media" || type === "image") {
      priority = 10
    } else if (type === "relation" || field.relationSlug) {
      priority = 15
    } else if (["currency", "select", "boolean", "rating", "date", "datetime", "percent"].includes(type)) {
      priority = 20
    } else if (["number", "integer", "decimal", "float", "email", "phone", "tags", "multiselect"].includes(type)) {
      priority = 25
    } else if (type === "slug" || type === "uid") {
      priority = 40
    } else if (type === "mediamultiple" || type === "media_multiple" || type === "file") {
      priority = 45
    } else if (UNSUITABLE_DEFAULT_TYPES.has(type)) {
      priority = 90
    }

    return { slug, priority, index, unsuitable: UNSUITABLE_DEFAULT_TYPES.has(type) }
  })

  const cleanCandidates = scored.filter((item) => !item.unsuitable)
  const pool = cleanCandidates.length > 0 ? cleanCandidates : scored

  // Sort by priority, keeping schema order within same priority,
  // but avoid picking `slug` if we already have >= 4 more informative columns.
  const sorted = [...pool].sort((a, b) => a.priority - b.priority || a.index - b.index)
  const nonSlug = sorted.filter((s) => s.priority !== 40)
  const chosen = (nonSlug.length >= Math.min(3, maxColumns) ? nonSlug : sorted).slice(0, maxColumns)

  // Present primary title first, then thumbnail (if chosen), then remaining in natural schema order
  const primaryTitle = chosen.find((c) => c.priority === 1 || c.priority === 5)
  const primaryMedia = chosen.find((c) => c.priority === 10)
  const ordered: string[] = []
  if (primaryTitle) ordered.push(primaryTitle.slug)
  if (primaryMedia && !ordered.includes(primaryMedia.slug)) ordered.push(primaryMedia.slug)
  for (const item of chosen.sort((a, b) => a.index - b.index)) {
    if (!ordered.includes(item.slug)) ordered.push(item.slug)
  }

  return ordered
}

/**
 * Intersects saved column keys from localStorage with currently valid keys,
 * stripping deleted/renamed ghost columns and legacy bare `"id"` fallback keys.
 */
export function sanitizeVisibleColumns(
  savedKeys: unknown,
  validKeys: Set<string>,
  defaultKeys: string[],
): string[] {
  if (!Array.isArray(savedKeys) || savedKeys.length === 0) return defaultKeys
  const seen = new Set<string>()
  const cleaned: string[] = []
  for (const raw of savedKeys) {
    if (typeof raw !== "string") continue
    if (raw === "id" && !validKeys.has("id")) continue
    if (!validKeys.has(raw) || seen.has(raw)) continue
    seen.add(raw)
    cleaned.push(raw)
  }
  return cleaned.length > 0 ? cleaned : defaultKeys
}

function stripHtmlTags(html: string): string {
  return html.replace(/<[^>]*>?/gm, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
}

function parseFieldOptions(raw: unknown): Record<string, any> {
  if (!raw) return {}
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return {}
    }
  }
  return typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, any>) : {}
}

export function resolveSelectLabel(val: unknown, fieldOptions?: unknown): string {
  const rawStr = String(val ?? "")
  if (!rawStr) return "-"
  const opts = parseFieldOptions(fieldOptions)
  const normalized = normalizeSelectOptions(opts.choices || opts.options || fieldOptions)
  const matched = normalized.find((o) => o.value === rawStr)
  return matched ? matched.label : rawStr
}

/**
 * Formats any field value into a clean human-readable string (for table cells,
 * nested relation sub-fields, and flat CSV exports — never `[object Object]` or raw `_uid` JSON).
 */
export function formatCellTextValue(
  val: unknown,
  fieldType?: string,
  fieldOptions?: unknown,
  relationLabels?: Record<string, RelationLabelItem>,
): string {
  if (val === undefined || val === null || val === "") return "-"
  const type = String(fieldType || "").toLowerCase()
  const opts = parseFieldOptions(fieldOptions)

  if (type === "relation") {
    const ids = Array.isArray(val) ? val : [val]
    const labels = ids
      .map((item) => {
        const id = typeof item === "string" ? item : item && typeof item === "object" && "id" in item ? String((item as any).id) : ""
        if (!id) return ""
        return relationLabels?.[id]?.label || "Data tidak ditemukan"
      })
      .filter(Boolean)
    return labels.length > 0 ? labels.join(", ") : "-"
  }

  if (type === "boolean" || typeof val === "boolean") {
    return val === true || val === "true" ? "Ya" : "Tidak"
  }

  if (type === "currency") {
    const num = Number(val)
    if (!Number.isNaN(num)) {
      const currency = typeof opts.currency === "string" && opts.currency.trim() ? opts.currency.trim() : "IDR"
      try {
        return new Intl.NumberFormat("id-ID", {
          style: "currency",
          currency,
          maximumFractionDigits: currency === "IDR" ? 0 : 2,
        }).format(num)
      } catch {
        return `Rp ${num.toLocaleString("id-ID")}`
      }
    }
  }

  if (type === "percent") {
    const num = Number(val)
    if (!Number.isNaN(num)) return `${num}%`
  }

  if (type === "rating") {
    const num = Number(val)
    const max = typeof opts.maxRating === "number" ? opts.maxRating : 5
    if (!Number.isNaN(num)) return `${num}/${max}`
  }

  if (type === "date" && typeof val === "string") {
    const parsed = new Date(val)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })
    }
  }

  if ((type === "datetime" || type === "timestamp") && typeof val === "string") {
    const parsed = new Date(val)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    }
  }

  if (type === "select") {
    return resolveSelectLabel(val, fieldOptions)
  }

  if (type === "multiselect") {
    const list = Array.isArray(val) ? val : typeof val === "string" ? val.split(",").map((s) => s.trim()).filter(Boolean) : []
    return list.length > 0 ? list.map((item) => resolveSelectLabel(item, fieldOptions)).join(", ") : "-"
  }

  if (type === "tags") {
    const list = Array.isArray(val) ? val : typeof val === "string" ? val.split(",").map((s) => s.trim()).filter(Boolean) : []
    return list.length > 0 ? list.map((t) => String(t)).join(", ") : "-"
  }

  if (type === "richtext" || type === "markdown") {
    const stripped = stripHtmlTags(String(val))
    return stripped || "-"
  }

  if (typeof val === "number") {
    return val.toLocaleString("id-ID")
  }

  if (Array.isArray(val)) {
    if (val.length === 0) return "-"
    if (val.every((item) => typeof item !== "object" || item === null)) {
      return val.map((item) => String(item)).join(", ")
    }
    // Repeatable component / dynamic zone / media array
    const first = val[0]
    if (first && typeof first === "object") {
      if ("url" in first && typeof (first as any).url === "string") {
        return `${val.length} berkas`
      }
      const firstLabel = extractEntryLabel(first as Record<string, unknown>, "", { relationLabels })
      if (firstLabel && firstLabel !== "Tanpa Judul") {
        return val.length > 1 ? `${firstLabel} (+${val.length - 1})` : firstLabel
      }
    }
    return `${val.length} item`
  }

  if (typeof val === "object" && val !== null) {
    const obj = val as Record<string, unknown>
    if (typeof obj.meta_title === "string" && obj.meta_title.trim()) return obj.meta_title.trim()
    if (typeof obj.meta_description === "string" && obj.meta_description.trim()) return obj.meta_description.trim()
    if (typeof obj.text === "string" && obj.text.trim()) return obj.text.trim()
    if (typeof obj.label === "string" && obj.label.trim()) return obj.label.trim()
    if (typeof obj.number === "string") return `${obj.code || ""} ${obj.number}`.trim() || "-"
    if (typeof obj.from === "string") {
      const fromStr = formatCellTextValue(obj.from, "date")
      const toStr = typeof obj.to === "string" && obj.to ? formatCellTextValue(obj.to, "date") : ""
      return toStr ? `${fromStr} – ${toStr}` : fromStr
    }
    if (typeof obj.lat === "number" && typeof obj.lng === "number") {
      return typeof obj.address === "string" && obj.address.trim()
        ? obj.address.trim()
        : `${obj.lat.toFixed(4)}, ${obj.lng.toFixed(4)}`
    }
    if (typeof obj.code === "string" && typeof obj.language === "string") {
      const snippet = obj.code.trim().split("\n")[0]?.slice(0, 40) || ""
      return snippet ? `[${obj.language}] ${snippet}` : `[${obj.language}]`
    }
    if (typeof obj.url === "string") {
      return obj.url.split("/").pop() || obj.url
    }
    const summary = extractEntryLabel(obj, "", { relationLabels })
    if (summary && summary !== "Tanpa Judul") return summary
    const keyCount = Object.keys(obj).filter((k) => k !== "_uid" && k !== "__component").length
    return keyCount > 0 ? `${keyCount} properti` : "-"
  }

  return String(val)
}
