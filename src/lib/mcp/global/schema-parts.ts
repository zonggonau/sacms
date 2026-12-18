// Helpers that keep schema tool payloads small: append parts to a stored bundle
// instead of resending it, and answer writes with an outline of the result.
import { resolvePublicAccess } from "@/lib/content-type-access"
import { z } from "zod"
import { schemaTemplateFieldSchema, schemaTemplateGroupSchema, schemaTemplateModelSchema } from "@/lib/validations/schema-template"

export const SCHEMA_PARTS_INPUT = z.object({
  groups: z.array(schemaTemplateGroupSchema).optional(),
  contentTypes: z.array(schemaTemplateModelSchema).optional(),
  singleTypes: z.array(schemaTemplateModelSchema).optional(),
  components: z.array(schemaTemplateModelSchema).optional(),
  fields: z
    .array(z.object({
      kind: z.enum(["contentTypes", "singleTypes", "components"]),
      model: z.string().describe("Slug of the existing model that receives the field."),
      field: schemaTemplateFieldSchema,
    }))
    .optional(),
})

const KINDS = ["contentTypes", "singleTypes", "components"] as const

type Field = {
  slug: string
  type: string
  componentSlug?: string
  options?: { componentSlug?: string; componentSlugs?: string[]; allowedComponents?: string[] } | null
}
type Model = { slug: string; name?: string; group?: string; fields?: Field[] }
type Bundle = { groups?: { slug: string }[] } & Partial<Record<(typeof KINDS)[number], Model[]>>

export function appendSchemaParts(
  current: unknown,
  parts: z.infer<typeof SCHEMA_PARTS_INPUT>,
): { schema: Bundle; issues: { path: string; message: string }[] } {
  const schema = structuredClone((current ?? {}) as Bundle)
  const issues: { path: string; message: string }[] = []

  for (const key of ["groups", ...KINDS] as const) {
    const list = [...((schema[key] ?? []) as { slug: string }[])]
    for (const [index, item] of (parts[key] ?? []).entries()) {
      if (list.some((existing) => existing.slug === item.slug)) {
        issues.push({ path: `add.${key}[${index}].slug`, message: `'${item.slug}' already exists. Use add.fields to extend it.` })
      } else {
        list.push(item)
      }
    }
    Object.assign(schema, { [key]: list })
  }

  for (const [index, { kind, model, field }] of (parts.fields ?? []).entries()) {
    const target = schema[kind]?.find((item) => item.slug === model)
    if (!target) {
      issues.push({ path: `add.fields[${index}].model`, message: `No model '${model}' in ${kind}.` })
    } else if (target.fields?.some((existing) => existing.slug === field.slug)) {
      issues.push({ path: `add.fields[${index}].field.slug`, message: `'${model}' already has a field '${field.slug}'.` })
    } else {
      target.fields = [...(target.fields ?? []), field]
    }
  }

  return { schema, issues }
}

const isSlug = (slug: unknown): slug is string => typeof slug === "string" && slug.length > 0

/** The component a field is built from. */
function embeddedRefs(field: Field): string[] {
  return [field.options?.componentSlug ?? field.componentSlug].filter(isSlug)
}

/** The blocks an editor may choose from in a mixed section list. */
function choiceRefs(field: Field): string[] {
  const { componentSlugs, allowedComponents } = field.options ?? {}
  return [...(componentSlugs ?? []), ...(allowedComponents ?? [])].filter(isSlug)
}

const outlineField = (field: Field) => {
  const refs = [...embeddedRefs(field), ...choiceRefs(field)]
  return `${field.slug}:${field.type}${refs.length ? `(${refs.join("|")})` : ""}`
}

/**
 * The Single Types with the Components they are built from, followed through nested
 * components. Selectable blocks are named on their field but not expanded, and the
 * rest of the catalog is listed by slug only, to keep the response small.
 */
export function coreSchemaOutline(singleTypes: Model[], components: Model[]) {
  const bySlug = new Map(components.map((component) => [component.slug, component]))
  const used = new Set<string>()
  const choices = new Set<string>()
  const queue = singleTypes.flatMap((model) => model.fields ?? [])
  for (let field = queue.shift(); field !== undefined; field = queue.shift()) {
    for (const slug of choiceRefs(field)) choices.add(slug)
    for (const slug of embeddedRefs(field)) {
      const component = bySlug.get(slug)
      if (!component || used.has(slug)) continue
      used.add(slug)
      queue.push(...(component.fields ?? []))
    }
  }
  const outline = (model: Model) => ({ slug: model.slug, fields: (model.fields ?? []).map(outlineField) })
  return {
    singleTypes: singleTypes.map(outline),
    components: components.filter((component) => used.has(component.slug)).map(outline),
    otherComponents: components
      .filter((component) => !used.has(component.slug) && !choices.has(component.slug))
      .map((component) => component.slug),
  }
}

/** Model and field names only. The full definition stays available through get_schema_template. */
export function outlineSchema(value: unknown) {
  const schema = (value ?? {}) as Bundle
  const outline = (models: Model[] | undefined) =>
    (models ?? []).map((model) => ({
      slug: model.slug,
      ...(model.group ? { group: model.group } : {}),
      fields: (model.fields ?? []).map(outlineField),
    }))
  return {
    groups: (schema.groups ?? []).map((group) => group.slug),
    // Content Types carry their effective read access, so a contentTypeAccess change shows up here.
    contentTypes: outline(schema.contentTypes).map((model, index) => ({
      ...model,
      publicAccess: resolvePublicAccess({ slug: model.slug, publicAccess: (schema.contentTypes?.[index] as { publicAccess?: unknown } | undefined)?.publicAccess }),
    })),
    singleTypes: outline(schema.singleTypes),
    components: outline(schema.components),
  }
}
