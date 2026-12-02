import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { createWebhookSchema } from "@/lib/validations"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { assertPublicUrl, SsrfError } from "@/lib/safe-url"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { encryptValue } from "@/lib/ssh-crypto"
import { redactSensitiveHeaders, sanitizeCustomWebhookHeaders } from "@/lib/webhooks"

/** Internal select — `secret` is stripped via `serializeWebhook()` before sending to clients. */
const WEBHOOK_INTERNAL_SELECT = {
  id: true, name: true, url: true, events: true, enabled: true, headers: true, hookType: true,
  secret: true, lastTriggeredAt: true, failureCount: true, createdAt: true, updatedAt: true,
} as const

function serializeWebhook<T extends { secret: string | null; headers: unknown }>(row: T) {
  const { secret, headers, ...rest } = row
  return {
    ...rest,
    hasSecret: Boolean(secret),
    headers: redactSensitiveHeaders(headers),
  }
}

/** GET /api/tenant/[tenant]/webhooks — list webhooks (admin/owner only). */
export const GET = withStaffAuth(
  async (_request, _context, { access }) => {
    const webhooks = await db.webhook.findMany({
      where: { tenantId: access.tenantId },
      orderBy: { createdAt: "desc" },
      select: WEBHOOK_INTERNAL_SELECT,
    })
    return NextResponse.json({
      webhooks: webhooks.map(serializeWebhook),
    })
  },
  { minRole: "admin" },
)

/** POST /api/tenant/[tenant]/webhooks — create a webhook (admin/owner only). */
export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const result = await validateBody(request, createWebhookSchema)
    if ("error" in result) return result.error
    const { name, url, secret, events, enabled, headers, hookType } = result.data

    try {
      await assertPublicUrl(url)
    } catch (e) {
      return apiError("validation", {
        message: e instanceof SsrfError ? `Webhook URL rejected: ${e.message}` : "Invalid webhook URL",
      })
    }

    const sanitizedHeaders = headers ? sanitizeCustomWebhookHeaders(headers) : undefined
    const webhook = await db.webhook.create({
      data: {
        tenantId: access.tenantId,
        name,
        url,
        secret: secret ? encryptValue(secret) : null,
        events: events as any,
        enabled: enabled !== false,
        headers: sanitizedHeaders && Object.keys(sanitizedHeaders).length > 0 ? sanitizedHeaders : undefined,
        hookType: hookType || "async",
      },
      select: WEBHOOK_INTERNAL_SELECT,
    })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.WEBHOOK_CREATED,
      entity: "Webhook",
      entityId: webhook.id,
      data: { name: webhook.name, url: webhook.url, events: webhook.events, hasSecret: !!secret },
    })

    return NextResponse.json({ webhook: serializeWebhook(webhook) })
  },
  { minRole: "admin" },
)
