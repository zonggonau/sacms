// TypeScript definitions for a SaCMS schema, matching the public REST shape:
// every entry is flat ({ id, ...fields, status, publishedAt, ... }). The
// SaCMSRegistry plugs into `new SaCMS<SaCMSRegistry>(...)` from @sacms/sdk.

export interface TypeField {
  slug: string
  type: string
  required?: boolean
  options?: unknown
  relationSlug?: string | null
  componentSlug?: string | null
}

export interface TypeModel {
  slug: string
  fields: TypeField[]
}

export interface TypeSchema {
  contentTypes?: TypeModel[]
  singleTypes?: TypeModel[]
  components?: TypeModel[]
}

type Options = {
  choices?: (string | { value?: unknown })[]
  relationType?: string
  targetModel?: string
  repeatable?: boolean
  componentSlug?: string
  allowedComponents?: string[]
  fields?: TypeField[]
}

const pascal = (slug: string) => {
  const name = slug.split(/[^a-zA-Z0-9]+/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join("")
  return /^[A-Za-z]/.test(name) ? name : "Model" + name
}

const key = (slug: string) => (/^[A-Za-z_$][\w$]*$/.test(slug) ? slug : JSON.stringify(slug))

const FIXED: Record<string, string> = {
  number: "number",
  currency: "number",
  percent: "number",
  rating: "number",
  boolean: "boolean",
  tags: "string[]",
  mediaMultiple: "string[]",
  location: "{ lat: number; lng: number }",
  dateRange: "{ from: string; to: string }",
  phone: "{ code: string; number: string }",
  code: "{ code: string; language: string }",
  button: '{ text: string; url: string; target?: "_blank" | "_self" }',
  seo: "{ meta_title?: string; meta_description?: string; keywords?: string[]; og_image?: string; no_index?: boolean }",
  json: "unknown",
}

function choiceType(options: Options) {
  const values = (options.choices ?? []).map((c) => (typeof c === "string" ? c : c?.value)).filter((v): v is string => typeof v === "string")
  return values.length ? values.map((v) => JSON.stringify(v)).join(" | ") : "string"
}

function fieldType(field: TypeField, components: Map<string, string>, collections: Map<string, string>): string {
  const options = (field.options ?? {}) as Options
  if (field.type === "select") return choiceType(options)
  if (field.type === "multiselect") return `Array<${choiceType(options)}>`
  if (field.type === "relation") {
    // An id until the request asks for `populate`.
    const target = options.targetModel === "member" ? "SaCMSMember" : collections.get(field.relationSlug ?? "")
    const one = target ? `string | ${target}` : "string"
    return /ToMany$/.test(options.relationType ?? "") ? `Array<${one}>` : one
  }
  if (field.type === "component" || field.type === "repeater") {
    const names = [field.componentSlug ?? options.componentSlug, ...(options.allowedComponents ?? [])]
      .flatMap((slug) => (slug && components.has(slug) ? [components.get(slug)!] : []))
    const inline = options.fields?.length
      ? `{ ${options.fields.map((f) => `${key(f.slug)}?: ${fieldType(f, components, collections)}`).join("; ")} }`
      : "Record<string, unknown>"
    const item = names.length ? [...new Set(names)].join(" | ") : inline
    // A repeatable component is an array, exactly like a repeater.
    return field.type === "repeater" || options.repeatable === true ? `Array<${item}>` : item
  }
  return FIXED[field.type] ?? "string"
}

export function generateTypeScript(schema: TypeSchema): string {
  const used = new Set<string>(["SaCMSRegistry", "SaCMSMember"])
  const name = (slug: string, suffix: string) => {
    let candidate = pascal(slug)
    if (used.has(candidate)) candidate += suffix
    while (used.has(candidate)) candidate += "_"
    used.add(candidate)
    return candidate
  }
  const named = (models: TypeModel[] = [], suffix: string) => new Map(models.map((m) => [m.slug, name(m.slug, suffix)]))
  const components = named(schema.components, "Component")
  const collections = named(schema.contentTypes, "Entry")
  const singles = named(schema.singleTypes, "Single")

  // A password never leaves the API.
  const body = (model: TypeModel) => model.fields
    .filter((f) => f.type !== "password")
    .map((f) => `  ${key(f.slug)}${f.required ? "" : "?"}: ${fieldType(f, components, collections)}`)

  const block = (typeName: string, lines: string[]) => `export interface ${typeName} {\n${lines.join("\n")}\n}\n`
  const blocks = [
    ...(schema.components ?? []).map((m) => block(components.get(m.slug)!, body(m))),
    ...(schema.contentTypes ?? []).map((m) => block(collections.get(m.slug)!, [
      "  id: string", ...body(m), "  status: string", "  publishedAt: string | null", "  createdAt: string", "  updatedAt: string",
    ])),
    ...(schema.singleTypes ?? []).map((m) => block(singles.get(m.slug)!, [...body(m), "  publishedAt: string | null", "  updatedAt: string"])),
  ]
  const registry = (map: Map<string, string>) =>
    [...map].map(([slug, typeName]) => `    ${JSON.stringify(slug)}: ${typeName}`).join("\n") || "    [slug: string]: Record<string, unknown>"

  return [
    "// Generated by SaCMS from the current schema. Regenerate after schema changes.\n",
    "/** A member as returned when a relation to members is populated. */\nexport interface SaCMSMember {\n  id: string\n  email?: string\n  name?: string\n}\n",
    ...blocks,
    `export interface SaCMSRegistry {\n  collections: {\n${registry(collections)}\n  }\n  singles: {\n${registry(singles)}\n  }\n}\n`,
  ].join("\n")
}
