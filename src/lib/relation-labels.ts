const SENSITIVE_KEY_RE = /(?:^|[_-])(pass(?:word)?|secret|token|hash|pin|api[_-]?key)(?:$|[_-])/i
const SENSITIVE_VALUE_RE = /^(?:\$2[aby]\$\d{2}\$|enc:v1:)/

function isSensitiveFieldOrValue(key: string, val: unknown): boolean {
  if (SENSITIVE_KEY_RE.test(key)) return true
  if (typeof val === "string" && SENSITIVE_VALUE_RE.test(val)) return true
  return false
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

/**
 * Intelligently extracts human-readable labels and subtitles from content entry data
 */
export function extractEntryLabel(
  entryData: Record<string, any> | string | undefined | null,
  fallbackId?: string
): string {
  if (!entryData) return fallbackId ? fallbackId.substring(0, 8) : "Unknown"
  let d: any = entryData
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

  // 2. Scan all keys for any key containing common title/name markers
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

  // 3. Fallback to any string property in entry.data (excluding internal metadata/URLs/dates/secrets/hashes)
  for (const k of keys) {
    const lower = k.toLowerCase()
    if (["id", "tenantid", "createdat", "updatedat", "status", "documentid"].includes(lower)) continue
    const val = d[k]
    if (isSensitiveFieldOrValue(k, val)) continue
    if (typeof val === "string" && val.trim().length > 0 && val.length < 120 && !val.startsWith("http") && !val.startsWith("data:")) {
      return val.trim()
    }
  }

  return fallbackId ? fallbackId.substring(0, 8) : "Unknown"
}

/**
 * Intelligently extracts secondary details (e.g. Jabatan, NIP, Instansi, Email) for subtitles
 */
export function extractEntrySubtitle(
  entryData: Record<string, any> | string | undefined | null,
  mainLabel?: string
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

export interface RelationLabelItem {
  label: string
  subtitle?: string
  data?: Record<string, any>
}

/**
 * Batch fetches human-readable labels and entity data for all relation IDs referenced in entries
 */
export async function batchFetchRelationLabels(
  tenantDb: any,
  tenantId: string,
  entries: any[],
  fields: any[]
): Promise<Record<string, RelationLabelItem>> {
  const relationFields = (fields || []).filter((f) => f.type === "relation")
  const idSet = new Set<string>()
  const relationSlugs = new Set<string>()
  const memberIds = new Set<string>()
  const unscopedIds = new Set<string>()
  const idsByRelationSlug = new Map<string, Set<string>>()

  for (const entry of entries) {
    let d = entry.data
    if (typeof d === "string") {
      try { d = JSON.parse(d) } catch { d = {} }
    }
    d = d || {}

    for (const field of relationFields) {
      const val = d[field.slug]
      const rawIds: string[] = []
      if (typeof val === "string" && val.trim().length > 5) {
        rawIds.push(val.trim())
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === "string" && item.trim().length > 5) {
            rawIds.push(item.trim())
          }
        }
      }
      if (rawIds.length === 0) continue

      let opts = field.options
      if (typeof opts === "string") {
        try { opts = JSON.parse(opts) } catch { opts = {} }
      }
      const isMemberRel = opts?.targetModel === "member"
      const targetSlug = typeof field.relationSlug === "string" && field.relationSlug.trim() ? field.relationSlug.trim() : null

      for (const id of rawIds) {
        idSet.add(id)
        if (isMemberRel) {
          memberIds.add(id)
        } else if (targetSlug) {
          relationSlugs.add(targetSlug)
          let bucket = idsByRelationSlug.get(targetSlug)
          if (!bucket) {
            bucket = new Set<string>()
            idsByRelationSlug.set(targetSlug, bucket)
          }
          bucket.add(id)
        } else {
          unscopedIds.add(id)
        }
      }
    }
  }

  if (idSet.size === 0) return {}

  const ids = Array.from(idSet)
  const labelMap: Record<string, RelationLabelItem> = {}

  try {
    // 1. Resolve target ContentTypes scoped by declared relationSlugs so IDs cannot bleed across unrelated models
    let allowedContentTypeIds: string[] | null = null
    const passwordSlugsByCt = new Map<string, Set<string>>()
    if (relationSlugs.size > 0 && tenantDb.contentType?.findMany) {
      const targetCts = await tenantDb.contentType.findMany({
        where: {
          slug: { in: Array.from(relationSlugs) },
          draftTemplateId: null,
          OR: [
            { tenantId },
            { tenantId: null, tenants: { some: { tenantId, enabled: true } } },
          ],
        },
        select: {
          id: true,
          schemaFields: { where: { type: "password" }, select: { slug: true } },
        },
      })
      allowedContentTypeIds = targetCts.map((ct: any) => ct.id)
      for (const ct of targetCts) {
        if (Array.isArray(ct.schemaFields) && ct.schemaFields.length > 0) {
          passwordSlugsByCt.set(ct.id, new Set(ct.schemaFields.map((f: any) => f.slug)))
        }
      }
    }

    const entryLookupIds = Array.from(new Set([
      ...Array.from(idsByRelationSlug.values()).flatMap((s) => Array.from(s)),
      ...Array.from(unscopedIds),
    ]))

    if (entryLookupIds.length > 0 && (allowedContentTypeIds === null || allowedContentTypeIds.length > 0 || unscopedIds.size > 0)) {
      const whereClause: Record<string, unknown> = {
        id: { in: entryLookupIds },
        tenantId,
        deletedAt: null,
      }
      if (allowedContentTypeIds !== null && unscopedIds.size === 0) {
        whereClause.contentTypeId = { in: allowedContentTypeIds }
      }
      const relatedEntries = await tenantDb.contentEntry.findMany({
        where: whereClause,
        select: { id: true, contentTypeId: true, data: true },
      })

      for (const re of relatedEntries) {
        let parsedData = re.data
        if (typeof parsedData === "string") {
          try { parsedData = JSON.parse(parsedData) } catch { parsedData = {} }
        }
        const safeData = stripSensitiveFields(parsedData, passwordSlugsByCt.get(re.contentTypeId))
        const label = extractEntryLabel(safeData, re.id)
        const subtitle = extractEntrySubtitle(safeData, label)
        labelMap[re.id] = { label, subtitle: subtitle || undefined, data: safeData }
      }
    }

    // 2. Fallback check for singleTypes scoped strictly to this tenant (or enabled globals)
    const missingAfterEntries = entryLookupIds.filter((id) => !labelMap[id])
    if (missingAfterEntries.length > 0 && tenantDb.singleType?.findMany) {
      const singleTypes = await tenantDb.singleType.findMany({
        where: {
          id: { in: missingAfterEntries },
          draftTemplateId: null,
          ...(relationSlugs.size > 0 && unscopedIds.size === 0 ? { slug: { in: Array.from(relationSlugs) } } : {}),
          OR: [
            { tenantId },
            { tenantId: null, tenants: { some: { tenantId, enabled: true } } },
          ],
        },
        include: {
          tenants: { where: { tenantId } },
          schemaFields: { where: { type: "password" }, select: { slug: true } },
        },
      })
      for (const st of singleTypes) {
        const tData = st.tenants?.[0]?.data
        let parsedData = tData
        if (typeof parsedData === "string") {
          try { parsedData = JSON.parse(parsedData) } catch { parsedData = { name: st.name } }
        }
        const pwSet = Array.isArray(st.schemaFields) ? new Set<string>(st.schemaFields.map((f: any) => f.slug)) : undefined
        const safeData = stripSensitiveFields(parsedData, pwSet)
        const label = extractEntryLabel(safeData, st.name)
        const subtitle = extractEntrySubtitle(safeData, label)
        labelMap[st.id] = { label: label || st.name, subtitle: subtitle || undefined, data: safeData }
      }
    }

    // 3. Member targets (explicit member relations or unresolved unscoped IDs)
    const memberLookupIds = Array.from(
      new Set([...Array.from(memberIds), ...ids.filter((id) => !labelMap[id] && unscopedIds.has(id))]),
    )
    if (memberLookupIds.length > 0 && tenantDb.member?.findMany) {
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
