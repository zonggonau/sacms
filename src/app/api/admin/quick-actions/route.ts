import { NextResponse } from "next/server"
import { z } from "zod"
import { db } from "@/lib/database"
import { getRedis } from "@/lib/redis"
import { replayDeadLetter } from "@/lib/webhooks"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, readJson, apiError } from "@/lib/api/route-helpers"

const quickActionSchema = z.object({
  action: z.enum(["flush_cache", "retry_dlq"]),
})

export const POST = withAdminAuth(async (request, _context, { session }) => {
  const parsed = await readJson(request, quickActionSchema)
  if (!parsed.ok) return parsed.response

  const { action } = parsed.data

  if (action === "flush_cache") {
    const redis = getRedis()
    if (redis) {
      try {
        const CACHE_KEY_PATTERNS = [
          "public_api:*",
          "public_api_global:*",
          "public_api_single:*",
          "public_api_single_global:*",
          "single:*",
          "graphql:*",
          "img_transform:*",
          "content:*",
        ]
        let deleted = 0
        for (const pattern of CACHE_KEY_PATTERNS) {
          let cursor = 0
          do {
            const [newCursor, keys] = await redis.scan(cursor, { match: pattern, count: 200 })
            cursor = Number(newCursor)
            if (keys.length > 0) {
              await redis.del(...keys)
              deleted += keys.length
            }
          } while (cursor !== 0)
        }

        logAudit({
          userId: session.user.id,
          action: AuditAction.CACHE_PURGED,
          entity: "EdgeCache",
          data: { source: "quick_actions", deletedKeys: deleted },
        })

        return NextResponse.json({
          success: true,
          message: `Edge Cache dibersihkan (${deleted} key dihapus). Mapping domain kustom, lisensi, dan rate-limit tidak tersentuh.`,
        })
      } catch (e: unknown) {
        console.error("[admin/quick-actions] Redis flush error:", e)
        return NextResponse.json(
          { success: false, message: "Gagal flush Redis cache." },
          { status: 500 }
        )
      }
    }

    logAudit({
      userId: session.user.id,
      action: AuditAction.CACHE_PURGED,
      entity: "EdgeCache",
      data: { source: "quick_actions", mode: "in_memory" },
    })
    return NextResponse.json({ success: true, message: "In-memory cache reset (Redis tidak terhubung)." })
  }

  if (action === "retry_dlq") {
    // Only pick actionable DLQ entries (`pending` or `retrying`) whose webhook is still enabled.
    const deadLetters = await db.webhookDeadLetter.findMany({
      where: {
        status: { in: ["pending", "retrying"] },
        webhook: { enabled: true },
      },
      orderBy: { createdAt: "asc" },
      take: 20,
      select: { id: true },
    })

    if (deadLetters.length === 0) {
      return NextResponse.json({
        success: true,
        message: "Tidak ada antrean Webhook Dead Letter aktif (0 pending/retrying).",
      })
    }

    let successCount = 0
    let failedCount = 0

    for (const dl of deadLetters) {
      // Reuse canonical HMAC-signed, SSRF-protected, WebhookLog-recorded replay path
      const ok = await replayDeadLetter(dl.id)
      if (ok) {
        successCount++
      } else {
        failedCount++
      }
    }

    logAudit({
      userId: session.user.id,
      action: AuditAction.WEBHOOK_DLQ_REPLAYED,
      entity: "WebhookDeadLetterBatch",
      data: {
        source: "quick_actions",
        attempted: deadLetters.length,
        successCount,
        failedCount,
      },
    })

    return NextResponse.json({
      success: true,
      message: `Retry ${deadLetters.length} Webhook: Berhasil ${successCount}, Gagal ${failedCount}`,
    })
  }

  return apiError("validation", { message: "Invalid action" })
})
