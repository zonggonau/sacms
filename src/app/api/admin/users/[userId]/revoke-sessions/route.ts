import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { revokeUserSessions } from "@/lib/auth-revocation"
import { logAudit, AuditAction } from "@/lib/audit-log"

/**
 * POST /api/admin/users/[userId]/revoke-sessions
 * Immediately terminates all active JWT and database sessions for the target user.
 */
export const POST = withAdminAuth(async (_request, context, { session }) => {
  const { userId } = await context.params

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true },
  })
  if (!target) {
    return apiError("not_found", { message: "User tidak ditemukan" })
  }

  await Promise.all([
    revokeUserSessions(userId),
    db.session?.deleteMany ? db.session.deleteMany({ where: { userId } }).catch(() => {}) : Promise.resolve(),
  ])

  logAudit({
    userId: session.user.id,
    action: AuditAction.USER_SESSIONS_REVOKED,
    entity: "User",
    entityId: userId,
    data: { targetEmail: target.email, targetRole: target.role },
  })

  return NextResponse.json({
    success: true,
    message: `Semua sesi aktif untuk ${target.email} telah diputus.`,
  })
})
