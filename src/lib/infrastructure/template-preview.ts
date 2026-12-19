import "server-only"

import sharp from "sharp"
import { db } from "@/lib/database"
import { deleteFromStorage, storeTemplatePreview } from "@/lib/r2"

/**
 * The picture on a Website Template card: a screenshot of the template's demo,
 * taken by Microlink and kept in SaCMS's own storage.
 *
 * Cards used to load Microlink directly. Its free plan allows 5 requests a day
 * per visitor (cached pictures count too) and keeps a bad capture for 24 hours,
 * so one capture taken while photos failed to load stayed on every card.
 */
const CAPTURE_TIMEOUT_MS = 60_000
const MAX_CAPTURE_BYTES = 20 * 1024 * 1024
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const RETRY_AFTER_FAILURE_MS = 30 * 60 * 1000

export class TemplatePreviewError extends Error {}

interface PreviewState {
  demoUrl: string | null
  demoDeployedAt: Date | null
  previewCapturedAt: Date | null
}

const running = new Map<string, Promise<string>>()
const failedAt = new Map<string, number>()

/** Older than the demo it shows, or older than a week (demo content changes without a deploy). */
export function isPreviewStale(template: PreviewState, now = Date.now()): boolean {
  if (!template.previewCapturedAt) return true
  const captured = template.previewCapturedAt.getTime()
  return captured < (template.demoDeployedAt?.getTime() ?? 0) || now - captured > MAX_AGE_MS
}

/** Visitors must not use up the daily captures by reloading a page whose capture just failed. */
export function canRetryPreview(templateId: string, now = Date.now()): boolean {
  return now - (failedAt.get(templateId) ?? 0) > RETRY_AFTER_FAILURE_MS
}

async function takeScreenshot(demoUrl: string): Promise<Buffer> {
  // Microlink keeps a capture per address for 24 hours; a new query asks for a new one.
  const target = new URL(demoUrl)
  target.searchParams.set("sacms_preview", String(Date.now()))
  const params = new URLSearchParams({
    url: target.toString(),
    screenshot: "true",
    meta: "false",
    embed: "screenshot.url",
    colorScheme: "light",
    // Wait for the photos, not only for the HTML.
    waitUntil: "networkidle0",
    "viewport.width": "1280",
    "viewport.height": "800",
  })

  const res = await fetch(`https://api.microlink.io/?${params}`, {
    signal: AbortSignal.timeout(CAPTURE_TIMEOUT_MS),
    cache: "no-store",
  })
  if (res.status === 429) {
    throw new TemplatePreviewError("Batas harian layanan tangkapan layar sudah habis. Coba lagi besok.")
  }
  if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) {
    throw new TemplatePreviewError(`Layanan tangkapan layar gagal (HTTP ${res.status}).`)
  }
  const image = Buffer.from(await res.arrayBuffer())
  if (image.length === 0 || image.length > MAX_CAPTURE_BYTES) {
    throw new TemplatePreviewError("Ukuran hasil tangkapan layar tidak wajar.")
  }
  return image
}

async function capture(templateId: string): Promise<string> {
  const template = await db.websiteTemplate.findUnique({
    where: { id: templateId },
    select: { demoUrl: true, previewImageKey: true },
  })
  if (!template?.demoUrl) throw new TemplatePreviewError("Template ini belum punya demo.")

  const capturedAt = new Date()
  const screenshot = await takeScreenshot(template.demoUrl)
  const image = await sharp(screenshot).resize(1200, undefined, { withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()
  const key = await storeTemplatePreview(templateId, image)
  await db.websiteTemplate.update({
    where: { id: templateId },
    data: { previewImageKey: key, previewCapturedAt: capturedAt },
  })
  if (template.previewImageKey) {
    await deleteFromStorage(template.previewImageKey).catch((err) => console.warn("[template-preview] Old image not deleted:", err))
  }
  return key
}

/** Takes a new screenshot and stores it. Calls for the same template share one capture. */
export function refreshTemplatePreview(templateId: string): Promise<string> {
  const current = running.get(templateId)
  if (current) return current
  const job = capture(templateId)
    .then((key) => {
      failedAt.delete(templateId)
      return key
    })
    .catch((err) => {
      failedAt.set(templateId, Date.now())
      throw err
    })
    .finally(() => running.delete(templateId))
  running.set(templateId, job)
  return job
}

/** For callers that must not wait or fail because of the picture. */
export function refreshTemplatePreviewInBackground(templateId: string): void {
  refreshTemplatePreview(templateId).catch((err) =>
    console.warn(`[template-preview] Capture failed for ${templateId}:`, err?.message || err),
  )
}
