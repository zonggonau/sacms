import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import { revalidateTag } from "next/cache"
import { SACMS_TAG, cacheEnabled, webhookSecret } from "./cache"

// SaCMS signs the raw JSON body with HMAC-SHA256 and sends the result as
// `X-Webhook-Signature: sha256=<hex>`. Verify against the raw body, before
// parsing it, because re-serializing the JSON can change the bytes.
export function verifyWebhookSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false
  const expected = createHmac("sha256", secret).update(rawBody).digest()
  const received = Buffer.from(header.slice("sha256=".length), "hex")
  if (received.length !== expected.length) return false
  return timingSafeEqual(received, expected)
}

// Events that mean published content changed. The "before*" events are sync
// hooks that run before a write, so they never mean the site needs a refresh.
export function isContentChangeEvent(event: string | null): boolean {
  if (!event) return false
  if (event.includes(".before")) return false
  return event.startsWith("content.") || event.startsWith("media.") || event.startsWith("single.")
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

/**
 * Route handler for the SaCMS webhook. In app/api/revalidate/route.ts:
 *
 *   export const POST = createRevalidateHandler()
 */
export function createRevalidateHandler(): (request: Request) => Promise<Response> {
  return async function POST(request: Request): Promise<Response> {
    const secret = webhookSecret()
    if (!secret) return json({ error: "Webhook belum dikonfigurasi (SACMS_WEBHOOK_SECRET kosong)." }, 503)
    const rawBody = await request.text()
    if (!verifyWebhookSignature(rawBody, request.headers.get("x-webhook-signature"), secret)) {
      return json({ error: "Tanda tangan tidak valid." }, 401)
    }
    const event = request.headers.get("x-webhook-event")
    if (!isContentChangeEvent(event)) {
      return json({ revalidated: false, event, reason: "Event ini tidak mengubah konten publik." })
    }
    if (!cacheEnabled()) {
      return json({ revalidated: false, event, reason: "Cache tidak aktif (SACMS_CACHE bukan 1); konten sudah dibaca langsung." })
    }
    // A webhook is not a Server Action, so updateTag is not available here.
    // { expire: 0 } makes the next request read SaCMS instead of stale data.
    revalidateTag(SACMS_TAG, { expire: 0 })
    return json({ revalidated: true, event, tag: SACMS_TAG })
  }
}
