import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { validateBody } from "@/lib/validate"
import { replayDeadLetter } from "@/lib/webhooks"

const MAX_INLINE_RESPONSE_CHARS = 8192

const VALID_DLQ_STATUSES = new Set(["pending", "retrying", "processing", "exhausted", "replayed"])
const VALID_WEBHOOK_STATUSES = new Set(["enabled", "disabled", "failing"])
const VALID_LOG_STATUSES = new Set(["success", "failed"])

const adminWebhookActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("retry"),
    deadLetterId: z.string().trim().min(1, "Dead letter ID is required"),
  }),
  z.object({
    action: z.literal("delete_dlq"),
    deadLetterId: z.string().trim().min(1, "Dead letter ID is required"),
  }),
  z.object({
    action: z.literal("purge_dlq"),
    mode: z.enum(["exhausted_and_replayed", "all"]).default("exhausted_and_replayed"),
  }),
  z.object({
    action: z.literal("purge_all"),
  }),
  z.object({
    action: z.literal("toggle_webhook"),
    webhookId: z.string().trim().min(1, "Webhook ID is required"),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("reset_failures"),
    webhookId: z.string().trim().min(1, "Webhook ID is required"),
  }),
])

function parsePositiveInt(val: string | null, fallback = 1, max?: number): number {
  const n = Number.parseInt(val || "", 10)
  if (!Number.isFinite(n) || n < 1) return fallback
  return max ? Math.min(n, max) : n
}

export const GET = withAdminAuth(
  async (request) => {
    const { searchParams } = request.nextUrl
    const webhooksPage = parsePositiveInt(searchParams.get("webhooksPage"), 1)
    const logsPage = parsePositiveInt(searchParams.get("logsPage"), 1)
    const dlqPage = parsePositiveInt(searchParams.get("dlqPage"), 1)
    const pageSize = parsePositiveInt(searchParams.get("limit"), 30, 100)
    const scope = searchParams.get("scope") as "webhooks" | "logs" | "dlq" | null
    const search = (searchParams.get("search") || "").trim()
    const webhookStatus = (searchParams.get("webhookStatus") || "").trim().toLowerCase()
    const logStatus = (searchParams.get("logStatus") || "").trim().toLowerCase()
    const dlqStatus = (searchParams.get("dlqStatus") || "").trim().toLowerCase()

    // Build per-tab filters
    const webhookWhere: Record<string, unknown> = {}
    if (search) {
      webhookWhere.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { url: { contains: search, mode: "insensitive" } },
        { tenant: { name: { contains: search, mode: "insensitive" } } },
        { tenant: { slug: { contains: search, mode: "insensitive" } } },
      ]
    }
    if (VALID_WEBHOOK_STATUSES.has(webhookStatus)) {
      if (webhookStatus === "enabled") webhookWhere.enabled = true
      if (webhookStatus === "disabled") webhookWhere.enabled = false
      if (webhookStatus === "failing") webhookWhere.failureCount = { gte: 3 }
    }

    const logWhere: Record<string, unknown> = {}
    if (search) {
      logWhere.OR = [
        { event: { contains: search, mode: "insensitive" } },
        { error: { contains: search, mode: "insensitive" } },
        { webhook: { name: { contains: search, mode: "insensitive" } } },
        { webhook: { url: { contains: search, mode: "insensitive" } } },
        { webhook: { tenant: { name: { contains: search, mode: "insensitive" } } } },
        { webhook: { tenant: { slug: { contains: search, mode: "insensitive" } } } },
      ]
    }
    if (VALID_LOG_STATUSES.has(logStatus)) {
      logWhere.success = logStatus === "success"
    }

    const dlqWhere: Record<string, unknown> = {}
    if (search) {
      dlqWhere.OR = [
        { event: { contains: search, mode: "insensitive" } },
        { lastError: { contains: search, mode: "insensitive" } },
        { webhook: { name: { contains: search, mode: "insensitive" } } },
        { webhook: { url: { contains: search, mode: "insensitive" } } },
        { webhook: { tenant: { name: { contains: search, mode: "insensitive" } } } },
        { webhook: { tenant: { slug: { contains: search, mode: "insensitive" } } } },
      ]
    }
    if (VALID_DLQ_STATUSES.has(dlqStatus)) {
      dlqWhere.status = dlqStatus
    }

    const [
      webhooks,
      filteredWebhooksTotal,
      recentLogsRaw,
      filteredLogsTotal,
      deadLetters,
      filteredDlqTotal,
      globalTotalWebhooks,
      activeWebhooksCount,
      failingWebhooksCount,
      globalDlqTotal,
      exhaustedOrReplayedDlqCount,
      successLogsCount,
      failedLogsCount,
    ] = await Promise.all([
      !scope || scope === "webhooks"
        ? db.webhook.findMany({
            where: webhookWhere,
            select: {
              id: true,
              tenantId: true,
              name: true,
              url: true,
              enabled: true,
              lastTriggeredAt: true,
              failureCount: true,
              createdAt: true,
              updatedAt: true,
              hookType: true,
              events: true,
              // secret and custom headers are deliberately excluded
              tenant: {
                select: { id: true, name: true, slug: true },
              },
              _count: {
                select: { deadLetters: true, logs: true },
              },
            },
            orderBy: { updatedAt: "desc" },
            skip: (webhooksPage - 1) * pageSize,
            take: pageSize,
          })
        : [],
      db.webhook.count({ where: webhookWhere }),
      !scope || scope === "logs"
        ? db.webhookLog.findMany({
            where: logWhere,
            include: {
              webhook: {
                select: {
                  id: true,
                  name: true,
                  url: true,
                  tenantId: true,
                  tenant: { select: { id: true, name: true, slug: true } },
                },
              },
            },
            orderBy: { createdAt: "desc" },
            skip: (logsPage - 1) * pageSize,
            take: pageSize,
          })
        : [],
      db.webhookLog.count({ where: logWhere }),
      !scope || scope === "dlq"
        ? db.webhookDeadLetter.findMany({
            where: dlqWhere,
            include: {
              webhook: {
                select: {
                  id: true,
                  name: true,
                  url: true,
                  enabled: true,
                  tenant: { select: { id: true, name: true, slug: true } },
                },
              },
            },
            orderBy: { createdAt: "desc" },
            skip: (dlqPage - 1) * pageSize,
            take: pageSize,
          })
        : [],
      db.webhookDeadLetter.count({ where: dlqWhere }),
      db.webhook.count(),
      db.webhook.count({ where: { enabled: true } }),
      db.webhook.count({ where: { failureCount: { gte: 3 } } }),
      db.webhookDeadLetter.count(),
      db.webhookDeadLetter.count({ where: { status: { in: ["exhausted", "replayed"] } } }),
      db.webhookLog.count({ where: { success: true } }),
      db.webhookLog.count({ where: { success: false } }),
    ])

    const recentLogs = recentLogsRaw.map((log) => {
      const rawResponse = typeof log.response === "string" ? log.response : null
      const responseTruncated = rawResponse !== null && rawResponse.length > MAX_INLINE_RESPONSE_CHARS
      return {
        ...log,
        response: responseTruncated ? rawResponse.slice(0, MAX_INLINE_RESPONSE_CHARS) : rawResponse,
        responseTruncated,
      }
    })

    return NextResponse.json({
      webhooks,
      webhooksPage,
      webhooksTotal: filteredWebhooksTotal,
      webhooksTotalPages: Math.max(1, Math.ceil(filteredWebhooksTotal / pageSize)),
      recentLogs,
      logsPage,
      logsTotal: filteredLogsTotal,
      logsTotalPages: Math.max(1, Math.ceil(filteredLogsTotal / pageSize)),
      deadLetters,
      dlqPage,
      dlqTotal: filteredDlqTotal,
      dlqTotalPages: Math.max(1, Math.ceil(filteredDlqTotal / pageSize)),
      stats: {
        totalWebhooks: globalTotalWebhooks,
        activeWebhooks: activeWebhooksCount,
        failingWebhooks: failingWebhooksCount,
        deadLetterCount: globalDlqTotal,
        exhaustedOrReplayedDlqCount,
        successLogsCount,
        failedLogsCount,
      },
    })
  },
)

export const POST = withAdminAuth(
  async (request, _context, { session }) => {
    const validated = await validateBody(request, adminWebhookActionSchema)
    if ("error" in validated) return validated.error

    const body = validated.data

    if (body.action === "retry") {
      const deadLetter = await db.webhookDeadLetter.findUnique({
        where: { id: body.deadLetterId },
        select: {
          id: true,
          webhookId: true,
          event: true,
          status: true,
          webhook: { select: { tenantId: true, enabled: true } },
        },
      })

      if (!deadLetter) {
        return apiError("not_found", { message: "Dead letter not found" })
      }
      if (!deadLetter.webhook.enabled) {
        return apiError("validation", {
          message: "Webhook endpoint sedang nonaktif — aktifkan terlebih dahulu sebelum mengirim ulang.",
        })
      }
      if (deadLetter.status === "processing") {
        return apiError("conflict", {
          message: "Entri dead letter sedang dalam proses pengiriman.",
        })
      }

      // Reuse the canonical HMAC-signed, SSRF-protected replay path (also resets failureCount on success)
      const success = await replayDeadLetter(body.deadLetterId)

      logAudit({
        userId: session.user.id,
        action: AuditAction.WEBHOOK_DLQ_REPLAYED,
        entity: "WebhookDeadLetter",
        entityId: body.deadLetterId,
        tenantId: deadLetter.webhook.tenantId,
        data: { event: deadLetter.event, success },
      })

      if (success) {
        return NextResponse.json({ success: true, message: "Webhook retry delivered successfully" })
      }

      const updated = await db.webhookDeadLetter.findUnique({
        where: { id: body.deadLetterId },
        select: { lastError: true },
      })
      return NextResponse.json(
        { success: false, error: updated?.lastError || "Delivery failed" },
        { status: 400 }
      )
    }

    if (body.action === "delete_dlq") {
      const existing = await db.webhookDeadLetter.findUnique({
        where: { id: body.deadLetterId },
        select: { id: true, event: true, status: true, webhook: { select: { tenantId: true } } },
      })
      if (!existing) {
        return apiError("not_found", { message: "Dead letter not found" })
      }

      await db.webhookDeadLetter.delete({ where: { id: body.deadLetterId } })

      logAudit({
        userId: session.user.id,
        action: AuditAction.WEBHOOK_DLQ_DELETED,
        entity: "WebhookDeadLetter",
        entityId: body.deadLetterId,
        tenantId: existing.webhook.tenantId,
        data: { event: existing.event, previousStatus: existing.status },
      })

      return NextResponse.json({ success: true, message: "Dead letter item dismissed" })
    }

    if (body.action === "purge_dlq" || body.action === "purge_all") {
      const mode = body.action === "purge_all" ? "all" : body.mode
      const where = mode === "exhausted_and_replayed"
        ? { status: { in: ["exhausted", "replayed"] } }
        : {}

      const { count } = await db.webhookDeadLetter.deleteMany({ where })

      logAudit({
        userId: session.user.id,
        action: AuditAction.WEBHOOK_DLQ_PURGED,
        entity: "WebhookDeadLetter",
        data: { mode, count },
      })

      return NextResponse.json({
        success: true,
        count,
        mode,
        message:
          mode === "exhausted_and_replayed"
            ? `${count} entri DLQ (exhausted & replayed) berhasil dibersihkan.`
            : `${count} seluruh entri DLQ berhasil dihapus.`,
      })
    }

    if (body.action === "toggle_webhook") {
      const webhook = await db.webhook.findUnique({
        where: { id: body.webhookId },
        select: { id: true, tenantId: true, name: true, url: true, enabled: true },
      })
      if (!webhook) {
        return apiError("not_found", { message: "Webhook not found" })
      }

      const updated = await db.webhook.update({
        where: { id: body.webhookId },
        data: { enabled: body.enabled },
        select: { id: true, enabled: true, failureCount: true },
      })

      logAudit({
        userId: session.user.id,
        action: AuditAction.WEBHOOK_UPDATED,
        entity: "Webhook",
        entityId: body.webhookId,
        tenantId: webhook.tenantId,
        data: {
          action: "admin_toggle",
          name: webhook.name,
          url: webhook.url,
          previousEnabled: webhook.enabled,
          enabled: body.enabled,
        },
      })

      return NextResponse.json({
        success: true,
        webhook: updated,
        message: body.enabled ? "Webhook endpoint diaktifkan." : "Webhook endpoint dinonaktifkan.",
      })
    }

    if (body.action === "reset_failures") {
      const webhook = await db.webhook.findUnique({
        where: { id: body.webhookId },
        select: { id: true, tenantId: true, name: true, failureCount: true },
      })
      if (!webhook) {
        return apiError("not_found", { message: "Webhook not found" })
      }

      const updated = await db.webhook.update({
        where: { id: body.webhookId },
        data: { failureCount: 0 },
        select: { id: true, enabled: true, failureCount: true },
      })

      logAudit({
        userId: session.user.id,
        action: AuditAction.WEBHOOK_UPDATED,
        entity: "Webhook",
        entityId: body.webhookId,
        tenantId: webhook.tenantId,
        data: {
          action: "admin_reset_failures",
          name: webhook.name,
          previousFailureCount: webhook.failureCount,
        },
      })

      return NextResponse.json({
        success: true,
        webhook: updated,
        message: "Failure counter & circuit breaker webhook berhasil direset.",
      })
    }

    return apiError("validation", { message: "Invalid action" })
  },
)
