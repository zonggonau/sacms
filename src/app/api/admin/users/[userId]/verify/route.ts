import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { sendVerificationEmail } from "@/lib/mail"
import { isMailConfigured } from "@/lib/settings"
import { logAudit } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"
import { revokeUserSessions } from "@/lib/auth-revocation"
import crypto from "crypto"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"

const verifyActionSchema = z.object({
  action: z.enum(["send_email", "manual_verify", "revoke_verify"]).default("send_email"),
})

export const POST = withAdminAuth(
  async (request, context, { session }) => {
    const { userId } = await context.params
    const parsed = await readJson(request, verifyActionSchema)
    if (!parsed.ok) return parsed.response
    const { action } = parsed.data

    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        emailVerified: true,
      },
    })

    if (!user) {
      return apiError("not_found", { message: "User tidak ditemukan" })
    }

    if (user.role === "super_admin" && session.user.role !== "super_admin") {
      return apiError("forbidden", { message: "Only a super admin can change a super admin's verification status" })
    }

    // 1. Manual Verification by Super Admin
    if (action === "manual_verify") {
      await db.user.update({
        where: { id: user.id },
        data: { emailVerified: new Date() },
      })

      await db.verificationToken.deleteMany({
        where: { identifier: user.email },
      })

      logAudit({
        action: "auth.verify",
        userId: session.user.id,
        entity: "User",
        entityId: user.id,
        data: { actorEmail: session.user.email || "superadmin", method: "admin_manual_verify", userEmail: user.email },
      })

      return NextResponse.json({
        success: true,
        message: `Akun ${user.email} berhasil diverifikasi secara manual oleh Super Admin.`,
      })
    }

    // 2. Revoke Verification
    if (action === "revoke_verify") {
      if (user.id === session.user.id) {
        return apiError("validation", { message: "Anda tidak dapat mencabut status verifikasi akun Anda sendiri." })
      }

      await db.user.update({
        where: { id: user.id },
        data: { emailVerified: null },
      })

      // Also terminate active sessions immediately so revocation takes effect right away
      await Promise.all([
        revokeUserSessions(user.id),
        db.session?.deleteMany ? db.session.deleteMany({ where: { userId: user.id } }).catch(() => {}) : Promise.resolve(),
      ])

      logAudit({
        action: "auth.unverify",
        userId: session.user.id,
        entity: "User",
        entityId: user.id,
        data: {
          actorEmail: session.user.email || "superadmin",
          method: "admin_revoke_verify",
          userEmail: user.email,
          sessionsRevoked: true,
        },
      })

      return NextResponse.json({
        success: true,
        message: `Status verifikasi akun ${user.email} dicabut dan semua sesi aktif diputus.`,
      })
    }

    // 3. Send Verification Email with Fresh Token (rate-limited to prevent SMTP/Resend abuse)
    const rl = await rateLimit(`admin:user:verify_email:${user.id}`, { limit: 3, windowSeconds: 600 })
    if (!rl.success) {
      return apiError("rate_limited", {
        message: "Tautan aktivasi terlalu sering dikirim untuk akun ini. Coba lagi dalam beberapa menit.",
      })
    }

    const hasMailService = await isMailConfigured()
    if (!hasMailService) {
      return apiError("validation", {
        message: "Layanan email (Resend atau SMTP) belum dikonfigurasi. Silakan atur konfigurasi email di menu Settings > Email / SMTP terlebih dahulu.",
      })
    }

    const token = crypto.randomBytes(32).toString("hex")
    const expires = new Date()
    expires.setHours(expires.getHours() + 24)

    await db.verificationToken.deleteMany({
      where: { identifier: user.email },
    })

    await db.verificationToken.create({
      data: {
        identifier: user.email,
        token,
        expires,
      },
    })

    try {
      await sendVerificationEmail(user.email, token, user.name || "User")

      logAudit({
        action: "auth.send_verification",
        userId: session.user.id,
        entity: "User",
        entityId: user.id,
        data: { actorEmail: session.user.email || "superadmin", userEmail: user.email, tokenExpiryHours: 24 },
      })

      return NextResponse.json({
        success: true,
        message: `Tautan aktivasi email berhasil dikirim ke ${user.email} (berlaku selama 24 jam).`,
      })
    } catch (mailErr) {
      console.error("[Admin Users] Failed to send verification email:", mailErr)
      return apiError("internal", {
        message: "Gagal mengirim email aktivasi. Periksa konfigurasi SMTP/Resend di Platform Settings.",
      })
    }
  },
)
