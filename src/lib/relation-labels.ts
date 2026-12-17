const SENSITIVE_KEY_RE = /(?:^|[_-])(pass(?:word)?|secret|token|hash|pin|api[_-]?key)(?:$|[_-])/i
const SENSITIVE_VALUE_RE = /^(?:\$2[aby]\$\d{2}\$|enc:v1:)/
const CUID_RE = /^c[a-z0-9]{20,}$/i
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const HEX_COLOR_RE = /^#[0-9a-f]{3,8}$/i

export function isLikelyOpaqueId(val: unknown): boolean {
  if (typeof val !== "string") return false
  const trimmed = val.trim()
  if (!trimmed) return true
  if (CUID_RE.test(trimmed) || UUID_RE.test(trimmed)) return true
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("data:")) return true
  if (trimmed.startsWith("/upload/") || trimmed.startsWith("/api/")) return true
  if (ISO_DATETIME_RE.test(trimmed) || HEX_COLOR_RE.test(trimmed)) return true
  return false
}

export function isSensitiveFieldOrValue(key: string, val: unknown): boolean {
  if (SENSITIVE_KEY_RE.test(key)) return true
  if (typeof val === "string" && SENSITIVE_VALUE_RE.test(val)) return true
  return false
}

function parseOptions(raw: unknown): Record<string, any> {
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

/**
 * Canonical target-slug extractor for relation fields across schema formats.
 */
export function resolveRelationTargetSlug(field: any): string {
  if (!field) return ""
  const opts = parseOptions(field.options)
  const candidate =
    field.relationSlug ||
    opts.targetSlug ||
    opts.targetContentType ||
    opts.relationTarget ||
    opts.target ||
    ""
  return typeof candidate === "string" ? candidate.trim() : ""
}

export function humanizeSlug(slug: string): string {
  if (!slug) return ""
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

function stripSensitiveFields(
  obj: unknown,
  passwordFieldSlugs?: Set<string>,
): Record<string, any> | undefined {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined
  const out: Record<string, any> = {}
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (passwordFieldSlugs?.has(k) || isSensitiveFieldOrValue(k, v)) continue
    out[k] = v
  }
  return out
}

export interface ExtractLabelOptions {
  displayField?: string | null
  subtitleField?: string | null
  relationLabels?: Record<string, RelationLabelItem>
}

function toReadableValue(
  key: string,
  val: unknown,
  relationLabels?: Record<string, RelationLabelItem>,
  allowSlugLike = true,
): string | null {
  if (val === null || val === undefined) return null
  if (isSensitiveFieldOrValue(key, val)) return null
  if (typeof val === "string") {
    const trimmed = val.trim()
    if (!trimmed) return null
    if (relationLabels && relationLabels[trimmed]?.label) {
      return relationLabels[trimmed].label
    }
    if (isLikelyOpaqueId(trimmed)) return null
    if (!allowSlugLike && /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(trimmed)) return null
    return trimmed
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    return String(val)
  }
  return null
}

/**
 * Intelligently extracts human-readable labels from content entry data.
 * Supports explicit `displayField` and rejects opaque IDs (CUIDs/UUIDs/media paths/secrets).
 */
export function extractEntryLabel(
  entryData: Record<string, any> | string | undefined | null,
  fallbackId?: string,
  options?: ExtractLabelOptions,
): string {
  if (!entryData) return fallbackId ? fallbackId.substring(0, 8) : "Tanpa Judul"
  let d: any = entryData
  if (typeof d === "string") {
    try {
      d = JSON.parse(d)
    } catch {
      return isLikelyOpaqueId(d) ? (fallbackId ? fallbackId.substring(0, 8) : "Tanpa Judul") : d
    }
  }
  if (!d || typeof d !== "object") {
    return fallbackId ? fallbackId.substring(0, 8) : "Tanpa Judul"
  }

  // 0. Explicit displayField configured on the relation or model
  if (options?.displayField && typeof options.displayField === "string") {
    const explicit = toReadableValue(options.displayField, d[options.displayField], options.relationLabels)
    if (explicit) return explicit
  }

  // 1. Direct prioritized field keys (snake_case, camelCase, and kebab-case)
  const priorityKeys = [
    "nama_pejabat", "namaPejabat", "nama-pejabat",
    "nama_pegawai", "namaPegawai", "nama-pegawai",
    "nama_lengkap", "namaLengkap", "nama-lengkap", "fullName", "full_name", "full-name",
    "customer_name", "customerName", "customer-name",
    "display_name", "displayName", "display-name",
    "nama_kategori", "namaKategori", "nama-kategori", "category_name", "categoryName", "category-name",
    "nama_instansi", "namaInstansi", "nama-instansi",
    "nama_dinas", "namaDinas", "nama-dinas",
    "nama_perusahaan", "namaPerusahaan", "nama-perusahaan",
    "nama_barang", "namaBarang", "nama-barang",
    "nama_produk", "namaProduk", "nama-produk", "product_name", "productName", "product-name",
    "name", "nama", "title", "judul", "headline", "heading", "subject", "label",
    "perihal", "nomor_surat", "nomorSurat", "nomor-surat", "no_surat",
    "username", "email",
  ]

  for (const key of priorityKeys) {
    const readable = toReadableValue(key, d[key], options?.relationLabels)
    if (readable) return readable
  }

  // 2. Scan all keys for common title/name markers
  const keys = Object.keys(d)
  for (const k of keys) {
    const lowerKey = k.toLowerCase()
    if (
      lowerKey.includes("nama") ||
      lowerKey.includes("name") ||
      lowerKey.includes("title") ||
      lowerKey.includes("judul") ||
      lowerKey.includes("headline") ||
      lowerKey.includes("heading") ||
      lowerKey.includes("pejabat") ||
      lowerKey.includes("label") ||
      lowerKey.includes("subject") ||
      lowerKey.includes("perihal")
    ) {
      const readable = toReadableValue(k, d[k], options?.relationLabels)
      if (readable) return readable
    }
  }

  // 3. Fallback to any human-readable non-ID string property (preferring non-slug fields first)
  for (const k of keys) {
    const lower = k.toLowerCase()
    if (["id", "tenantid", "createdat", "updatedat", "status", "documentid", "slug", "locale"].includes(lower)) continue
    const val = d[k]
    if (typeof val === "string" && val.trim().length > 0 && val.length < 120) {
      const readable = toReadableValue(k, val, options?.relationLabels, false)
      if (readable) return readable
    }
  }

  // 4. Readable slug or short string (including resolved relation label if a relation is the only identifier)
  if (typeof d.slug === "string" && d.slug.trim().length > 0 && !isLikelyOpaqueId(d.slug)) {
    return d.slug.trim()
  }
  for (const k of keys) {
    const lower = k.toLowerCase()
    if (["id", "tenantid", "createdat", "updatedat", "status", "documentid", "locale"].includes(lower)) continue
    const val = d[k]
    if (typeof val === "string" && val.trim().length > 0 && val.length < 120) {
      const readable = toReadableValue(k, val, options?.relationLabels, true)
      if (readable) return readable
    }
    if (Array.isArray(val) && val.length > 0 && typeof val[0] === "string" && options?.relationLabels?.[val[0]]?.label) {
      return options.relationLabels[val[0]].label
    }
  }

  // 5. Numeric identifier fallback (e.g., invoice/order number)
  for (const k of keys) {
    const val = d[k]
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val)
    }
  }

  return fallbackId ? fallbackId.substring(0, 8) : "Tanpa Judul"
}

/**
 * Intelligently extracts secondary details (e.g. Jabatan, NIP, Instansi, Email) for subtitles
 */
export function extractEntrySubtitle(
  entryData: Record<string, any> | string | undefined | null,
  mainLabel?: string,
  options?: ExtractLabelOptions,
): string {
  if (!entryData) return ""
  let d: any = entryData
  if (typeof d === "string") {
    try {
      d = JSON.parse(d)
    } catch {
      return ""
    }
  }
  if (!d || typeof d !== "object") return ""

  if (options?.subtitleField && typeof options.subtitleField === "string") {
    const explicit = toReadableValue(options.subtitleField, d[options.subtitleField], options.relationLabels)
    if (explicit && explicit !== mainLabel) return explicit
  }

  const subtitleKeys = [
    "jabatan", "pangkat", "golongan", "nip", "nik",
    "instansi", "dinas", "unit_kerja", "unit-kerja", "organisasi",
    "email", "customer_email", "customer-email", "customerEmail",
    "phone", "customer_phone", "customer-phone", "nomor_telepon", "telepon",
    "price_range", "price-range", "priceRange",
    "kode", "kode_surat", "nomor_surat", "nomor-surat",
    "role", "deskripsi", "keterangan",
  ]

  for (const key of subtitleKeys) {
    const readable = toReadableValue(key, d[key], options?.relationLabels)
    if (readable && readable !== mainLabel && readable.length < 100) {
      return readable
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
      const readable = toReadableValue(k, d[k], options?.relationLabels)
      if (readable && readable !== mainLabel && readable.length < 100) {
        return readable
      }
    }
  }

  return ""
}

export interface RelationLabelItem {
  label: string
  subtitle?: string
  data?: Record<string, any>
  deleted?: boolean
}

export interface BatchRelationOptions {
  schemaDb?: any
  componentsBySlug?: Record<string, any[]>
}

function collectRelationRefsFromObject(
  dataObj: Record<string, any>,
  fields: any[],
  componentsBySlug: Record<string, any[]>,
  out: {
    idSet: Set<string>
    relationSlugs: Set<string>
    memberIds: Set<string>
    unscopedIds: Set<string>
    idsByRelationSlug: Map<string, Set<string>>
    displayHintsById: Map<string, { displayField?: string; subtitleField?: string }>
  },
  depth = 0,
): void {
  if (!dataObj || typeof dataObj !== "object" || depth > 5) return

  for (const field of fields || []) {
    const val = dataObj[field.slug]
    if (val === null || val === undefined) continue
    const fieldType = String(field.type || "").toLowerCase()
    const opts = parseOptions(field.options)

    if (fieldType === "relation" || field.relationSlug) {
      const rawIds: string[] = []
      if (typeof val === "string" && val.trim().length > 0) {
        rawIds.push(val.trim())
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === "string" && item.trim().length > 0) {
            rawIds.push(item.trim())
          } else if (item && typeof item === "object" && typeof (item as any).id === "string") {
            rawIds.push((item as any).id.trim())
          }
        }
      }
      if (rawIds.length === 0) continue

      const isMemberRel = opts.targetModel === "member"
      const targetSlug = resolveRelationTargetSlug(field) || null
      const displayField = typeof opts.displayField === "string" && opts.displayField.trim() ? opts.displayField.trim() : undefined
      const subtitleField = typeof opts.subtitleField === "string" && opts.subtitleField.trim() ? opts.subtitleField.trim() : undefined

      for (const id of rawIds) {
        out.idSet.add(id)
        if (displayField || subtitleField) {
          out.displayHintsById.set(id, { displayField, subtitleField })
        }
        if (isMemberRel) {
          out.memberIds.add(id)
        } else if (targetSlug) {
          out.relationSlugs.add(targetSlug)
          let bucket = out.idsByRelationSlug.get(targetSlug)
          if (!bucket) {
            bucket = new Set<string>()
            out.idsByRelationSlug.set(targetSlug, bucket)
          }
          bucket.add(id)
        } else {
          out.unscopedIds.add(id)
        }
      }
      continue
    }

    if (fieldType === "component") {
      const compSlug = typeof opts.componentSlug === "string" ? opts.componentSlug : ""
      const compFields = compSlug ? componentsBySlug[compSlug] : undefined
      if (!compFields || compFields.length === 0) continue
      const items = Array.isArray(val) ? val : [val]
      for (const item of items) {
        if (item && typeof item === "object") {
          collectRelationRefsFromObject(item, compFields, componentsBySlug, out, depth + 1)
        }
      }
      continue
    }

    if (fieldType === "repeater" || fieldType === "dynamiczone" || fieldType === "dynamic_zone") {
      if (!Array.isArray(val)) continue
      for (const item of val) {
        if (!item || typeof item !== "object") continue
        const compSlug = typeof (item as any).__component === "string" ? (item as any).__component : ""
        const compFields = compSlug ? componentsBySlug[compSlug] : undefined
        if (compFields && compFields.length > 0) {
          collectRelationRefsFromObject(item, compFields, componentsBySlug, out, depth + 1)
        }
      }
    }
  }
}

/**
 * Batch fetches human-readable labels and entity data for all relation IDs referenced in entries,
 * including top-level relations, relations nested inside components/repeaters, global models,
 * Single Types, Members, and soft-deleted targets.
 */
export async function batchFetchRelationLabels(
  tenantDb: any,
  tenantId: string,
  entries: any[],
  fields: any[],
  options?: BatchRelationOptions,
): Promise<Record<string, RelationLabelItem>> {
  const fieldList = Array.isArray(fields) ? fields : []
  const needsComponents = fieldList.some((f) => {
    const t = String(f?.type || "").toLowerCase()
    return t === "component" || t === "repeater" || t === "dynamiczone" || t === "dynamic_zone"
  })

  const componentsBySlug: Record<string, any[]> = { ...(options?.componentsBySlug || {}) }
  if (needsComponents && Object.keys(componentsBySlug).length === 0) {
    const compDb = options?.schemaDb?.component?.findMany
      ? options.schemaDb
      : tenantDb?.component?.findMany
        ? tenantDb
        : null
    if (compDb) {
      try {
        const comps = await compDb.component.findMany({
          where: {
            deletedAt: null,
            OR: [{ tenantId }, { tenantId: null }],
          },
          select: {
            slug: true,
            schemaFields: { orderBy: { order: "asc" } },
          },
        })
        for (const c of comps) {
          if (c?.slug && Array.isArray(c.schemaFields)) {
            componentsBySlug[c.slug] = c.schemaFields
          }
        }
      } catch {
        // Non-fatal: continue with top-level relations
      }
    }
  }

  const collected = {
    idSet: new Set<string>(),
    relationSlugs: new Set<string>(),
    memberIds: new Set<string>(),
    unscopedIds: new Set<string>(),
    idsByRelationSlug: new Map<string, Set<string>>(),
    displayHintsById: new Map<string, { displayField?: string; subtitleField?: string }>(),
  }

  for (const entry of entries || []) {
    let d = entry?.data
    if (typeof d === "string") {
      try { d = JSON.parse(d) } catch { d = {} }
    }
    if (d && typeof d === "object") {
      collectRelationRefsFromObject(d, fieldList, componentsBySlug, collected, 0)
    }
  }

  if (collected.idSet.size === 0) return {}

  const ids = Array.from(collected.idSet)
  const labelMap: Record<string, RelationLabelItem> = {}

  try {
    // 1. Resolve target ContentTypes scoped by declared relationSlugs so IDs cannot bleed across unrelated models.
    // On BYODB/dedicated workspaces, ContentType metadata may live in master `schemaDb` rather than `tenantDb`.
    let allowedContentTypeIds: string[] | null = null
    let includesGlobalContentType = false
    const passwordSlugsByCt = new Map<string, Set<string>>()

    if (collected.relationSlugs.size > 0) {
      const ctQuery = {
        where: {
          slug: { in: Array.from(collected.relationSlugs) },
          draftTemplateId: null,
          OR: [
            { tenantId },
            { tenantId: null, tenants: { some: { tenantId, enabled: true } } },
          ],
        },
        select: {
          id: true,
          tenantId: true,
          schemaFields: { where: { type: "password" }, select: { slug: true } },
        },
      }

      let targetCts: any[] | null = null
      if (tenantDb?.contentType?.findMany) {
        targetCts = await tenantDb.contentType.findMany(ctQuery)
      }
      if ((!targetCts || targetCts.length === 0) && options?.schemaDb?.contentType?.findMany && options.schemaDb !== tenantDb) {
        targetCts = await options.schemaDb.contentType.findMany(ctQuery)
      }

      if (targetCts !== null) {
        allowedContentTypeIds = targetCts.map((ct: any) => ct.id)
        includesGlobalContentType = targetCts.some((ct: any) => ct.tenantId === null)
        for (const ct of targetCts) {
          if (Array.isArray(ct.schemaFields) && ct.schemaFields.length > 0) {
            passwordSlugsByCt.set(ct.id, new Set(ct.schemaFields.map((f: any) => f.slug)))
          }
        }
      }
    }

    const entryLookupIds = Array.from(new Set([
      ...Array.from(collected.idsByRelationSlug.values()).flatMap((s) => Array.from(s)),
      ...Array.from(collected.unscopedIds),
    ]))

    const mapContentEntries = (rows: any[], markDeleted = false) => {
      for (const re of rows) {
        let parsedData = re.data
        if (typeof parsedData === "string") {
          try { parsedData = JSON.parse(parsedData) } catch { parsedData = {} }
        }
        const safeData = stripSensitiveFields(parsedData, passwordSlugsByCt.get(re.contentTypeId))
        const hints = collected.displayHintsById.get(re.id)
        const baseLabel = extractEntryLabel(safeData, re.id, hints)
        const subtitle = extractEntrySubtitle(safeData, baseLabel, hints)
        labelMap[re.id] = {
          label: markDeleted ? `${baseLabel} (Terhapus)` : baseLabel,
          subtitle: subtitle || undefined,
          data: safeData,
          ...(markDeleted ? { deleted: true } : {}),
        }
      }
    }

    if (entryLookupIds.length > 0 && (allowedContentTypeIds === null || allowedContentTypeIds.length > 0 || collected.unscopedIds.size > 0)) {
      const baseWhere: Record<string, unknown> = {
        id: { in: entryLookupIds },
        ...(includesGlobalContentType
          ? { OR: [{ tenantId }, { tenantId: null }] }
          : { tenantId }),
        deletedAt: null,
      }
      if (allowedContentTypeIds !== null && collected.unscopedIds.size === 0) {
        baseWhere.contentTypeId = { in: allowedContentTypeIds }
      }
      const relatedEntries = await tenantDb.contentEntry.findMany({
        where: baseWhere,
        select: { id: true, contentTypeId: true, data: true },
      })
      mapContentEntries(relatedEntries, false)

      // Soft-deleted fallback so references to trashed records still display a clear label instead of raw CUID
      const stillMissingForTrash = entryLookupIds.filter((id) => !labelMap[id])
      if (stillMissingForTrash.length > 0) {
        const trashedWhere: Record<string, unknown> = {
          ...baseWhere,
          id: { in: stillMissingForTrash },
          deletedAt: { not: null },
        }
        const trashedEntries = await tenantDb.contentEntry
          .findMany({
            where: trashedWhere,
            select: { id: true, contentTypeId: true, data: true },
          })
          .catch(() => [])
        if (Array.isArray(trashedEntries) && trashedEntries.length > 0) {
          mapContentEntries(trashedEntries, true)
        }
      }
    }

    // 2. Fallback check for singleTypes scoped strictly to this tenant (or enabled globals)
    const missingAfterEntries = entryLookupIds.filter((id) => !labelMap[id])
    const singleTypeDb = tenantDb?.singleType?.findMany
      ? tenantDb
      : options?.schemaDb?.singleType?.findMany
        ? options.schemaDb
        : null
    if (missingAfterEntries.length > 0 && singleTypeDb) {
      const singleTypes = await singleTypeDb.singleType.findMany({
        where: {
          draftTemplateId: null,
          AND: [
            {
              OR: [
                { id: { in: missingAfterEntries } },
                { slug: { in: missingAfterEntries } },
              ],
            },
            ...(collected.relationSlugs.size > 0 && collected.unscopedIds.size === 0
              ? [{ slug: { in: Array.from(collected.relationSlugs) } }]
              : []),
            {
              OR: [
                { tenantId },
                { tenantId: null, tenants: { some: { tenantId, enabled: true } } },
              ],
            },
          ],
        },
        include: {
          tenants: { where: { tenantId } },
          schemaFields: { where: { type: "password" }, select: { slug: true } },
        },
      })
      for (const st of singleTypes) {
        // Prefer default "id" locale assignment, then any assignment with data
        const preferredAssignment =
          st.tenants?.find((t: any) => t.locale === "id" && (t.draftData || t.data)) ||
          st.tenants?.find((t: any) => t.draftData || t.data) ||
          st.tenants?.[0]
        const tData = preferredAssignment?.draftData ?? preferredAssignment?.data
        let parsedData = tData
        if (typeof parsedData === "string") {
          try { parsedData = JSON.parse(parsedData) } catch { parsedData = { name: st.name } }
        }
        const pwSet = Array.isArray(st.schemaFields) ? new Set<string>(st.schemaFields.map((f: any) => f.slug)) : undefined
        const safeData = stripSensitiveFields(parsedData, pwSet)
        const hints = collected.displayHintsById.get(st.id) || collected.displayHintsById.get(st.slug)
        const label = extractEntryLabel(safeData, st.name, hints)
        const subtitle = extractEntrySubtitle(safeData, label, hints)
        const resolvedItem: RelationLabelItem = {
          label: label && label !== st.id.substring(0, 8) ? label : st.name,
          subtitle: subtitle || undefined,
          data: safeData,
        }
        labelMap[st.id] = resolvedItem
        if (st.slug) labelMap[st.slug] = resolvedItem
      }
    }

    // 3. Member targets (explicit member relations or unresolved unscoped IDs)
    const memberLookupIds = Array.from(
      new Set([...Array.from(collected.memberIds), ...ids.filter((id) => !labelMap[id] && collected.unscopedIds.has(id))]),
    )
    if (memberLookupIds.length > 0 && tenantDb?.member?.findMany) {
      const members = await tenantDb.member.findMany({
        where: { id: { in: memberLookupIds }, tenantId },
        select: { id: true, name: true, email: true, role: true },
      })
      for (const m of members) {
        labelMap[m.id] = { label: m.name || m.email, subtitle: m.name ? m.email : undefined, data: m }
      }
    }
  } catch (error) {
    console.error("Error batch fetching relation labels:", error)
  }

  return labelMap
}
