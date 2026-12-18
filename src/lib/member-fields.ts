import { z } from "zod"

// Custom fields for a workspace's members (like extending Strapi's User type).
// Definitions live on Tenant.memberFields, values in Member.metadata.

export const MEMBER_FIELD_TYPES = ["text", "textarea", "number", "boolean", "date", "select", "email", "phone", "url"] as const
export type MemberFieldType = (typeof MEMBER_FIELD_TYPES)[number]

export const memberFieldSchema = z.object({
  slug: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/, "Slug field harus diawali huruf dan hanya berisi huruf, angka, _ atau -"),
  name: z.string().trim().min(1, "Nama field wajib diisi").max(80),
  type: z.enum(MEMBER_FIELD_TYPES),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  /** "admin": members can see the value but never set it (e.g. membership tier). */
  editableBy: z.enum(["member", "admin"]).default("member"),
})
export type MemberField = z.infer<typeof memberFieldSchema>

export const memberFieldsSchema = z
  .array(memberFieldSchema)
  .max(40, "Maksimal 40 field")
  .superRefine((fields, ctx) => {
    const seen = new Set<string>()
    fields.forEach((field, index) => {
      if (seen.has(field.slug)) ctx.addIssue({ code: "custom", path: [index, "slug"], message: `Slug "${field.slug}" dipakai dua kali` })
      seen.add(field.slug)
      if (field.type === "select" && !field.options?.length) ctx.addIssue({ code: "custom", path: [index, "options"], message: `Field pilihan "${field.name}" butuh minimal satu opsi` })
    })
  })

/** Definitions as stored on the tenant; anything unreadable counts as "no fields". */
export function readMemberFields(stored: unknown): MemberField[] {
  const parsed = memberFieldsSchema.safeParse(stored ?? [])
  return parsed.success ? parsed.data : []
}

function typeError(field: MemberField, value: unknown): string | null {
  const text = typeof value === "string" ? value : null
  switch (field.type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : "harus berupa angka"
    case "boolean":
      return typeof value === "boolean" ? null : "harus true atau false"
    case "select":
      return text !== null && field.options?.includes(text) ? null : `harus salah satu dari: ${field.options?.join(", ")}`
    case "date":
      return text !== null && /^\d{4}-\d{2}-\d{2}/.test(text) && !Number.isNaN(Date.parse(text)) ? null : "harus tanggal berformat YYYY-MM-DD"
    case "email":
      return z.string().email().safeParse(value).success ? null : "harus alamat email yang valid"
    case "phone":
      return text !== null && /^\+?[0-9][0-9 ()-]{5,19}$/.test(text) ? null : "harus nomor telepon yang valid"
    case "url":
      return text !== null && /^https?:\/\//i.test(text) && URL.canParse(text) ? null : "harus URL http atau https"
    default:
      return text !== null ? null : "harus berupa teks"
  }
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === ""

/**
 * Check metadata against the workspace's member fields.
 * - actor "member": only defined, member-editable fields may be set. A workspace
 *   that defines no fields keeps accepting free-form metadata.
 * - actor "admin": only the types are checked; extra keys are allowed.
 * - complete: the input is the whole profile (registration), so required fields must be present.
 */
export function checkMemberMetadata(
  fields: MemberField[],
  input: Record<string, unknown>,
  { actor, complete = false }: { actor: "member" | "admin"; complete?: boolean },
): string | null {
  if (!fields.length) return null
  const bySlug = new Map(fields.map((field) => [field.slug, field]))
  for (const [key, value] of Object.entries(input)) {
    const field = bySlug.get(key)
    if (actor === "member") {
      if (!field) return `metadata.${key} bukan field yang dikenal di workspace ini`
      if (field.editableBy === "admin") return `metadata.${key} hanya bisa diubah admin`
      if (field.required && isEmpty(value)) return `metadata.${key} wajib diisi`
    }
    if (!field || isEmpty(value)) continue
    const problem = typeError(field, value)
    if (problem) return `metadata.${key} ${problem}`
  }
  if (complete && actor === "member") {
    const missing = fields.find((field) => field.required && field.editableBy === "member" && !Object.hasOwn(input, field.slug))
    if (missing) return `metadata.${missing.slug} wajib diisi`
  }
  return null
}

type RoleLookup = { memberRole: { findFirst: (args: any) => Promise<{ slug: string } | null> } }

/** Role given to people who register themselves. Falls back to "authenticated" when the chosen role is gone. */
export async function resolveDefaultMemberRole(tenantDb: RoleLookup, tenantId: string, slug: string | null | undefined): Promise<string> {
  if (!slug || slug === "authenticated" || slug === "public") return "authenticated"
  const role = await tenantDb.memberRole.findFirst({ where: { tenantId, slug }, select: { slug: true } })
  return role?.slug ?? "authenticated"
}
