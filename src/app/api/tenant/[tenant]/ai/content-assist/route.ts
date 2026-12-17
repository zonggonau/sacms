import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { withStaffAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { fieldAiActions, getFieldAiMode, isAiFieldEmpty } from "@/lib/content/field-ai"
import { isStudioFieldEnabled } from "@/lib/field-visibility"
import { aiFormContextSchema, aiFormTargetSchema, filterAiContext, isAiQuotaError, loadAiFormSchema, normalizeGeneratedField } from "@/lib/content/ai-form-schema"
import { formatBrandVoicePrompt, getTenantBrandVoice } from "@/lib/content/brand-voice"
import { rateLimit } from "@/lib/rate-limit"
import { getWorldLocaleLabel } from "@/lib/world-locales"

const DEFAULT_CONTENT_ASSIST_MODEL = "google/gemini-2.5-flash"

const assistSchema = z.object({
  action: z.enum(["generate", "improve", "summarize", "seo", "translate"]),
  form: aiFormTargetSchema,
  fieldSlug: z.string().min(1).max(128),
  prompt: z.string().trim().max(4000).optional(),
  content: z.string().max(24000).optional(),
  context: aiFormContextSchema.default({}),
  tone: z.enum(["formal", "casual", "persuasive", "technical", "neutral"]).optional(),
  targetLanguage: z.string().trim().min(2).max(20).regex(/^[a-z0-9_-]+$/i).optional(),
  model: z.string().trim().min(1).max(120).optional(),
})

const instructions = {
  generate: "Write a draft based on the supplied source and brief.",
  improve: "Improve clarity and grammar. Preserve names, facts and meaning.",
  summarize: "Summarize the provided text while preserving its key facts.",
  seo: "Suggest concise and accurate search metadata using the supplied source.",
  translate: "Translate the provided text accurately while preserving formatting, tone, names, and facts.",
}

export const POST = withStaffAuth(async (request, _context, { access, session }) => {
  const rl = await rateLimit(`ai:content-assist:${session.user.id}`, { limit: 20, windowSeconds: 60 })
  if (!rl.success) {
    return apiError("rate_limited", { message: "Terlalu banyak permintaan AI. Tunggu sebentar lalu coba lagi." })
  }

  const parsed = await readJson(request, assistSchema)
  if (!parsed.ok) return parsed.response
  const { action, form, fieldSlug, tone, prompt, content, targetLanguage, model: requestedModel } = parsed.data
  const definition = await loadAiFormSchema(form, access)
  if (!definition) return apiError("not_found", { message: "Formulir tidak tersedia untuk AI Assist." })

  const field = definition.fields.find((item) => item.slug === fieldSlug && isStudioFieldEnabled(item))
  const allowedActions = field ? fieldAiActions(field, form) : []
  const actionAllowed = action === "translate"
    ? Boolean(field && allowedActions.length > 0 && field.type !== "seo")
    : allowedActions.includes(action)
  if (!field || !actionAllowed) {
    return apiError("validation", { message: "Aksi AI ini tidak tersedia untuk field tersebut." })
  }

  const context = filterAiContext(
    definition.fields.filter((item) => getFieldAiMode(item, form) !== "off"),
    parsed.data.context,
  )
  const polishOnly = getFieldAiMode(field, form) === "polish"
  const hasContent = !isAiFieldEmpty(content)
  if (
    (action === "generate" && !prompt && Object.keys(context).length === 0) ||
    (action !== "generate" && action !== "seo" && !hasContent) ||
    (action === "seo" && !hasContent && (polishOnly || (!prompt && Object.keys(context).length === 0)))
  ) {
    return apiError("validation", { message: "Isi teks atau informasi sumber terlebih dahulu." })
  }

  const titleAlternatives = field.type === "text" && action === "generate"
  const seo = action === "seo"
  const rule = polishOnly
    ? "Only refine existing wording in its original language. Do not add information."
    : "Use only supplied facts. Do not invent prices, dates, places, names, certification, or other claims."
  const resolvedTargetLang = targetLanguage ? getWorldLocaleLabel(targetLanguage) : "Bahasa Indonesia"
  const languageRule = action === "translate"
    ? `Translate into natural ${resolvedTargetLang}.`
    : "Write in the language of the brief and the existing content unless polishing existing wording."
  const format = seo
    ? 'Return JSON with "meta_title" (max 60 chars) and "meta_description" (max 160 chars).'
    : titleAlternatives
      ? 'Return JSON with "suggestions", an array of three short, distinct single-line alternatives.'
      : field.type === "richText"
        ? "Return simple HTML. Preserve paragraph, heading, and list structure. Do not add images or links."
        : "Return only the resulting text without commentary."

  const brandVoice = await getTenantBrandVoice(access.tenantId)
  const brandVoiceRule = formatBrandVoicePrompt(brandVoice)

  try {
    const aiMod = await import("@/lib/ai")
    const { safeGenerateContent } = aiMod
    let selectedModel = DEFAULT_CONTENT_ASSIST_MODEL
    if (requestedModel && requestedModel !== DEFAULT_CONTENT_ASSIST_MODEL) {
      const catalog = typeof aiMod.fetchGatewayLanguageModels === "function"
        ? await aiMod.fetchGatewayLanguageModels().catch(() => [])
        : []
      const allowed = catalog.length === 0
        ? requestedModel === DEFAULT_CONTENT_ASSIST_MODEL || requestedModel === "openai/gpt-4o" || requestedModel === "openai/gpt-4o-mini"
        : catalog.some((m) => m.value === requestedModel)
      if (!allowed) {
        return apiError("validation", { message: "Model AI tidak dikenal. Pilih salah satu dari daftar model yang tersedia." })
      }
      selectedModel = requestedModel
    }
    const result = await safeGenerateContent(
      [instructions[action], rule, languageRule, brandVoiceRule, format].filter(Boolean).join(" "),
      JSON.stringify({ field: field.name, tone: tone ?? brandVoice.tone, prompt: polishOnly ? undefined : prompt, content, context: polishOnly ? undefined : context }),
      {
        tenantId: access.tenantId,
        userId: session.user.id,
        creditsCost: 1,
        refundOnFailure: true,
        action: "content_assist_" + action,
        overrideModel: selectedModel,
        responseFormat: seo || titleAlternatives ? "json_object" : "text",
        maxTokens: seo || titleAlternatives ? 500 : 2500,
      },
    )

    let modelOutput: any = result.text
    if (seo || titleAlternatives) {
      try {
        modelOutput = JSON.parse(result.text)
      } catch {
        const { refundUserAiCredits } = await import("@/lib/plan-enforcement")
        await refundUserAiCredits(session.user.id, 1).catch(() => {})
        return apiError("validation", { message: "AI tidak menghasilkan format yang valid. Coba ulangi lagi." })
      }
    }
    const choices: unknown[] = titleAlternatives && Array.isArray(modelOutput?.suggestions)
      ? modelOutput.suggestions.slice(0, 3)
      : [modelOutput]
    const suggestions = choices.flatMap((choice) => {
      const value = normalizeGeneratedField(field, choice)
      return value === null ? [] : [value]
    })
    if (suggestions.length === 0) {
      const { refundUserAiCredits } = await import("@/lib/plan-enforcement")
      await refundUserAiCredits(session.user.id, 1).catch(() => {})
      return apiError("validation", { message: "AI tidak menghasilkan saran yang sesuai. Coba tambahkan informasi sumber." })
    }

    return NextResponse.json({ success: true, suggestions })
  } catch (error) {
    if (isAiQuotaError(error)) return apiError("rate_limited", { message: "Kredit atau kuota AI tidak mencukupi." })
    console.error("[AI Assist] Generation failed", error instanceof Error ? error.name : "Unknown")
    return apiError("internal", { status: 503, message: "AI Assist sedang tidak tersedia. Isi field tetap seperti sebelumnya." })
  }
}, { minRole: "editor" })
