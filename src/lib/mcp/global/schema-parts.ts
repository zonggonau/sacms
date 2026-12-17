// Helpers that keep schema tool payloads small: append parts to a stored bundle
// instead of resending it, and answer writes with an outline of the result.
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

type Model = { slug: string; name?: string; group?: string; fields?: { slug: string; type: string }[] }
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

/** Model and field names only. The full definition stays available through get_schema_template. */
export function outlineSchema(value: unknown) {
  const schema = (value ?? {}) as Bundle
  const outline = (models: Model[] | undefined) =>
    (models ?? []).map((model) => ({
      slug: model.slug,
      ...(model.group ? { group: model.group } : {}),
      fields: (model.fields ?? []).map((field) => `${field.slug}:${field.type}`),
    }))
  return {
    groups: (schema.groups ?? []).map((group) => group.slug),
    contentTypes: outline(schema.contentTypes),
    singleTypes: outline(schema.singleTypes),
    components: outline(schema.components),
  }
}
