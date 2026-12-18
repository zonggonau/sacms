import { NextResponse } from "next/server"
import { z } from "zod"
import { db, getTenantDbById } from "@/lib/database"
import { checkMemberMetadata, readMemberFields } from "@/lib/member-fields"
import { hashMemberPassword } from "@/lib/member-auth"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"

const MEMBER_FIELDS = {
  id: true, email: true, name: true, avatar: true, role: true, status: true,
  metadata: true, createdAt: true, updatedAt: true, lastLoginAt: true, emailVerified: true,
} as const

const SESSION_FIELDS = {
  id: true,
  userAgent: true,
  ipAddress: true,
  createdAt: true,
  expiresAt: true,
  revokedAt: true,
} as const

const UpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
  role: z.string().regex(/^[a-z0-9-]{1,60}$/, "role must be a lowercase slug").optional(),
  status: z.enum(["active", "suspended", "pending_verification"]).optional(),
  emailVerified: z.boolean().optional(),
  metadata: z
    .record(z.string(), z.unknown())
    .refine((val) => JSON.stringify(val).length <= 16384, "Metadata payload too large")
    .optional(),
  password: z.string().min(8, "Kata sandi minimal 8 karakter").max(128).optional(),
})

export const GET = withStaffAuth(async (_request, context, { access }) => {
  const { memberId } = await context.params
  const tenantDb = await getTenantDbById(access.tenantId)
  const member = await tenantDb.member.findFirst({
    where: { id: memberId, tenantId: access.tenantId },
    select: MEMBER_FIELDS,
  })
  if (!member) return apiError("not_found", { message: "Member not found" })

  const sessions =
    typeof tenantDb.memberSession?.findMany === "function"
      ? await tenantDb.memberSession
          .findMany({
            where: { memberId, tenantId: access.tenantId },
            select: SESSION_FIELDS,
            orderBy: { createdAt: "desc" },
            take: 30,
          })
          .catch(() => [])
      : []

  return NextResponse.json({ member, sessions }, { headers: { "Cache-Control": "private, no-store" } })
}, { minRole: "admin" })

export const PATCH = withStaffAuth(
  async (request, context, { access, session }) => {
    const { memberId } = await context.params
    const tenantDb = await getTenantDbById(access.tenantId)
    const member = await tenantDb.member.findFirst({ where: { id: memberId, tenantId: access.tenantId } })
    if (!member) return apiError("not_found", { message: "Member not found" })

    const body = await readJson(request, UpdateSchema)
    if (!body.ok) return body.response

    const { password, emailVerified, ...rest } = body.data
    if (rest.role === "public") {
      return apiError("validation", { message: 'The "public" role is reserved for unauthenticated requests' })
    }
    // A role, if given, must be one this tenant actually defines.
    if (rest.role !== undefined && rest.role !== "authenticated") {
      const known = await tenantDb.memberRole.findFirst({
        where: { tenantId: access.tenantId, slug: rest.role },
        select: { id: true },
      })
      if (!known) return apiError("validation", { message: `Unknown member role: ${rest.role}` })
    }

    if (rest.metadata) {
      const policy = await db.tenant.findUnique({ where: { id: access.tenantId }, select: { memberFields: true } })
      const problem = checkMemberMetadata(readMemberFields(policy?.memberFields), rest.metadata, { actor: "admin" })
      if (problem) return apiError("validation", { message: problem })
    }

    const data: Record<string, unknown> = { ...rest }
    if (password) data.passwordHash = await hashMemberPassword(password)

    // Keep emailVerified & pending verification token consistent with admin actions
    if (emailVerified === true) {
      data.emailVerified = member.emailVerified ?? new Date()
      data.passwordResetToken = null
      data.passwordResetExpires = null
      if (rest.status === undefined && member.status === "pending_verification") {
        data.status = "active"
      }
    } else if (emailVerified === false) {
      data.emailVerified = null
    } else if (rest.status === "active" && member.status === "pending_verification") {
      // Activating a pending_verification user manually confirms their email too
      data.emailVerified = member.emailVerified ?? new Date()
      data.passwordResetToken = null
      data.passwordResetExpires = null
    }

    const updated = await tenantDb.member.update({
      where: { id: memberId, tenantId: access.tenantId },
      data,
      select: MEMBER_FIELDS,
    })

    // Security: immediately revoke all active refresh sessions when an admin
    // resets a member's password or suspends their account.
    let revokedSessions = 0
    const mustRevokeSessions = Boolean(password) || rest.status === "suspended"
    if (mustRevokeSessions && typeof tenantDb.memberSession?.updateMany === "function") {
      const revoked = await tenantDb.memberSession.updateMany({
        where: { memberId, tenantId: access.tenantId, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      revokedSessions = revoked?.count ?? 0
    }

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_member.updated",
      entity: "Member",
      entityId: memberId,
      data: {
        role: rest.role ?? member.role,
        status: (data.status as string | undefined) ?? member.status,
        passwordReset: Boolean(password),
        emailVerified: updated.emailVerified !== null,
        revokedSessions,
      },
    })
    return NextResponse.json(
      { member: updated, revokedSessions },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)

export const DELETE = withStaffAuth(
  async (_request, context, { access, session }) => {
    const { memberId } = await context.params
    const tenantDb = await getTenantDbById(access.tenantId)
    const member = await tenantDb.member.findFirst({ where: { id: memberId, tenantId: access.tenantId } })
    if (!member) return apiError("not_found", { message: "Member not found" })

    await tenantDb.member.delete({ where: { id: memberId, tenantId: access.tenantId } })
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_member.deleted",
      entity: "Member",
      entityId: memberId,
      data: { email: member.email, role: member.role },
    })
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)
