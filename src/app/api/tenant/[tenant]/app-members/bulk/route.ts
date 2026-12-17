import { NextResponse } from "next/server"
import { z } from "zod"
import { getTenantDbById } from "@/lib/database"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"

const BulkActionSchema = z.object({
  action: z.enum(["suspend", "activate", "delete", "set_role"]),
  memberIds: z.array(z.string().min(1).max(64)).min(1).max(100),
  role: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
})

export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const body = await readJson(request, BulkActionSchema)
    if (!body.ok) return body.response
    const { action, memberIds, role } = body.data
    const uniqueIds = Array.from(new Set(memberIds))
    const tenantDb = await getTenantDbById(access.tenantId)

    if (action === "set_role") {
      if (!role || role === "public") {
        return apiError("validation", { message: "Peran target tidak valid atau dicadangkan." })
      }
      if (role !== "authenticated") {
        const known = await tenantDb.memberRole.findFirst({
          where: { tenantId: access.tenantId, slug: role },
          select: { id: true },
        })
        if (!known) return apiError("validation", { message: `Unknown member role: ${role}` })
      }
      const res = await tenantDb.member.updateMany({
        where: { id: { in: uniqueIds }, tenantId: access.tenantId },
        data: { role },
      })
      logAudit({
        tenantId: access.tenantId,
        userId: session.user.id,
        action: "app_members.bulk_set_role",
        entity: "Member",
        entityId: access.tenantId,
        data: { count: res.count, role },
      })
      return NextResponse.json({ ok: true, count: res.count }, { headers: { "Cache-Control": "private, no-store" } })
    }

    if (action === "suspend") {
      const res = await tenantDb.member.updateMany({
        where: { id: { in: uniqueIds }, tenantId: access.tenantId },
        data: { status: "suspended" },
      })
      let revokedSessions = 0
      if (typeof tenantDb.memberSession?.updateMany === "function") {
        const revoked = await tenantDb.memberSession.updateMany({
          where: { memberId: { in: uniqueIds }, tenantId: access.tenantId, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        revokedSessions = revoked?.count ?? 0
      }
      logAudit({
        tenantId: access.tenantId,
        userId: session.user.id,
        action: "app_members.bulk_suspend",
        entity: "Member",
        entityId: access.tenantId,
        data: { count: res.count, revokedSessions },
      })
      return NextResponse.json(
        { ok: true, count: res.count, revokedSessions },
        { headers: { "Cache-Control": "private, no-store" } },
      )
    }

    if (action === "activate") {
      // Activate pending_verification members with emailVerified set, and reactivate suspended ones
      const [pendingRes, otherRes] = await Promise.all([
        tenantDb.member.updateMany({
          where: { id: { in: uniqueIds }, tenantId: access.tenantId, status: "pending_verification" },
          data: {
            status: "active",
            emailVerified: new Date(),
            passwordResetToken: null,
            passwordResetExpires: null,
          },
        }),
        tenantDb.member.updateMany({
          where: { id: { in: uniqueIds }, tenantId: access.tenantId, status: { not: "pending_verification" } },
          data: { status: "active" },
        }),
      ])
      const count = (pendingRes?.count ?? 0) + (otherRes?.count ?? 0)
      logAudit({
        tenantId: access.tenantId,
        userId: session.user.id,
        action: "app_members.bulk_activate",
        entity: "Member",
        entityId: access.tenantId,
        data: { count },
      })
      return NextResponse.json({ ok: true, count }, { headers: { "Cache-Control": "private, no-store" } })
    }

    // action === "delete"
    const res = await tenantDb.member.deleteMany({
      where: { id: { in: uniqueIds }, tenantId: access.tenantId },
    })
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_members.bulk_delete",
      entity: "Member",
      entityId: access.tenantId,
      data: { count: res.count },
    })
    return NextResponse.json({ ok: true, count: res.count }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)
