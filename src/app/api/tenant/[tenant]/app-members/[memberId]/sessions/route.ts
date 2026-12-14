import { NextResponse } from "next/server"
import { getTenantDbById } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"

const SESSION_FIELDS = {
  id: true,
  userAgent: true,
  ipAddress: true,
  createdAt: true,
  expiresAt: true,
  revokedAt: true,
} as const

export const GET = withStaffAuth(
  async (_request, context, { access }) => {
    const { memberId } = await context.params
    const tenantDb = await getTenantDbById(access.tenantId)
    const member = await tenantDb.member.findFirst({
      where: { id: memberId, tenantId: access.tenantId },
      select: { id: true },
    })
    if (!member) return apiError("not_found", { message: "Member not found" })

    const sessions = await tenantDb.memberSession.findMany({
      where: { memberId, tenantId: access.tenantId },
      select: SESSION_FIELDS,
      orderBy: { createdAt: "desc" },
      take: 30,
    })

    return NextResponse.json({ sessions }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)

/**
 * DELETE — revoke either one specific session (`?sessionId=...`) or all active
 * sessions for this member (force logout across devices).
 */
export const DELETE = withStaffAuth(
  async (request, context, { access, session }) => {
    const { memberId } = await context.params
    const url = new URL(request.url)
    const sessionId = (url.searchParams.get("sessionId") ?? "").trim()

    const tenantDb = await getTenantDbById(access.tenantId)
    const member = await tenantDb.member.findFirst({
      where: { id: memberId, tenantId: access.tenantId },
      select: { id: true, email: true },
    })
    if (!member) return apiError("not_found", { message: "Member not found" })

    const where = sessionId
      ? { id: sessionId, memberId, tenantId: access.tenantId, revokedAt: null }
      : { memberId, tenantId: access.tenantId, revokedAt: null }

    const result = await tenantDb.memberSession.updateMany({
      where,
      data: { revokedAt: new Date() },
    })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_member.sessions_revoked",
      entity: "Member",
      entityId: memberId,
      data: { email: member.email, sessionId: sessionId || "all", revokedCount: result.count },
    })

    return NextResponse.json(
      { ok: true, revokedCount: result.count },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)
