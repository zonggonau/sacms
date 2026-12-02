import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { updateWebhookSchema } from "@/lib/validations"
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

/** GET /api/tenant/[tenant]/webhooks/[webhookId] — single webhook (no secret). */
export const GET = withStaffAuth(async (_request, context, { access }) => {
  const { webhookId } = await context.params
  const webhook = await db.webhook.findFirst({
    where: { id: webhookId, tenantId: access.tenantId },
    select: WEBHOOK_INTERNAL_SELECT,
  })
  if (!webhook) return apiError("not_found", { message: "Webhook not found" })
  return NextResponse.json({ webhook: serializeWebhook(webhook) })
}, { minRole: "admin" })

/** PUT /api/tenant/[tenant]/webhooks/[webhookId] — update (admin/owner only). */
export const PUT = withStaffAuth(
  async (request, context, { access, session }) => {
    const { webhookId } = await context.params
    const webhook = await db.webhook.findFirst({ where: { id: webhookId, tenantId: access.tenantId } })
    if (!webhook) return apiError("not_found", { message: "Webhook not found" })

    const result = await validateBody(request, updateWebhookSchema)
    if ("error" in result) return result.error
    const { name, url, secret, events, enabled, headers, hookType } = result.data

    const updateData: Record<string, unknown> = {}
    if (name !== undefined) updateData.name = name
    if (url !== undefined) {
      try {
        await assertPublicUrl(url)
        updateData.url = url
      } catch (e) {
        return apiError("validation", {
          message: e instanceof SsrfError ? `Webhook URL rejected: ${e.message}` : "Invalid URL",
        })
      }
    }
    if (secret !== undefined) updateData.secret = secret ? encryptValue(secret) : null
    if (events !== undefined) updateData.events = events
    if (enabled !== undefined) updateData.enabled = enabled
    if (hookType !== undefined) updateData.hookType = hookType
    if (headers !== undefined) {
      const sanitized = sanitizeCustomWebhookHeaders(headers)
      updateData.headers = Object.keys(sanitized).length > 0 ? sanitized : null
    }

    const updated = await db.webhook.update({
      where: { id: webhookId },
      data: updateData,
      select: WEBHOOK_INTERNAL_SELECT,
    })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.WEBHOOK_UPDATED,
      entity: "Webhook",
      entityId: webhookId,
      data: {
        name: updated.name,
        url: updated.url,
        changedFields: Object.keys(updateData),
        secretRotated: secret !== undefined,
      },
    })

    return NextResponse.json({ webhook: serializeWebhook(updated) })
  },
  { minRole: "admin" },
)

/** DELETE /api/tenant/[tenant]/webhooks/[webhookId] — delete (admin/owner only). */
export const DELETE = withStaffAuth(
  async (_request, context, { access, session }) => {
    const { webhookId } = await context.params
    const webhook = await db.webhook.findFirst({ where: { id: webhookId, tenantId: access.tenantId } })
    if (!webhook) return apiError("not_found", { message: "Webhook not found" })

    await db.webhookLog.deleteMany({ where: { webhookId } })
    await db.webhook.delete({ where: { id: webhookId } })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.WEBHOOK_DELETED,
      entity: "Webhook",
      entityId: webhookId,
      data: { name: webhook.name, url: webhook.url },
    })

    return NextResponse.json({ success: true })
  },
  { minRole: "admin" },
)
