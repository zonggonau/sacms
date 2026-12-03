import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { getTenantDb } from "@/lib/database"
import { withStaffAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"
import { isAiQuotaError } from "@/lib/content/ai-form-schema"
import { formatBrandVoicePrompt, getTenantBrandVoice } from "@/lib/content/brand-voice"
import { rateLimit } from "@/lib/rate-limit"

const analyzeSchema = z.object({
  mediaId: z.string().min(1).max(128),
  language: z.enum(["id", "en"]).optional(),
})

export const POST = withStaffAuth(async (request, context, { access, session }) => {
  if (!roleHasPermission(access.role, PERMISSIONS.MEDIA_UPLOAD)) {
    return apiError("forbidden", { message: "Missing media.upload permission" })
  }

  const rl = await rateLimit(`ai:media-analyze:${session.user.id}`, { limit: 15, windowSeconds: 60 })
  if (!rl.success) {
    return apiError("rate_limited", { message: "Terlalu banyak permintaan AI Media. Coba lagi sebentar." })
  }

  const parsed = await readJson(request, analyzeSchema)
  if (!parsed.ok) return parsed.response

  const { tenant: tenantSlug } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)
  const media = await tenantDb.media.findFirst({
    where: { id: parsed.data.mediaId, tenantId: access.tenantId },
    select: {
      id: true,
      name: true,
      originalName: true,
      mimeType: true,
      width: true,
      height: true,
      alt: true,
      caption: true,
    },
  })
  if (!media) return apiError("not_found", { message: "Aset media tidak ditemukan." })

  const brandVoice = await getTenantBrandVoice(access.tenantId)
  const brandVoiceRule = formatBrandVoicePrompt(brandVoice)
  const targetLang = parsed.data.language ?? (brandVoice.language === "en" ? "en" : "id")
  const langInstruction =
    targetLang === "en"
      ? "Write in concise, natural English."
      : "Tulis dalam Bahasa Indonesia yang ringkas, jelas, dan alami."

  try {
    const { safeGenerateContent } = await import("@/lib/ai")
    const result = await safeGenerateContent(
      [
        "You are an SEO & accessibility specialist for a headless CMS.",
        "Generate an accessible, descriptive `alt` text (max 125 chars, no 'image of' prefix) and a helpful editorial `caption` (max 220 chars) for the media asset based strictly on its metadata.",
        brandVoiceRule,
        langInstruction,
        'Return valid JSON with keys "alt" and "caption".',
      ].filter(Boolean).join(" "),
      JSON.stringify({
        filename: media.originalName || media.name,
        displayName: media.name,
        mimeType: media.mimeType,
        dimensions: media.width && media.height ? `${media.width}x${media.height}` : undefined,
        existingAlt: media.alt || undefined,
        existingCaption: media.caption || undefined,
      }),
      {
        tenantId: access.tenantId,
        userId: session.user.id,
        creditsCost: 1,
        refundOnFailure: true,
        action: "media_analyze",
        responseFormat: "json_object",
        maxTokens: 350,
      },
    )

    let parsedOut: { alt?: unknown; caption?: unknown } | null = null
    try {
      parsedOut = JSON.parse(result.text)
    } catch {
      parsedOut = null
    }

    const alt = typeof parsedOut?.alt === "string" ? parsedOut.alt.trim().slice(0, 500) : ""
    const caption = typeof parsedOut?.caption === "string" ? parsedOut.caption.trim().slice(0, 1000) : ""

    if (!alt && !caption) {
      const { refundUserAiCredits } = await import("@/lib/plan-enforcement")
      await refundUserAiCredits(session.user.id, 1).catch(() => {})
      return apiError("validation", { message: "AI tidak menghasilkan saran alt-text yang valid." })
    }

    return NextResponse.json({ success: true, alt, caption })
  } catch (error) {
    if (isAiQuotaError(error)) {
      return apiError("rate_limited", { message: "Kredit atau kuota AI tidak mencukupi." })
    }
    console.error("[AI Media Analyze] failed:", error instanceof Error ? error.name : "Unknown")
    return apiError("internal", { status: 503, message: "AI Media Assistant sedang tidak tersedia." })
  }
})
