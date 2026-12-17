import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { fetchGatewayLanguageModels, type GatewayModelOption } from "@/lib/ai"

export const DEFAULT_SMART_FILL_MODEL = "google/gemini-2.5-flash"

const FALLBACK_MODELS: GatewayModelOption[] = [
  { value: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash", provider: "google" },
  { value: "openai/gpt-4o", label: "GPT-4o", provider: "openai" },
  { value: "openai/gpt-4o-mini", label: "GPT-4o Mini", provider: "openai" },
]

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const models = await fetchGatewayLanguageModels()
    const list = models.length > 0 ? models : FALLBACK_MODELS
    const hasDefault = list.some((m) => m.value === DEFAULT_SMART_FILL_MODEL)
    const normalized = hasDefault
      ? list
      : [{ value: DEFAULT_SMART_FILL_MODEL, label: "Gemini 2.5 Flash", provider: "google" }, ...list]

    return NextResponse.json({
      defaultModel: DEFAULT_SMART_FILL_MODEL,
      models: normalized,
    })
  } catch {
    return NextResponse.json({
      defaultModel: DEFAULT_SMART_FILL_MODEL,
      models: FALLBACK_MODELS,
      fallback: true,
    })
  }
}
