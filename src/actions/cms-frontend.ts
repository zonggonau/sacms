"use server"

import { getServerSession } from "next-auth"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { revalidatePath } from "next/cache"
import { refreshLandingCopy } from "@/lib/landing-copy"
import { DEFAULT_CMS_LANDING_JSON } from "@/app/(system)/admin/cms/default-cms-landing"

const LANDING_PAGE_SLUG = "sacms-landing-page"
const BLOG_CONTENT_TYPE_SLUG = "posts"

async function requireSuperAdmin() {
  const session = await getServerSession(authOptions)
  if (!session?.user || session.user.role !== "super_admin") {
    return { session: null, error: "Unauthorized" as const }
  }
  return { session, error: null }
}

function revalidateMarketingPages() {
  for (const path of ["/", "/fitur", "/harga", "/tentang", "/templates", "/blog"]) {
    revalidatePath(path)
  }
}

/**
 * Allows empty string, safe relative paths (`/upload/...`), or `http:`/`https:` URLs.
 * Blocks `javascript:`, `vbscript:`, `data:`, and protocol-relative `//` URLs.
 */
function isSafeCmsUrl(raw: unknown): boolean {
  if (raw === undefined || raw === null || raw === "") return true
  if (typeof raw !== "string") return false
  const trimmed = raw.trim()
  if (!trimmed) return true
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    return false
  }
}

const safeUrlString = z
  .string()
  .max(2000)
  .refine(isSafeCmsUrl, "URL tidak valid atau menggunakan protokol yang dilarang.")
  .optional()
  .or(z.literal(""))

const recordArrayItemSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (obj) =>
      isSafeCmsUrl(obj.avatar_url) &&
      isSafeCmsUrl(obj.image) &&
      isSafeCmsUrl(obj.linkedin),
    "URL gambar atau tautan pada item tidak valid atau menggunakan protokol terlarang."
  )

const SECTION_SCHEMAS: Record<string, z.ZodTypeAny> = {
  hero: recordArrayItemSchema,
  templates_intro: recordArrayItemSchema,
  ai_agent_frontend: recordArrayItemSchema,
  tech_intro: recordArrayItemSchema,
  fitur_header: recordArrayItemSchema,
  harga_header: recordArrayItemSchema,
  tentang_header: recordArrayItemSchema,
  features: z.array(recordArrayItemSchema).max(100),
  workflows: z.array(recordArrayItemSchema).max(50),
  faqs: z.array(recordArrayItemSchema).max(100),
  owners: z.array(recordArrayItemSchema).max(50),
  testimonials: z.array(recordArrayItemSchema).max(100),
  sectors: z.array(recordArrayItemSchema).max(50),
  local_pride: recordArrayItemSchema,
  cta_banner: recordArrayItemSchema,
  about: recordArrayItemSchema,
  whatsapp: recordArrayItemSchema,
  footer: recordArrayItemSchema,
}

const VALID_SECTIONS = Object.keys(SECTION_SCHEMAS)

const EMPTY_HERO = { badge_text: "", headline: "", subheadline: "", cta_primary: "", cta_secondary: "" }
const EMPTY_INTRO = { badge: "", title: "", description: "" }
const EMPTY_TECH_INTRO = { badge: "", title: "", description: "", cta_label: "" }
const EMPTY_LOCAL_PRIDE = { badge: "", title: "", description: "" }
const EMPTY_CTA_BANNER = { title: "", description: "", button_primary_text: "", button_secondary_text: "" }
const EMPTY_ABOUT = { title: "", description: "", mission: "", founded: "", image: "" }
const EMPTY_WHATSAPP = { phone: "", message: "", label: "", is_active: true }
const EMPTY_FOOTER = { brand_name: "", description: "", copyright: "" }

function parseLandingPayload(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}
}

/** Reads the single `sacms-landing-page` entry and reshapes it per section. */
export async function getCmsLandingDataAction() {
  const { error } = await requireSuperAdmin()
  if (error) return { error }

  try {
    const singleType = await db.singleType.findFirst({
      where: { slug: LANDING_PAGE_SLUG, tenantId: null },
    })
    if (!singleType) return { error: "Content type sacms-landing-page tidak ditemukan" }

    const assignment = await db.tenantSingleTypeAssignment.findFirst({
      where: { singleTypeId: singleType.id, tenantId: null },
    })

    const lp: Record<string, unknown> = refreshLandingCopy(parseLandingPayload(assignment?.data), DEFAULT_CMS_LANDING_JSON)

    return {
      data: {
        hero: lp.hero ?? EMPTY_HERO,
        templates_intro: lp.templates_intro ?? EMPTY_INTRO,
        ai_agent_frontend: lp.ai_agent_frontend ?? EMPTY_INTRO,
        tech_intro: lp.tech_intro ?? EMPTY_TECH_INTRO,
        fitur_header: lp.fitur_header ?? EMPTY_INTRO,
        harga_header: lp.harga_header ?? EMPTY_INTRO,
        tentang_header: lp.tentang_header ?? EMPTY_INTRO,
        features: lp.features ?? [],
        workflows: lp.workflows ?? [],
        faqs: lp.faqs ?? [],
        owners: lp.owners ?? [],
        testimonials: lp.testimonials ?? [],
        sectors: lp.sectors ?? [],
        local_pride: lp.local_pride ?? EMPTY_LOCAL_PRIDE,
        cta_banner: lp.cta_banner ?? EMPTY_CTA_BANNER,
        about: lp.about ?? EMPTY_ABOUT,
        whatsapp: lp.whatsapp ?? EMPTY_WHATSAPP,
        footer: lp.footer ?? EMPTY_FOOTER,
      },
      hasEntry: !!assignment,
    }
  } catch (err: unknown) {
    console.error("Error fetching CMS landing data:", err)
    return { error: err instanceof Error ? err.message : "Internal server error" }
  }
}

/** Saves one section's value back into the shared landing-page JSON blob with Zod validation. */
export async function updateCmsLandingSectionAction(section: string, value: unknown) {
  const { session, error } = await requireSuperAdmin()
  if (error) return { error }

  if (!VALID_SECTIONS.includes(section)) return { error: "Invalid section" }
  const validated = SECTION_SCHEMAS[section].safeParse(value)
  if (!validated.success) {
    return { error: validated.error.issues[0]?.message || `Format data section "${section}" tidak valid.` }
  }

  try {
    const singleType = await db.singleType.findFirst({
      where: { slug: LANDING_PAGE_SLUG, tenantId: null },
    })
    if (!singleType) return { error: "Content type sacms-landing-page tidak ditemukan" }

    const existing = await db.tenantSingleTypeAssignment.findFirst({
      where: { singleTypeId: singleType.id, tenantId: null },
    })
    const lp = { ...parseLandingPayload(existing?.data), [section]: validated.data }

    if (existing) {
      await db.tenantSingleTypeAssignment.update({
        where: { id: existing.id },
        data: { data: lp as any, enabled: true, publishedAt: new Date() },
      })
    } else {
      await db.tenantSingleTypeAssignment.create({
        data: {
          tenantId: null,
          singleTypeId: singleType.id,
          enabled: true,
          publishedAt: new Date(),
          data: lp as any,
        },
      })
    }

    revalidateMarketingPages()

    logAudit({
      userId: session!.user.id,
      action: AuditAction.CONTENT_UPDATED,
      entity: "landing_page_section",
      entityId: section,
      data: { section },
    })

    return { success: true }
  } catch (err: unknown) {
    console.error("Error updating CMS landing section:", err)
    const message = err instanceof Error ? err.message : ""
    const looksLikeRawDump = message.length > 200 || /^Invalid `|PrismaClient/.test(message)
    return {
      error: looksLikeRawDump
        ? "Gagal menyimpan: data tidak sesuai format yang diharapkan."
        : message || "Internal server error",
    }
  }
}

/** Batch-saves all provided landing page sections in a single DB write & single revalidation pass. */
export async function updateAllCmsLandingSectionsAction(sections: Record<string, unknown>) {
  const { session, error } = await requireSuperAdmin()
  if (error) return { error }

  if (!sections || typeof sections !== "object" || Array.isArray(sections)) {
    return { error: "Payload section tidak valid." }
  }

  const sanitizedSections: Record<string, unknown> = {}
  const updatedKeys: string[] = []

  for (const key of VALID_SECTIONS) {
    if (!(key in sections) || sections[key] === undefined) continue
    const parsed = SECTION_SCHEMAS[key].safeParse(sections[key])
    if (!parsed.success) {
      return {
        error: `Format section "${key}" tidak valid: ${parsed.error.issues[0]?.message || "periksa struktur JSON."}`,
      }
    }
    sanitizedSections[key] = parsed.data
    updatedKeys.push(key)
  }

  if (updatedKeys.length === 0) {
    return { error: "Tidak ada section valid untuk disimpan." }
  }

  try {
    const singleType = await db.singleType.findFirst({
      where: { slug: LANDING_PAGE_SLUG, tenantId: null },
    })
    if (!singleType) return { error: "Content type sacms-landing-page tidak ditemukan" }

    const existing = await db.tenantSingleTypeAssignment.findFirst({
      where: { singleTypeId: singleType.id, tenantId: null },
    })
    const lp = { ...parseLandingPayload(existing?.data), ...sanitizedSections }

    if (existing) {
      await db.tenantSingleTypeAssignment.update({
        where: { id: existing.id },
        data: { data: lp as any, enabled: true, publishedAt: new Date() },
      })
    } else {
      await db.tenantSingleTypeAssignment.create({
        data: {
          tenantId: null,
          singleTypeId: singleType.id,
          enabled: true,
          publishedAt: new Date(),
          data: lp as any,
        },
      })
    }

    revalidateMarketingPages()

    logAudit({
      userId: session!.user.id,
      action: AuditAction.CONTENT_UPDATED,
      entity: "landing_page_batch",
      data: { updatedSections: updatedKeys },
    })

    return { success: true, count: updatedKeys.length }
  } catch (err: unknown) {
    console.error("Error batch updating CMS landing sections:", err)
    return { error: "Gagal menyimpan seluruh section landing page." }
  }
}

// ─── Blog ("posts") ──────────────────────────────────────────────────────

export async function listCmsBlogPostsAction() {
  const { error } = await requireSuperAdmin()
  if (error) return { error }

  try {
    const contentType = await db.contentType.findFirst({
      where: { slug: BLOG_CONTENT_TYPE_SLUG, tenantId: null },
    })
    if (!contentType) return { error: "Content type posts tidak ditemukan" }

    const entries = await db.contentEntry.findMany({
      where: { contentTypeId: contentType.id, tenantId: null, deletedAt: null },
      orderBy: { createdAt: "desc" },
    })

    return {
      posts: entries.map((e) => ({
        id: e.id,
        status: e.status,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
        ...(typeof e.data === "object" && e.data !== null ? (e.data as Record<string, unknown>) : {}),
      })),
    }
  } catch (err: unknown) {
    console.error("Error listing CMS blog posts:", err)
    return { error: err instanceof Error ? err.message : "Internal server error" }
  }
}

const blogPostInputSchema = z.object({
  title: z.string().trim().min(1, "Judul wajib diisi").max(300),
  slug: z
    .string()
    .trim()
    .min(1, "Slug wajib diisi")
    .max(200)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug hanya boleh huruf kecil, angka, dan tanda hubung (-)."),
  content: z.string().max(500000).default(""),
  category: z.string().trim().min(1).max(60).default("Artikel"),
  cover_image: safeUrlString.default(""),
  excerpt: z.string().max(1000).optional(),
  author: z.string().max(120).optional(),
  is_featured: z.boolean().optional(),
})

const blogStatusSchema = z.enum(["DRAFT", "PUBLISHED"])

interface BlogPostInput {
  title: string
  slug: string
  content: string
  category: string
  cover_image: string
  excerpt?: string
  author?: string
  is_featured?: boolean
}

function normalizeNbsp(text: string): string {
  return text.replace(/&nbsp;/g, " ").replace(/\u00a0/g, " ")
}

function formatIndonesianDate(date: Date): string {
  return date.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })
}

export async function createCmsBlogPostAction(input: BlogPostInput, status: "DRAFT" | "PUBLISHED") {
  const { session, error } = await requireSuperAdmin()
  if (error) return { error }

  const parsedInput = blogPostInputSchema.safeParse(input)
  if (!parsedInput.success) {
    return { error: parsedInput.error.issues[0]?.message || "Data artikel tidak valid" }
  }
  const parsedStatus = blogStatusSchema.safeParse(status)
  if (!parsedStatus.success) {
    return { error: "Status artikel harus DRAFT atau PUBLISHED" }
  }

  const cleanInput = {
    ...parsedInput.data,
    title: normalizeNbsp(parsedInput.data.title),
    content: normalizeNbsp(parsedInput.data.content || ""),
    excerpt: parsedInput.data.excerpt ? normalizeNbsp(parsedInput.data.excerpt) : parsedInput.data.excerpt,
  }

  try {
    const contentType = await db.contentType.findFirst({
      where: { slug: BLOG_CONTENT_TYPE_SLUG, tenantId: null },
    })
    if (!contentType) return { error: "Content type posts tidak ditemukan" }

    const dup = await db.contentEntry.findFirst({
      where: {
        contentTypeId: contentType.id,
        tenantId: null,
        deletedAt: null,
        data: { path: ["slug"], equals: cleanInput.slug },
      },
    })
    if (dup) return { error: "Slug sudah digunakan oleh post lain" }

    const publishedAt = parsedStatus.data === "PUBLISHED" ? new Date() : null
    const entry = await db.contentEntry.create({
      data: {
        contentTypeId: contentType.id,
        tenantId: null,
        data: { ...cleanInput, date: publishedAt ? formatIndonesianDate(publishedAt) : null } as any,
        status: parsedStatus.data,
        publishedAt,
        createdBy: session!.user.id,
        updatedBy: session!.user.id,
      },
    })
    await db.contentEntry.update({ where: { id: entry.id }, data: { documentId: entry.id } })

    revalidatePath("/blog")
    revalidatePath(`/blog/${cleanInput.slug}`)

    logAudit({
      userId: session!.user.id,
      action: AuditAction.CONTENT_CREATED,
      entity: "content_entry",
      entityId: entry.id,
      data: { contentType: BLOG_CONTENT_TYPE_SLUG, slug: cleanInput.slug, status: parsedStatus.data },
    })

    return { success: true, id: entry.id }
  } catch (err: unknown) {
    console.error("Error creating CMS blog post:", err)
    return { error: err instanceof Error ? err.message : "Internal server error" }
  }
}

export async function updateCmsBlogPostAction(id: string, input: BlogPostInput, status: "DRAFT" | "PUBLISHED") {
  const { session, error } = await requireSuperAdmin()
  if (error) return { error }

  const parsedInput = blogPostInputSchema.safeParse(input)
  if (!parsedInput.success) {
    return { error: parsedInput.error.issues[0]?.message || "Data artikel tidak valid" }
  }
  const parsedStatus = blogStatusSchema.safeParse(status)
  if (!parsedStatus.success) {
    return { error: "Status artikel harus DRAFT atau PUBLISHED" }
  }

  const cleanInput = {
    ...parsedInput.data,
    title: normalizeNbsp(parsedInput.data.title),
    content: normalizeNbsp(parsedInput.data.content || ""),
    excerpt: parsedInput.data.excerpt ? normalizeNbsp(parsedInput.data.excerpt) : parsedInput.data.excerpt,
  }

  try {
    const contentType = await db.contentType.findFirst({
      where: { slug: BLOG_CONTENT_TYPE_SLUG, tenantId: null },
    })
    if (!contentType) return { error: "Content type posts tidak ditemukan" }

    const existing = await db.contentEntry.findFirst({
      where: { id, contentTypeId: contentType.id, tenantId: null, deletedAt: null },
    })
    if (!existing) return { error: "Post tidak ditemukan" }

    const dup = await db.contentEntry.findFirst({
      where: {
        contentTypeId: contentType.id,
        tenantId: null,
        deletedAt: null,
        id: { not: id },
        data: { path: ["slug"], equals: cleanInput.slug },
      },
    })
    if (dup) return { error: "Slug sudah digunakan oleh post lain" }

    const oldSlug = (existing.data as Record<string, unknown> | null)?.slug as string | undefined
    const publishedAt = parsedStatus.data === "PUBLISHED" ? existing.publishedAt ?? new Date() : null

    await db.contentEntry.update({
      where: { id },
      data: {
        data: { ...cleanInput, date: publishedAt ? formatIndonesianDate(publishedAt) : null } as any,
        status: parsedStatus.data,
        publishedAt,
        updatedBy: session!.user.id,
      },
    })

    revalidatePath("/blog")
    revalidatePath(`/blog/${cleanInput.slug}`)
    if (oldSlug && oldSlug !== cleanInput.slug) revalidatePath(`/blog/${oldSlug}`)

    logAudit({
      userId: session!.user.id,
      action: AuditAction.CONTENT_UPDATED,
      entity: "content_entry",
      entityId: id,
      data: { contentType: BLOG_CONTENT_TYPE_SLUG, slug: cleanInput.slug, status: parsedStatus.data },
    })

    return { success: true }
  } catch (err: unknown) {
    console.error("Error updating CMS blog post:", err)
    return { error: err instanceof Error ? err.message : "Internal server error" }
  }
}

export async function deleteCmsBlogPostAction(id: string) {
  const { session, error } = await requireSuperAdmin()
  if (error) return { error }

  try {
    const contentType = await db.contentType.findFirst({
      where: { slug: BLOG_CONTENT_TYPE_SLUG, tenantId: null },
    })
    if (!contentType) return { error: "Content type posts tidak ditemukan" }

    const existing = await db.contentEntry.findFirst({
      where: { id, contentTypeId: contentType.id, tenantId: null, deletedAt: null },
    })
    if (!existing) return { error: "Post tidak ditemukan" }

    await db.contentEntry.update({ where: { id }, data: { deletedAt: new Date() } })

    revalidatePath("/blog")
    const slug = (existing.data as Record<string, unknown> | null)?.slug as string | undefined
    if (slug) revalidatePath(`/blog/${slug}`)

    logAudit({
      userId: session!.user.id,
      action: AuditAction.CONTENT_DELETED,
      entity: "content_entry",
      entityId: id,
      data: { contentType: BLOG_CONTENT_TYPE_SLUG, slug },
    })

    return { success: true }
  } catch (err: unknown) {
    console.error("Error deleting CMS blog post:", err)
    return { error: err instanceof Error ? err.message : "Internal server error" }
  }
}
