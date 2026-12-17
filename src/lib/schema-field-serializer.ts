export interface SerializableSchemaField {
  type: string
  options?: unknown
  showInCms?: boolean
  relationType?: string
  targetModel?: string
  targetSlug?: string
  relationSlug?: string
  componentSlug?: string
  repeatable?: boolean
  autoGenerate?: boolean
  sourceField?: string
}

/**
 * Normalizes a schema field's `options` payload into a clean plain JSON object
 * before persisting to Prisma JsonB. Never double-serializes via JSON.stringify,
 * never mutates the caller's field object, strips internal modal keys like
 * `_choicesInput`, and handles select/multiselect/tags, relation, component,
 * and slug options consistently across all schema builders.
 */
export function serializeSchemaFieldOptions(field: SerializableSchemaField): Record<string, unknown> {
  let options: Record<string, unknown> = {}

  if (typeof field.options === "string") {
    const trimmed = field.options.trim()
    if (trimmed) {
      try {
        const parsed = JSON.parse(trimmed)
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          options = { ...(parsed as Record<string, unknown>) }
        } else if (
          Array.isArray(parsed) &&
          (field.type === "select" || field.type === "multiselect" || field.type === "tags")
        ) {
          options = { choices: parsed }
        }
      } catch {
        if (field.type === "select" || field.type === "multiselect" || field.type === "tags") {
          options = {
            choices: trimmed
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean),
          }
        }
      }
    }
  } else if (Array.isArray(field.options)) {
    if (field.type === "select" || field.type === "multiselect" || field.type === "tags") {
      options = { choices: [...field.options] }
    }
  } else if (field.options && typeof field.options === "object") {
    options = { ...(field.options as Record<string, unknown>) }
  }

  delete options._choicesInput

  if (field.showInCms !== undefined) {
    options.showInCms = field.showInCms !== false
  } else if (options.showInCms === undefined) {
    options.showInCms = true
  }

  if (field.type === "relation") {
    const relationType = field.relationType || (options.relationType as string) || "manyToOne"
    const targetModel = field.targetModel || (options.targetModel as string) || "content-type"
    const targetSlug = field.targetSlug ?? field.relationSlug ?? (options.targetSlug as string) ?? ""
    options.relationType = relationType
    options.targetModel = targetModel
    options.targetSlug = targetSlug
    options.multiple = relationType === "oneToMany" || relationType === "manyToMany"
  } else if (field.type === "component") {
    options.componentSlug = field.componentSlug ?? (options.componentSlug as string) ?? ""
    options.repeatable = field.repeatable ?? Boolean(options.repeatable)
  } else if (field.type === "slug") {
    const autoGenerate =
      field.autoGenerate !== undefined ? Boolean(field.autoGenerate) : Boolean(options.autoGenerate)
    const sourceField =
      field.sourceField !== undefined
        ? field.sourceField
        : typeof options.sourceField === "string"
          ? options.sourceField
          : ""
    options.autoGenerate = autoGenerate
    options.sourceField = autoGenerate ? sourceField : ""
  }

  return options
}
