import { db } from "@/lib/database"
import { createHmac } from "crypto"
import { waitUntil } from "@vercel/functions"
import { safeFetch } from "@/lib/safe-url"
import { decryptValueIfNeeded } from "@/lib/ssh-crypto"

const BLOCKED_CUSTOM_HEADERS = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "content-type",
  "keep-alive",
  "upgrade",
])

const SENSITIVE_HEADER_PATTERNS = [
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "api-key",
  "apikey",
  "token",
  "secret",
]

/**
 * Parses and sanitizes user-configured custom webhook headers.
 * Blocks transport/system headers and strips CR/LF characters to prevent header injection.
 */
export function sanitizeCustomWebhookHeaders(raw: unknown): Record<string, string> {
  if (!raw) return {}
  let obj: unknown = raw
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw)
    } catch {
      return {}
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {}

  const clean: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = k.trim()
    const lower = key.toLowerCase()
    if (!key || /[\r\n]/.test(key)) continue
    if (
      BLOCKED_CUSTOM_HEADERS.has(lower) ||
      lower.startsWith("x-webhook-") ||
      lower.startsWith("x-sacms-")
    ) {
      continue
    }
    if (typeof v !== "string") continue
    clean[key] = v.replace(/[\r\n]+/g, " ").trim()
  }
  return clean
}

/**
 * Redacts sensitive header values (Authorization, API keys, Cookies, Secrets) before returning
 * webhook definitions to UI or REST callers.
 */
export function redactSensitiveHeaders(raw: unknown): Record<string, string> | null {
  const sanitized = sanitizeCustomWebhookHeaders(raw)
  const entries = Object.entries(sanitized)
  if (entries.length === 0) return null
  const out: Record<string, string> = {}
  for (const [k, v] of entries) {
    const lower = k.toLowerCase()
    const isSensitive = SENSITIVE_HEADER_PATTERNS.some((pat) => lower.includes(pat))
    out[k] = isSensitive ? "••••••••" : v
  }
  return out
}

function stripUnsafeObjectKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue
    out[k] = v
  }
  return out
}

async function readBoundedText(response: Response, maxBytes = 64 * 1024): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return (await response.text()).slice(0, maxBytes)
  const decoder = new TextDecoder()
  let total = 0
  let result = ""
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        const slice = total + value.byteLength > maxBytes ? value.subarray(0, maxBytes - total) : value
        result += decoder.decode(slice, { stream: true })
        total += slice.byteLength
        if (total >= maxBytes) break
      }
    }
    result += decoder.decode()
  } finally {
    reader.cancel().catch(() => {})
  }
  return result
}

interface WebhookPayload {
  event: string
  timestamp: string
  data: Record<string, unknown>
  tenant: {
    id: string
    slug: string
  }
}

/**
 * Trigger webhooks for a specific event
 */
export async function triggerWebhooks(
  tenantId: string,
  event: string,
  data: Record<string, unknown>
): Promise<void> {
  try {
    // Get all enabled async webhooks for this tenant (exclude sync-only hooks so events:["*"] never double-fires)
    const webhooks = await db.webhook.findMany({
      where: {
        tenantId,
        enabled: true,
        NOT: { hookType: { in: ["sync", "SYNC_BEFORE"] } },
      },
    })

    // Filter webhooks that subscribe to this event
    const matchingWebhooks = webhooks.filter((webhook) => {
      const events = (webhook.events as unknown as string[])
      return events.includes(event) || events.includes("*")
    })

    if (matchingWebhooks.length === 0) {
      return
    }

    // Get tenant info
    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, slug: true },
    })

    if (!tenant) {
      console.error("Tenant not found for webhook trigger")
      return
    }

    // Build payload
    const payload: WebhookPayload = {
      event,
      timestamp: new Date().toISOString(),
      data,
      tenant: {
        id: tenant.id,
        slug: tenant.slug,
      },
    }

    // Fire webhooks asynchronously in the background using waitUntil
    // This allows the main response to be sent immediately while hooks finish
    waitUntil(
      Promise.all(
        matchingWebhooks.map((webhook) => fireWebhook({
          id: webhook.id,
          url: webhook.url,
          secret: webhook.secret || undefined,
          headers: typeof webhook.headers === "string" ? webhook.headers : webhook.headers ? JSON.stringify(webhook.headers) : undefined,
          events: webhook.events as unknown as string[],
          enabled: webhook.enabled,
          hookType: webhook.hookType as "async" | "sync",
        }, payload))
      )
    )
  } catch (error) {
    console.error("Error triggering webhooks:", error)
  }
}

interface WebhookRecord {
  id: string
  url: string
  secret?: string
  headers?: string
  events: string[]
  enabled: boolean
  hookType: "async" | "sync"
}

/**
 * Fire a single webhook with retry support.
 * On failure, enqueues to Dead Letter Queue with exponential backoff.
 */
async function fireWebhook(
  webhook: WebhookRecord,
  payload: WebhookPayload
): Promise<void> {
  const startTime = Date.now()
  let success = false
  let statusCode: number | null = null
  let responseBody: string | null = null
  let errorMessage: string | null = null

  try {
    // Build headers: custom headers first, system headers last so they cannot be overridden
    const headers: Record<string, string> = {
      ...sanitizeCustomWebhookHeaders(webhook.headers),
      "Content-Type": "application/json",
      "X-Webhook-Event": payload.event,
      "X-Webhook-Timestamp": payload.timestamp,
      "X-Webhook-ID": webhook.id,
    }

    // Add legacy signature + timestamp-bound V2 signature (prevents replay attacks)
    const payloadString = JSON.stringify(payload)
    const plainSecret = decryptValueIfNeeded(webhook.secret)
    if (plainSecret) {
      const signature = createHmac("sha256", plainSecret)
        .update(payloadString)
        .digest("hex")
      headers["X-Webhook-Signature"] = `sha256=${signature}`
      const v2Sig = createHmac("sha256", plainSecret)
        .update(`${payload.timestamp}.${payloadString}`)
        .digest("hex")
      headers["X-Webhook-Signature-V2"] = `t=${payload.timestamp},v1=${v2Sig}`
    }

    // Send webhook
    const response = await safeFetch(webhook.url, {
      method: "POST",
      headers,
      body: payloadString,
      signal: AbortSignal.timeout(10000), // 10 second timeout
    })

    statusCode = response.status
    responseBody = await readBoundedText(response).catch(() => null)
    success = response.status >= 200 && response.status < 300

    if (!success) {
      errorMessage = `HTTP ${response.status}: ${response.statusText}`
    }
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : "Unknown error"
    console.error(`Webhook ${webhook.id} failed:`, errorMessage)
  }

  const duration = Date.now() - startTime

  // Log the result
  try {
    await db.webhookLog.create({
      data: {
        webhookId: webhook.id,
        event: payload.event,
        payload: payload as any,
        response: responseBody || undefined,
        statusCode,
        success,
        duration,
        error: errorMessage,
      },
    })

    // Update webhook stats
    await db.webhook.update({
      where: { id: webhook.id },
      data: {
        lastTriggeredAt: new Date(),
        failureCount: success ? 0 : { increment: 1 },
      },
    })

    // On failure, enqueue to Dead Letter Queue for retry
    if (!success) {
      await enqueueToDeadLetter(webhook.id, payload.event, payload, errorMessage)
    }
  } catch (logError) {
    console.error("Failed to log webhook result:", logError)
  }
}

/**
 * Common webhook events
 */
export const WebhookEvents = {
  // Async events
  CONTENT_CREATED: "content.created",
  CONTENT_UPDATED: "content.updated",
  CONTENT_DELETED: "content.deleted",
  CONTENT_PUBLISHED: "content.published",
  CONTENT_UNPUBLISHED: "content.unpublished",
  MEDIA_UPLOADED: "media.uploaded",
  MEDIA_DELETED: "media.deleted",
  // Sync hooks (before*)
  BEFORE_CREATE: "content.beforeCreate",
  BEFORE_UPDATE: "content.beforeUpdate",
  BEFORE_DELETE: "content.beforeDelete",
  BEFORE_PUBLISH: "content.beforePublish",
} as const

export type WebhookEventType = (typeof WebhookEvents)[keyof typeof WebhookEvents]

// ==================== SYNC HOOKS ====================

interface SyncHookResult {
  allowed: boolean
  modifiedData?: Record<string, unknown>
  rejectMessage?: string
}

/**
 * Execute synchronous hooks (before* events) that can modify data or reject operations.
 * Returns the modified data (or original if no hook modifies it), or rejects with an error.
 *
 * Sync hooks have a 5-second timeout and circuit breaker (disabled after 3 consecutive failures).
 */
export async function executeSyncHooks(
  tenantId: string,
  event: string,
  data: Record<string, unknown>
): Promise<SyncHookResult> {
  const webhooks = await db.webhook.findMany({
    where: {
      tenantId,
      enabled: true,
      hookType: "sync",
      failureCount: { lt: 3 }, // Circuit breaker: skip after 3 failures
    },
  })

  const matchingWebhooks = webhooks.filter((webhook) => {
    const events = (webhook.events as unknown as string[])
    return events.includes(event) || events.includes("*")
  })

  if (matchingWebhooks.length === 0) {
    return { allowed: true }
  }

  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, slug: true },
  })

  if (!tenant) return { allowed: true }

  let currentData = { ...data }
  let wasModified = false

  for (const webhook of matchingWebhooks) {
    const payload: WebhookPayload = {
      event,
      timestamp: new Date().toISOString(),
      data: currentData,
      tenant: { id: tenant.id, slug: tenant.slug },
    }

    const startTime = Date.now()
    try {
      const headers: Record<string, string> = {
        ...sanitizeCustomWebhookHeaders(webhook.headers),
        "Content-Type": "application/json",
        "X-Webhook-Event": event,
        "X-Webhook-Timestamp": payload.timestamp,
        "X-Webhook-ID": webhook.id,
      }

      const payloadString = JSON.stringify(payload)
      const plainSecret = decryptValueIfNeeded(webhook.secret)
      if (plainSecret) {
        const signature = createHmac("sha256", plainSecret)
          .update(payloadString)
          .digest("hex")
        headers["X-Webhook-Signature"] = `sha256=${signature}`
        const v2Sig = createHmac("sha256", plainSecret)
          .update(`${payload.timestamp}.${payloadString}`)
          .digest("hex")
        headers["X-Webhook-Signature-V2"] = `t=${payload.timestamp},v1=${v2Sig}`
      }

      const response = await safeFetch(webhook.url, {
        method: "POST",
        headers,
        body: payloadString,
        signal: AbortSignal.timeout(5000), // 5 second timeout for sync hooks
      })

      const responseBody = await readBoundedText(response).catch(() => "")
      const duration = Date.now() - startTime

      // Log
      await db.webhookLog.create({
        data: {
          webhookId: webhook.id,
          event,
          payload: payload as any,
          response: responseBody,
          statusCode: response.status,
          success: response.ok,
          duration,
        },
      }).catch(() => {})

      if (response.ok) {
        // Reset failure count on success
        await db.webhook.update({
          where: { id: webhook.id },
          data: { lastTriggeredAt: new Date(), failureCount: 0 },
        }).catch(() => {})

        try {
          const result = JSON.parse(responseBody) as {
            reject?: boolean
            message?: string
            data?: Record<string, unknown>
          }

          if (result.reject) {
            return {
              allowed: false,
              rejectMessage: result.message || "Rejected by webhook",
            }
          }

          if (result.data && typeof result.data === "object" && !Array.isArray(result.data)) {
            currentData = stripUnsafeObjectKeys(result.data as Record<string, unknown>)
            wasModified = true
          }
        } catch {
          // Response is not JSON, ignore modification
        }
      } else {
        // Increment failure count
        await db.webhook.update({
          where: { id: webhook.id },
          data: { lastTriggeredAt: new Date(), failureCount: { increment: 1 } },
        }).catch(() => {})
      }
    } catch (error) {
      const duration = Date.now() - startTime
      // Timeout or network error — increment failure count
      await db.webhook.update({
        where: { id: webhook.id },
        data: { lastTriggeredAt: new Date(), failureCount: { increment: 1 } },
      }).catch(() => {})

      await db.webhookLog.create({
        data: {
          webhookId: webhook.id,
          event,
          payload: payload as any,
          success: false,
          duration,
          error: error instanceof Error ? error.message : "Unknown error",
        },
      }).catch(() => {})
    }
  }

  return wasModified ? { allowed: true, modifiedData: currentData } : { allowed: true }
}

// ==================== DEAD LETTER QUEUE & RETRY ====================

/** Exponential backoff delays in milliseconds: 1s, 5s, 30s, 5m, 30m */
const RETRY_DELAYS_MS = [1000, 5000, 30000, 300000, 1800000]
const MAX_RETRY_ATTEMPTS = 5

/**
 * Enqueue a failed webhook delivery to the Dead Letter Queue.
 */
async function enqueueToDeadLetter(
  webhookId: string,
  event: string,
  payload: WebhookPayload,
  error: string | null
): Promise<void> {
  try {
    const nextRetryAt = new Date(Date.now() + RETRY_DELAYS_MS[0])

    await db.webhookDeadLetter.create({
      data: {
        webhookId,
        event,
        payload: payload as any,
        lastError: error,
        attempts: 1,
        maxAttempts: MAX_RETRY_ATTEMPTS,
        nextRetryAt,
        status: "pending",
      },
    })
  } catch (err) {
    console.error("Failed to enqueue to DLQ:", err)
  }
}

/**
 * Process pending retries in the Dead Letter Queue.
 * Call this from a cron endpoint (e.g., every 1 minute).
 */
export async function processWebhookRetries(): Promise<{
  processed: number
  succeeded: number
  failed: number
  exhausted: number
}> {
  const now = new Date()

  // Reclaim stale "processing" rows left behind by a crashed worker (>10 minutes old)
  const staleBefore = new Date(now.getTime() - 10 * 60_000)
  await db.webhookDeadLetter
    .updateMany({
      where: { status: "processing", updatedAt: { lte: staleBefore } },
      data: { status: "retrying", updatedAt: now },
    })
    .catch(() => {})

  // Get entries ready for retry
  const entries = await db.webhookDeadLetter.findMany({
    where: {
      status: { in: ["pending", "retrying"] },
      nextRetryAt: { lte: now },
    },
    include: {
      webhook: true,
    },
    take: 50, // Process in batches
    orderBy: { nextRetryAt: "asc" },
  })

  let succeeded = 0
  let failed = 0
  let exhausted = 0
  const DLQ_CONCURRENCY = 5

  const processEntry = async (entry: (typeof entries)[number]) => {
    // Atomically claim entry so concurrent cron workers cannot double-deliver it
    const claimed = await db.webhookDeadLetter.updateMany({
      where: { id: entry.id, status: { in: ["pending", "retrying"] } },
      data: { status: "processing", updatedAt: now },
    })
    if (claimed.count === 0) return

    if (!entry.webhook.enabled) {
      // Webhook disabled, mark as exhausted
      await db.webhookDeadLetter.update({
        where: { id: entry.id },
        data: { status: "exhausted", updatedAt: now },
      })
      exhausted++
      return
    }

    // Attempt delivery
    const startTime = Date.now()
    let success = false
    let statusCode: number | null = null
    let responseBody: string | null = null
    let errorMessage: string | null = null
    const payloadString = typeof entry.payload === "string" ? entry.payload : JSON.stringify(entry.payload)
    const timestamp = new Date().toISOString()

    try {
      const headers: Record<string, string> = {
        ...sanitizeCustomWebhookHeaders(entry.webhook.headers),
        "Content-Type": "application/json",
        "X-Webhook-Event": entry.event,
        "X-Webhook-Timestamp": timestamp,
        "X-Webhook-ID": entry.webhookId,
        "X-Webhook-Retry-Attempt": String(entry.attempts),
      }

      const plainSecret = decryptValueIfNeeded(entry.webhook.secret)
      if (plainSecret) {
        const signature = createHmac("sha256", plainSecret)
          .update(payloadString)
          .digest("hex")
        headers["X-Webhook-Signature"] = `sha256=${signature}`
        const v2Sig = createHmac("sha256", plainSecret)
          .update(`${timestamp}.${payloadString}`)
          .digest("hex")
        headers["X-Webhook-Signature-V2"] = `t=${timestamp},v1=${v2Sig}`
      }

      const response = await safeFetch(entry.webhook.url, {
        method: "POST",
        headers,
        body: payloadString,
        signal: AbortSignal.timeout(10000),
      })

      statusCode = response.status
      responseBody = await readBoundedText(response).catch(() => null)
      success = response.status >= 200 && response.status < 300
      if (!success) {
        errorMessage = `HTTP ${response.status}: ${response.statusText}`
      }
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : "Unknown error"
    }

    const duration = Date.now() - startTime
    await db.webhookLog.create({
      data: {
        webhookId: entry.webhookId,
        event: entry.event,
        payload: entry.payload as any,
        response: responseBody || undefined,
        statusCode,
        success,
        duration,
        error: errorMessage,
      },
    }).catch(() => {})

    if (success) {
      // Remove from DLQ
      await db.webhookDeadLetter.update({
        where: { id: entry.id },
        data: { status: "replayed", lastError: null, updatedAt: now },
      })
      // Reset webhook failure count
      await db.webhook.update({
        where: { id: entry.webhookId },
        data: { failureCount: 0, lastTriggeredAt: new Date() },
      }).catch(() => {})
      succeeded++
    } else {
      const newAttempts = entry.attempts + 1
      if (newAttempts >= entry.maxAttempts) {
        // Exhausted — no more retries
        await db.webhookDeadLetter.update({
          where: { id: entry.id },
          data: {
            status: "exhausted",
            attempts: newAttempts,
            lastError: errorMessage,
            updatedAt: now,
          },
        })
        exhausted++
      } else {
        // Schedule next retry with exponential backoff (1-indexed attempts -> 0-indexed delay)
        const delay = RETRY_DELAYS_MS[Math.min(Math.max(0, newAttempts - 1), RETRY_DELAYS_MS.length - 1)]
        await db.webhookDeadLetter.update({
          where: { id: entry.id },
          data: {
            status: "retrying",
            attempts: newAttempts,
            lastError: errorMessage,
            nextRetryAt: new Date(Date.now() + delay),
            updatedAt: now,
          },
        })
        failed++
      }
    }
  }

  for (let i = 0; i < entries.length; i += DLQ_CONCURRENCY) {
    await Promise.allSettled(entries.slice(i, i + DLQ_CONCURRENCY).map((entry) => processEntry(entry)))
  }

  return { processed: entries.length, succeeded, failed, exhausted }
}

/**
 * Manually replay a single dead letter entry.
 */
export async function replayDeadLetter(deadLetterId: string): Promise<boolean> {
  const entry = await db.webhookDeadLetter.findUnique({
    where: { id: deadLetterId },
    include: { webhook: true },
  })

  if (!entry || !entry.webhook.enabled) return false

  const previousStatus = entry.status
  const claimed = await db.webhookDeadLetter.updateMany({
    where: { id: deadLetterId, status: { not: "processing" } },
    data: { status: "processing", updatedAt: new Date() },
  })
  if (claimed.count === 0) return false

  const startTime = Date.now()
  const payloadString = typeof entry.payload === "string" ? entry.payload : JSON.stringify(entry.payload)

  const timestamp = new Date().toISOString()
  try {
    const headers: Record<string, string> = {
      ...sanitizeCustomWebhookHeaders(entry.webhook.headers),
      "Content-Type": "application/json",
      "X-Webhook-Event": entry.event,
      "X-Webhook-Timestamp": timestamp,
      "X-Webhook-ID": entry.webhookId,
      "X-Webhook-Replay": "true",
    }

    const plainSecret = decryptValueIfNeeded(entry.webhook.secret)
    if (plainSecret) {
      const signature = createHmac("sha256", plainSecret)
        .update(payloadString)
        .digest("hex")
      headers["X-Webhook-Signature"] = `sha256=${signature}`
      const v2Sig = createHmac("sha256", plainSecret)
        .update(`${timestamp}.${payloadString}`)
        .digest("hex")
      headers["X-Webhook-Signature-V2"] = `t=${timestamp},v1=${v2Sig}`
    }

    const response = await safeFetch(entry.webhook.url, {
      method: "POST",
      headers,
      body: payloadString,
      signal: AbortSignal.timeout(10000),
    })

    const responseBody = await readBoundedText(response).catch(() => null)
    const duration = Date.now() - startTime
    const success = response.status >= 200 && response.status < 300
    const errorMessage = success ? null : `Replay failed: HTTP ${response.status}`

    await db.webhookLog.create({
      data: {
        webhookId: entry.webhookId,
        event: entry.event,
        payload: entry.payload as any,
        response: responseBody || undefined,
        statusCode: response.status,
        success,
        duration,
        error: errorMessage,
      },
    }).catch(() => {})

    await db.webhookDeadLetter.update({
      where: { id: deadLetterId },
      data: {
        status: success ? "replayed" : previousStatus,
        lastError: errorMessage,
        updatedAt: new Date(),
      },
    })

    if (success) {
      await db.webhook.update({
        where: { id: entry.webhookId },
        data: { failureCount: 0, lastTriggeredAt: new Date() },
      }).catch(() => {})
    }

    return success
  } catch (err) {
    const duration = Date.now() - startTime
    const errorMessage = `Replay error: ${err instanceof Error ? err.message : "Unknown"}`
    await db.webhookLog.create({
      data: {
        webhookId: entry.webhookId,
        event: entry.event,
        payload: entry.payload as any,
        statusCode: null,
        success: false,
        duration,
        error: errorMessage,
      },
    }).catch(() => {})
    await db.webhookDeadLetter.update({
      where: { id: deadLetterId },
      data: {
        status: previousStatus,
        lastError: errorMessage,
        updatedAt: new Date(),
      },
    }).catch(() => {})
    return false
  }
}
