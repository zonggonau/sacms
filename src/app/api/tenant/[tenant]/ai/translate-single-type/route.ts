import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { withStaffAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { getTenantDb } from "@/lib/database"
import { readSingleTypeAssignment } from "@/lib/single-type-publication"
import { isAiQuotaError } from "@/lib/content/ai-form-schema"
import { formatBrandVoicePrompt, getTenantBrandVoice } from "@/lib/content/brand-voice"
import { rateLimit } from "@/lib/rate-limit"
import { getWorldLocaleLabel } from "@/lib/world-locales"

const DEFAULT_MODEL = "google/gemini-2.5-flash"
const TRANSLATE_LOCALE_CREDIT_COST = 2

const TRANSLATABLE_TYPES = new Set([
  "text",
  "textarea",
  "richText",
  "markdown",
  "seo",
  "button",
  "component",
  "repeater",
  "dynamic_zone",
  "tags",
])

const translateSingleTypeSchema = z.object({
  singleTypeSlug: z.string().trim().min(1).max(128),
  sourceLocale: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,20}$/).default("id"),
  targetLocale: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,20}$/),
  targetLanguageName: z.string().trim().min(1).max(80).optional(),
  model: z.string().trim().min(1).max(120).optional(),
})

function resolveLanguageLabel(code: string, customName?: string): string {
  return getWorldLocaleLabel(code, customName)
}

function hasTranslatableContent(val: unknown): boolean {
  if (val == null) return false
  if (typeof val === "string") return val.trim().length > 0
  if (Array.isArray(val)) return val.length > 0
  if (typeof val === "object") return Object.keys(val as Record<string, unknown>).length > 0
  return false
}

export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const rl = await rateLimit(`ai:translate-single-type:${session.user.id}`, { limit: 10, windowSeconds: 60 })
    if (!rl.success) {
      return apiError("rate_limited", { message: "Terlalu banyak permintaan generate locale. Tunggu sebentar lalu coba lagi." })
    }

    const parsed = await readJson(request, translateSingleTypeSchema)
    if (!parsed.ok) return parsed.response
    const { singleTypeSlug, sourceLocale, targetLocale, targetLanguageName, model: requestedModel } = parsed.data

    if (sourceLocale === targetLocale) {
      return apiError("validation", { message: "Locale sumber dan target harus berbeda." })
    }

    const tenantDb = await getTenantDb(access.tenant.slug)
    const singleType = await tenantDb.singleType.findFirst({
      where: {
        slug: singleTypeSlug,
        draftTemplateId: null,
        OR: [
          { tenantId: access.tenantId },
          { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
        ],
      },
      include: { schemaFields: { orderBy: { order: "asc" } } },
      orderBy: { tenantId: { sort: "desc", nulls: "last" } },
    })
    if (!singleType) {
      return apiError("not_found", { message: "Single Type tidak ditemukan." })
    }

    const sourceAssignment = await tenantDb.tenantSingleTypeAssignment.findUnique({
      where: {
        tenantId_singleTypeId_locale: {
          tenantId: access.tenantId,
          singleTypeId: singleType.id,
          locale: sourceLocale,
        },
      },
    })

    const sourceData = sourceAssignment ? readSingleTypeAssignment(sourceAssignment, true).data : {}
    if (!sourceData || Object.keys(sourceData).length === 0) {
      return apiError("validation", {
        message: `Konten pada bahasa sumber (${resolveLanguageLabel(sourceLocale)}) masih kosong. Isi dan simpan dulu sebelum generate locale.`,
      })
    }

    // Separate translatable fields from non-translatable technical/media fields
    const payloadToTranslate: Record<string, unknown> = {}
    const copiedBase: Record<string, unknown> = { ...sourceData }
    const fieldTypeBySlug = new Map(singleType.schemaFields.map((f) => [f.slug, f.type]))

    for (const [slug, val] of Object.entries(sourceData)) {
      const fType = fieldTypeBySlug.get(slug)
      if (!fType || !TRANSLATABLE_TYPES.has(fType)) continue
      if (hasTranslatableContent(val)) {
        payloadToTranslate[slug] = val
      }
    }

    const translatableKeys = Object.keys(payloadToTranslate)
    if (translatableKeys.length === 0) {
      return NextResponse.json({
        success: true,
        sourceLocale,
        targetLocale,
        translatedCount: 0,
        data: copiedBase,
      })
    }

    const targetLabel = resolveLanguageLabel(targetLocale, targetLanguageName)
    const sourceLabel = resolveLanguageLabel(sourceLocale)
    const brandVoice = await getTenantBrandVoice(access.tenantId)
    const brandVoiceRule = formatBrandVoicePrompt(brandVoice)

    try {
      const { safeGenerateContent, fetchGatewayLanguageModels } = await import("@/lib/ai")
      let selectedModel = DEFAULT_MODEL
      if (requestedModel && requestedModel !== DEFAULT_MODEL) {
        const catalog = await fetchGatewayLanguageModels().catch(() => [])
        const allowed = catalog.length === 0
          ? requestedModel === DEFAULT_MODEL || requestedModel === "openai/gpt-4o" || requestedModel === "openai/gpt-4o-mini"
          : catalog.some((m) => m.value === requestedModel)
        if (!allowed) {
          return apiError("validation", { message: "Model AI tidak dikenal. Pilih salah satu dari daftar model yang tersedia." })
        }
        selectedModel = requestedModel
      }

      const systemPrompt = [
        `You are a professional website localization translator. Translate the user-facing text values inside the provided JSON object from ${sourceLabel} into natural, idiomatic ${targetLabel}.`,
        "Return ONLY a valid JSON object with the EXACT same top-level keys and nested structure (arrays, objects, component fields, SEO keys like meta_title/meta_description).",
        "STRICT RULES:",
        "- Keep all object keys, slugs, URLs, paths (/about, https://...), email addresses, phone numbers, hex colors, icon names, and HTML tags intact.",
        "- Only translate human-readable copy (titles, descriptions, labels, richText content, button text, SEO meta_title/meta_description, tags).",
        "- Preserve brand names unless naturally localized.",
        brandVoiceRule,
      ]
        .filter(Boolean)
        .join(" ")

      const result = await safeGenerateContent(
        systemPrompt,
        JSON.stringify({
          page: singleType.name,
          sourceLocale: sourceLabel,
          targetLocale: targetLabel,
          fields: payloadToTranslate,
        }),
        {
          tenantId: access.tenantId,
          userId: session.user.id,
          creditsCost: TRANSLATE_LOCALE_CREDIT_COST,
          refundOnFailure: true,
          action: "translate_single_type_locale",
          overrideModel: selectedModel,
          responseFormat: "json_object",
          maxTokens: 4000,
        },
      )

      let parsedTranslation: Record<string, unknown> | null = null
      try {
        const raw = JSON.parse(result.text)
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          parsedTranslation = (raw.fields && typeof raw.fields === "object" && !Array.isArray(raw.fields)
            ? raw.fields
            : raw) as Record<string, unknown>
        }
      } catch {
        parsedTranslation = null
      }

      if (!parsedTranslation) {
        const { refundUserAiCredits } = await import("@/lib/plan-enforcement")
        await refundUserAiCredits(session.user.id, TRANSLATE_LOCALE_CREDIT_COST).catch(() => {})
        return apiError("validation", { message: "AI tidak mengembalikan format JSON terjemahan yang valid. Coba ulangi lagi." })
      }

      let translatedCount = 0
      const merged: Record<string, unknown> = { ...copiedBase }
      for (const key of translatableKeys) {
        if (key in parsedTranslation && parsedTranslation[key] !== undefined && parsedTranslation[key] !== null) {
          merged[key] = parsedTranslation[key]
          translatedCount++
        }
      }

      return NextResponse.json({
        success: true,
        sourceLocale,
        targetLocale,
        model: selectedModel,
        translatedCount,
        data: merged,
      })
    } catch (error) {
      if (isAiQuotaError(error)) {
        return apiError("rate_limited", { message: "Kredit atau kuota AI tidak mencukupi." })
      }
      console.error("[Translate Single Type] Generation failed", error instanceof Error ? error.name : "Unknown")
      return apiError("internal", { status: 503, message: "Generate locale AI sedang tidak tersedia. Coba beberapa saat lagi." })
    }
  },
  { minRole: "admin" },
)
