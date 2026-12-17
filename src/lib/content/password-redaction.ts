import bcrypt from "bcrypt"

export interface FieldLike {
  slug: string
  type: string
  options?: unknown
}

export type ComponentFieldMap = Map<string, FieldLike[]>

const BCRYPT_HASH_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/

const COMPONENT_FIELD_TYPES = new Set(["component", "repeater", "dynamicZone", "dynamic_zone"])

/**
 * Loads active component schemas for a tenant (plus global components) into a
 * `ComponentFieldMap` so `redactPasswordFields` and `hashPasswordFieldsRecursive`
 * can recurse into nested components, repeatables, and `repeater` dynamic zones.
 *
 * Returns `undefined` when no component/repeater fields exist or when the client
 * mock does not expose `component.findMany`.
 */
export async function loadTenantComponentFieldMap(
  client: { component?: { findMany?: (...args: any[]) => Promise<any[]> } } | null | undefined,
  tenantId: string | null | undefined,
  schemaFields?: FieldLike[],
): Promise<ComponentFieldMap | undefined> {
  if (schemaFields && !schemaFields.some((f) => COMPONENT_FIELD_TYPES.has(f.type))) {
    return undefined
  }
  if (!client?.component?.findMany) return undefined
  try {
    const rows = await client.component.findMany({
      where: {
        deletedAt: null,
        draftTemplateId: null,
        ...(tenantId ? { OR: [{ tenantId }, { tenantId: null }] } : { tenantId: null }),
      },
      orderBy: { tenantId: { sort: "desc", nulls: "last" } },
      select: {
        slug: true,
        schemaFields: { select: { slug: true, type: true, options: true } },
      },
    })
    if (!Array.isArray(rows) || rows.length === 0) return undefined
    const map: ComponentFieldMap = new Map()
    for (const row of rows) {
      if (typeof row?.slug === "string" && !map.has(row.slug) && Array.isArray(row.schemaFields)) {
        map.set(row.slug, row.schemaFields)
      }
    }
    return map.size > 0 ? map : undefined
  } catch {
    return undefined
  }
}

function parseOpts(options: unknown): Record<string, unknown> {
  if (!options) return {}
  if (typeof options === "string") {
    try {
      const parsed = JSON.parse(options)
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return typeof options === "object" ? (options as Record<string, unknown>) : {}
}

/**
 * Recursively removes all `type === "password"` field values from a content
 * record (including nested components, repeatables, and dynamic zones) so
 * password hashes never leak to browser responses, public APIs, exports,
 * previews, or version diffs.
 */
export function redactPasswordFields<T>(
  data: T,
  schemaFields: FieldLike[],
  componentMap?: ComponentFieldMap,
): T {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data
  if (!schemaFields || schemaFields.length === 0) return data

  const out: Record<string, unknown> = { ...(data as Record<string, unknown>) }

  for (const field of schemaFields) {
    if (field.type === "password") {
      delete out[field.slug]
      continue
    }

    const val = out[field.slug]
    if (val === undefined || val === null) continue

    if (field.type === "component" && componentMap) {
      const opts = parseOpts(field.options)
      const compSlug = typeof opts.componentSlug === "string" ? opts.componentSlug : null
      const compFields = compSlug ? componentMap.get(compSlug) : undefined
      if (compFields?.length) {
        if (Array.isArray(val)) {
          out[field.slug] = val.map((item) => redactPasswordFields(item, compFields, componentMap))
        } else if (typeof val === "object") {
          out[field.slug] = redactPasswordFields(val, compFields, componentMap)
        }
      }
    } else if ((field.type === "repeater" || field.type === "dynamicZone" || field.type === "dynamic_zone") && Array.isArray(val) && componentMap) {
      const opts = parseOpts(field.options)
      const fallbackSlug = typeof opts.componentSlug === "string" ? opts.componentSlug : null
      out[field.slug] = val.map((block) => {
        if (!block || typeof block !== "object" || Array.isArray(block)) return block
        const b = block as Record<string, unknown>
        const compSlug = typeof b.__component === "string" ? b.__component : fallbackSlug
        const compFields = compSlug ? componentMap.get(compSlug) : undefined
        if (!compFields?.length) return block
        return redactPasswordFields(b, compFields, componentMap)
      })
    }
  }

  return out as T
}

/**
 * Recursively hashes plaintext `type === "password"` fields with bcrypt (cost 12)
 * while preserving an existing hash when the incoming value is omitted/empty or
 * already hashed.
 */
export async function hashPasswordFieldsRecursive(
  data: Record<string, unknown>,
  existingData: Record<string, unknown> | null | undefined,
  schemaFields: FieldLike[],
  componentMap?: ComponentFieldMap,
): Promise<Record<string, unknown>> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data
  if (!schemaFields || schemaFields.length === 0) return data

  const out: Record<string, unknown> = { ...data }
  const prev = existingData && typeof existingData === "object" && !Array.isArray(existingData) ? existingData : {}

  for (const field of schemaFields) {
    const val = out[field.slug]
    const prevVal = prev[field.slug]

    if (field.type === "password") {
      if (typeof val === "string" && val.length > 0) {
        if (!BCRYPT_HASH_RE.test(val)) {
          out[field.slug] = await bcrypt.hash(val, 12)
        }
      } else if ((val === undefined || val === null || val === "") && typeof prevVal === "string" && prevVal.length > 0) {
        out[field.slug] = prevVal
      }
      continue
    }

    if (val === undefined || val === null) continue

    if (field.type === "component" && componentMap) {
      const opts = parseOpts(field.options)
      const compSlug = typeof opts.componentSlug === "string" ? opts.componentSlug : null
      const compFields = compSlug ? componentMap.get(compSlug) : undefined
      if (compFields?.length) {
        if (Array.isArray(val)) {
          const prevArr = Array.isArray(prevVal) ? prevVal : []
          out[field.slug] = await Promise.all(
            val.map((item, i) =>
              item && typeof item === "object" && !Array.isArray(item)
                ? hashPasswordFieldsRecursive(
                    item as Record<string, unknown>,
                    prevArr[i] as Record<string, unknown> | undefined,
                    compFields,
                    componentMap,
                  )
                : item,
            ),
          )
        } else if (typeof val === "object") {
          out[field.slug] = await hashPasswordFieldsRecursive(
            val as Record<string, unknown>,
            prevVal as Record<string, unknown> | undefined,
            compFields,
            componentMap,
          )
        }
      }
    } else if ((field.type === "repeater" || field.type === "dynamicZone" || field.type === "dynamic_zone") && Array.isArray(val) && componentMap) {
      const opts = parseOpts(field.options)
      const fallbackSlug = typeof opts.componentSlug === "string" ? opts.componentSlug : null
      const prevArr = Array.isArray(prevVal) ? prevVal : []
      out[field.slug] = await Promise.all(
        val.map((block, i) => {
          if (!block || typeof block !== "object" || Array.isArray(block)) return block
          const b = block as Record<string, unknown>
          const compSlug = typeof b.__component === "string" ? b.__component : fallbackSlug
          const compFields = compSlug ? componentMap.get(compSlug) : undefined
          if (!compFields?.length) return block
          const prevBlock =
            typeof b.id === "string"
              ? (prevArr.find((p) => p && typeof p === "object" && (p as Record<string, unknown>).id === b.id) as
                  | Record<string, unknown>
                  | undefined)
              : (prevArr[i] as Record<string, unknown> | undefined)
          return hashPasswordFieldsRecursive(b, prevBlock, compFields, componentMap)
        }),
      )
    }
  }

  return out
}
