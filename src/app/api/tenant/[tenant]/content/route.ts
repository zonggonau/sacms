import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { invalidatePattern } from "@/lib/cache"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { z } from "zod/v4"

const purgeContentSchema = z.object({
  confirm: z.literal("PURGE_ALL_CONTENT"),
})

/**
 * DELETE /api/tenant/[tenant]/content
 * Purges all content entries for the tenant (Owner-only + explicit confirmation token)
 */
export const DELETE = withStaffAuth(
  async (request, _context, { access, session }) => {
    const rl = await rateLimit(`content-purge:${access.tenantId}:${session.user.id}`, RATE_LIMITS.auth)
    if (rl && !rl.success) {
      return apiError("rate_limited", { message: "Terlalu banyak permintaan. Coba lagi nanti." })
    }

    const parsed = await readJson(request, purgeContentSchema)
    if (!parsed.ok) {
      return NextResponse.json(
        { error: 'Konfirmasi wajib dikirim dengan body { "confirm": "PURGE_ALL_CONTENT" }.' },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      )
    }

    const tenantDb = await getTenantDb(access.tenantId)

    // Delete all content entries for this tenant
    const deleteResult = await tenantDb.contentEntry.deleteMany({
      where: { tenantId: access.tenantId },
    })

    await Promise.allSettled([
      invalidatePattern(`public_api*:${access.tenant.slug}:*`),
      invalidatePattern(`graphql:${access.tenantId}:*`),
    ])

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.SETTINGS_UPDATED,
      entity: "tenant_content_purge",
      entityId: access.tenantId,
      data: { action: "purge_all_content", deletedCount: deleteResult.count },
    })

    return NextResponse.json(
      {
        success: true,
        deletedCount: deleteResult.count,
        message: `${deleteResult.count} entri konten berhasil dikosongkan.`,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "owner" },
)
