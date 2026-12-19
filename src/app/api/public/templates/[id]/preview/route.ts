import { NextRequest, NextResponse } from "next/server"
import { getClientIp } from "@/lib/client-ip"
import { db } from "@/lib/database"
import { canRetryPreview, isPreviewStale, refreshTemplatePreview, refreshTemplatePreviewInBackground } from "@/lib/infrastructure/template-preview"
import { buildMediaResponse } from "@/lib/media-http"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { readFromStorage } from "@/lib/r2"

/**
 * GET /api/public/templates/:id/preview: the stored screenshot of a template's
 * demo. No login: the demo itself is a public website. Drafts are served too,
 * the admin catalog shows them by the same address.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const notAvailable = () =>
    NextResponse.json({ error: "Preview not available" }, { status: 404, headers: { "Cache-Control": "public, max-age=60" } })

  try {
    const limit = await rateLimit(`public:template-preview:${getClientIp(request)}`, RATE_LIMITS.publicApi)
    if (!limit.success) return NextResponse.json({ error: "Rate limit exceeded. Try again later." }, { status: 429 })

    const template = await db.websiteTemplate.findFirst({
      where: { id, deletedAt: null },
      select: { demoUrl: true, demoDeployedAt: true, previewImageKey: true, previewCapturedAt: true },
    })
    if (!template?.demoUrl) return notAvailable()

    let key = template.previewImageKey
    let stored = key ? await readFromStorage(key) : null
    if (stored) {
      // Show the old picture now; the next visitor gets the new one.
      if (isPreviewStale(template) && canRetryPreview(id)) refreshTemplatePreviewInBackground(id)
    } else {
      if (!canRetryPreview(id)) return notAvailable()
      key = await refreshTemplatePreview(id)
      stored = await readFromStorage(key)
    }
    if (!key || !stored) return notAvailable()

    return buildMediaResponse(request, stored.buffer, key, "image/webp", "public, max-age=600")
  } catch (error) {
    console.warn(`[api/public/templates/preview] ${id}:`, error instanceof Error ? error.message : error)
    return notAvailable()
  }
}
