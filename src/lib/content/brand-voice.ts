import { z } from "zod/v4"
import { db } from "@/lib/database"

export const brandVoiceSchema = z.object({
  brandName: z.string().trim().max(120).optional().default(""),
  tone: z.enum(["formal", "casual", "persuasive", "technical", "neutral"]).optional().default("neutral"),
  audience: z.string().trim().max(300).optional().default(""),
  language: z.enum(["id", "en", "auto"]).optional().default("auto"),
  guidelines: z.string().trim().max(1000).optional().default(""),
  forbiddenTerms: z.array(z.string().trim().min(1).max(80)).max(30).optional().default([]),
})

export type BrandVoiceConfig = z.infer<typeof brandVoiceSchema>

export const DEFAULT_BRAND_VOICE: BrandVoiceConfig = {
  brandName: "",
  tone: "neutral",
  audience: "",
  language: "auto",
  guidelines: "",
  forbiddenTerms: [],
}

export function extractBrandVoiceFromSettings(settings: unknown): BrandVoiceConfig {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return { ...DEFAULT_BRAND_VOICE }
  }
  const raw = (settings as Record<string, unknown>).brandVoice
  const parsed = brandVoiceSchema.safeParse(raw)
  return parsed.success ? parsed.data : { ...DEFAULT_BRAND_VOICE }
}

export async function getTenantBrandVoice(tenantId: string): Promise<BrandVoiceConfig> {
  try {
    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, settings: true },
    })
    const voice = extractBrandVoiceFromSettings(tenant?.settings)
    if (!voice.brandName && tenant?.name) {
      return { ...voice, brandName: tenant.name }
    }
    return voice
  } catch {
    return { ...DEFAULT_BRAND_VOICE }
  }
}

export function formatBrandVoicePrompt(voice: BrandVoiceConfig): string {
  const lines: string[] = []
  if (voice.brandName) lines.push(`Brand: ${voice.brandName}.`)
  if (voice.tone && voice.tone !== "neutral") lines.push(`Preferred editorial tone: ${voice.tone}.`)
  if (voice.audience) lines.push(`Target audience: ${voice.audience}.`)
  if (voice.language === "id") lines.push("Primary output language: Indonesian (Bahasa Indonesia).")
  else if (voice.language === "en") lines.push("Primary output language: English.")
  if (voice.guidelines) lines.push(`Style guidelines: ${voice.guidelines}.`)
  if (voice.forbiddenTerms.length > 0) {
    lines.push(`Never use these terms: ${voice.forbiddenTerms.join(", ")}.`)
  }
  return lines.length > 0 ? `Workspace Brand Voice: ${lines.join(" ")}` : ""
}
