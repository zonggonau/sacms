import crypto from "crypto"
import { NextResponse } from "next/server"
import { db, getTenantDbById } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { sendMemberVerificationEmail } from "@/lib/mail"
import { logAudit } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"

/**
 * POST — generate a fresh 24-hour verification code and dispatch a
 * verification email to an unverified end-user member.
 */
export const POST = withStaffAuth(
  async (_request, context, { access, session }) => {
    const { memberId } = await context.params

    const rl = await rateLimit(`resend-member-verify:${access.tenantId}:${memberId}`, {
      limit: 3,
      windowSeconds: 300,
    })
    if (!rl.success) {
      return NextResponse.json(
        { error: "Email verifikasi baru saja dikirim. Tunggu beberapa menit sebelum mengirim ulang." },
        { status: 429 },
      )
    }

    const tenantDb = await getTenantDbById(access.tenantId)
    const [member, tenant] = await Promise.all([
      tenantDb.member.findFirst({
        where: { id: memberId, tenantId: access.tenantId },
        select: { id: true, email: true, name: true, status: true, emailVerified: true },
      }),
      db.tenant.findUnique({
        where: { id: access.tenantId },
        select: {
          slug: true,
          name: true,
          brandName: true,
          customEmailSender: true,
          memberEmailConfirmationRedirect: true,
          memberPasswordResetRedirect: true,
        },
      }),
    ])

    if (!member || !tenant) return apiError("not_found", { message: "Member not found" })
    if (member.status === "suspended") {
      return apiError("validation", { message: "Tidak dapat mengirim verifikasi untuk pengguna yang ditangguhkan." })
    }
    if (member.emailVerified && member.status === "active") {
      return apiError("validation", { message: "Email pengguna ini sudah terverifikasi." })
    }

    const verifyToken = crypto.randomBytes(32).toString("hex")
    const verifyTokenHash = `verify:${crypto.createHash("sha256").update(verifyToken).digest("hex")}`
    await tenantDb.member.update({
      where: { id: member.id, tenantId: access.tenantId },
      data: {
        passwordResetToken: verifyTokenHash,
        passwordResetExpires: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    })

    await sendMemberVerificationEmail(tenant, member.email, verifyToken, member.name || "Pengguna")

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_member.verification_resent",
      entity: "Member",
      entityId: member.id,
      data: { email: member.email },
    })

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)
