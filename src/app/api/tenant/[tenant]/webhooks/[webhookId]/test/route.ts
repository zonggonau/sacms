import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import crypto from "crypto"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { safeFetch } from "@/lib/safe-url"
import { decryptValueIfNeeded } from "@/lib/ssh-crypto"

export const POST = withStaffAuth(
  async (request, context, { access }) => {
    const { tenant: tenantSlug, webhookId } = await context.params
    const body = await request.json().catch(() => ({}))
    const event = body.event || "content.created"
    const customPayload = body.customPayload

    // Webhooks & WebhookLogs live in the primary platform DB (not dedicated BYODB).
    const webhook = await db.webhook.findFirst({
      where: { id: webhookId, tenantId: access.tenantId },
    })

    if (!webhook) {
      return apiError("not_found", { message: "Webhook not found" })
    }

    // Default mock payload based on event
    const defaultPayload = {
      event,
      timestamp: new Date().toISOString(),
      tenant: {
        id: access.tenantId,
        slug: tenantSlug,
      },
      data: {
        id: "entry_test_mock_123",
        contentType: "articles",
        title: "Contoh Artikel Uji Coba Webhook SaCMS",
        slug: "contoh-artikel-uji-coba-webhook",
        status: "PUBLISHED",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        publishedAt: new Date().toISOString(),
      },
    }

    const payloadToSend = customPayload || defaultPayload
    const payloadString = typeof payloadToSend === "string" ? payloadToSend : JSON.stringify(payloadToSend)

    // Build headers & HMAC signature using the exact same contract as production webhooks
    const deliveryId = crypto.randomUUID()
    const timestamp = new Date().toISOString()
    const requestHeaders: Record<string, string> = {}

    if (webhook.headers) {
      try {
        const parsed = typeof webhook.headers === "string" ? JSON.parse(webhook.headers) : webhook.headers
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            const lower = k.toLowerCase()
            if (
              lower === "host" ||
              lower === "content-length" ||
              lower === "transfer-encoding" ||
              lower === "connection" ||
              lower === "content-type" ||
              lower.startsWith("x-webhook-") ||
              lower.startsWith("x-sacms-")
            ) {
              continue
            }
            if (typeof v === "string") requestHeaders[k] = v
          }
        }
      } catch {
        // Ignore malformed stored custom headers
      }
    }

    requestHeaders["Content-Type"] = "application/json"
    requestHeaders["User-Agent"] = "SaCMS-Webhook/1.0"
    requestHeaders["X-Webhook-Event"] = event
    requestHeaders["X-Webhook-Timestamp"] = timestamp
    requestHeaders["X-Webhook-ID"] = webhook.id
    requestHeaders["X-Webhook-Delivery"] = deliveryId

    if (webhook.secret) {
      const plainSecret = decryptValueIfNeeded(webhook.secret)
      const signature = crypto
        .createHmac("sha256", plainSecret)
        .update(payloadString)
        .digest("hex")
      requestHeaders["X-Webhook-Signature"] = `sha256=${signature}`
    }

    // Perform live HTTP request via SSRF-safe DNS-pinned fetch
    const startTime = Date.now()
    let statusCode: number | null = null
    let statusText = ""
    let responseBody = ""
    let success = false
    let errorMessage: string | null = null

    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 10000)

      const response = await safeFetch(webhook.url, {
        method: "POST",
        headers: requestHeaders,
        body: payloadString,
        signal: controller.signal,
      })

      clearTimeout(timeoutId)
      statusCode = response.status
      statusText = response.statusText
      success = response.ok
      if (response.body) {
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let collected = ""
        try {
          while (collected.length < 2048) {
            const { done, value } = await reader.read()
            if (done) break
            collected += decoder.decode(value, { stream: true })
          }
        } finally {
          reader.cancel().catch(() => {})
        }
        responseBody = collected.slice(0, 2000)
      } else {
        responseBody = (await response.text()).slice(0, 2000)
      }
    } catch (err: any) {
      success = false
      errorMessage = err.name === "AbortError" ? "Request timeout setelah 10 detik" : err.message || "Gagal menghubungkan ke URL endpoint"
      statusCode = null
      statusText = "Connection Error"
      responseBody = errorMessage || ""
    }

    const durationMs = Date.now() - startTime

    // Record delivery log in primary database (string response matches src/lib/webhooks.ts)
    await db.webhookLog.create({
      data: {
        webhookId: webhook.id,
        event,
        payload: payloadToSend,
        statusCode,
        response: responseBody.slice(0, 1000),
        duration: durationMs,
        success,
        error: errorMessage || undefined,
      },
    }).catch((e) => console.warn("[Webhook Test] Failed to write delivery log:", e))

    return NextResponse.json({
      success,
      statusCode: statusCode ?? 0,
      statusText,
      durationMs,
      responseBody: responseBody.slice(0, 2000),
      requestHeaders,
      payload: payloadToSend,
      errorMessage,
    })
  },
  { minRole: "admin" },
)
