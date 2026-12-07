"use server"

import { db } from "@/lib/database"
import { hashPassword } from "@/lib/auth"
import { sendVerificationEmail, sendPasswordResetEmail } from "@/lib/mail"
import crypto from "crypto"
import { headers } from "next/headers"
import { checkActionRateLimit } from "@/lib/rate-limit"
import { revokeUserSessions } from "@/lib/auth-revocation"

type ForgotPasswordResult = { success?: true; message?: string; error?: string }

const INVITED_ACCOUNT_MESSAGE =
  "Email ini sudah diundang ke sebuah workspace. Aktifkan akun lewat Lupa Kata Sandi di halaman masuk: tautan yang dikirim ke email Anda akan mengatur kata sandi sekaligus mengaktifkan akun."

const FORGOT_PASSWORD_RESPONSE: ForgotPasswordResult = {
  success: true,
  message:
    "Jika email tersebut terdaftar, tautan reset kata sandi akan dikirim. Belum menerima dalam beberapa menit? Periksa folder spam atau coba lagi.",
}

export async function registerUser(formData: any) {
  try {
    const rlError = await checkActionRateLimit("register", await headers(), 5, 60)
    if (rlError) return { error: rlError }

    const { name, email, password } = formData

    if (!email || !password || !name) {
      return { error: "Semua kolom wajib diisi" }
    }
    if (password.length > 128) {
      return { error: "Kata sandi maksimal 128 karakter" }
    }

    const getPasswordStrength = (p: string) => {
      let score = 0
      if (p.length >= 8) score += 1
      if (/\d/.test(p)) score += 1
      if (/[!@#$%^&*(),.?":{}|<>]/.test(p)) score += 1
      if (/[A-Z]/.test(p)) score += 1
      return score
    }

    if (getPasswordStrength(password) < 3) {
      return { error: "Kata sandi terlalu lemah. Pastikan minimal berstatus 'Kuat'." }
    }

    const { registrationBlockReason } = await import("@/lib/registration-policy")
    const blocked = await registrationBlockReason(email)
    if (blocked) return { error: blocked }

    const existingUser = await db.user.findUnique({
      where: { email: email.toLowerCase() },
    })

    const { isMailConfigured } = await import("@/lib/settings")
    const hasMailService = await isMailConfigured()

    if (existingUser) {
      if (existingUser.emailVerified) {
        return { error: "Akun dengan email ini sudah terdaftar dan terverifikasi. Silakan masuk." }
      } else if (!existingUser.password) {
        // A passwordless pending account was created by a workspace invite
        // (Tambah Anggota). It is claimed through Lupa Kata Sandi, whose link
        // proves inbox ownership; setting a password from this unauthenticated
        // form would let anyone take over someone else's invite.
        return { error: INVITED_ACCOUNT_MESSAGE }
      } else {
        if (!hasMailService) {
          // Auto-verify existing unverified user if mail service is not active
          await db.user.update({
            where: { id: existingUser.id },
            data: { emailVerified: new Date() }
          })
          return {
            success: true,
            autoVerified: true,
            message: "Akun Anda telah diaktifkan secara otomatis. Silakan masuk."
          }
        }

        // Generate Verification Token
        const token = crypto.randomBytes(32).toString("hex")
        const expires = new Date()
        expires.setHours(expires.getHours() + 24)

        // Remove old unverified tokens
        await db.verificationToken.deleteMany({
          where: { identifier: existingUser.email },
        })

        await db.verificationToken.create({
          data: {
            identifier: existingUser.email,
            token,
            expires,
          },
        })

        // Send email safely
        try {
          await sendVerificationEmail(existingUser.email, token, existingUser.name || "User")
          return { 
            success: true, 
            message: "Akun sudah terdaftar. Kami telah mengirim ulang email verifikasi ke kotak masuk Anda." 
          }
        } catch (mailErr) {
          console.error("Failed to resend verification email:", mailErr)
          if (process.env.NODE_ENV !== "production") {
            await db.user.update({
              where: { id: existingUser.id },
              data: { emailVerified: new Date() },
            })
            return {
              success: true,
              autoVerified: true,
              message: "Akun Anda telah diaktifkan secara otomatis (mode development). Silakan masuk.",
            }
          }
          return {
            success: true,
            emailDeliveryWarning: true,
            message: "Akun sudah terdaftar namun email verifikasi gagal dikirim. Silakan coba kirim ulang verifikasi beberapa saat lagi atau hubungi admin.",
          }
        }
      }
    }

    // Check if Super Admin already exists in the system
    let isFirstUser = false
    if (typeof db.user?.findFirst === "function") {
      const superAdmin = await db.user.findFirst({
        where: { role: "super_admin" },
      })
      isFirstUser = !superAdmin
    } else if (typeof db.user?.count === "function") {
      const count = await db.user.count().catch(() => 0)
      isFirstUser = count === 0
    }

    // Hash password
    const hashedPassword = await hashPassword(password)

    // Generate unique 16-character alphanumeric owner slug (e.g. u8f9c1d2e3b4a5f6)
    const ownerSlug = "u" + crypto.randomBytes(7).toString("hex")

    // Create user:
    // - If no Super Admin exists: this user is Super Admin (auto-verified).
    // - If Super Admin exists: regular 'user'.
    const userRole = isFirstUser ? "super_admin" : "user"

    const user = await db.user.create({
      data: {
        name,
        email: email.toLowerCase(),
        password: hashedPassword,
        role: userRole,
        ownerSlug: isFirstUser ? "admin" : ownerSlug,
        plan: isFirstUser ? "enterprise" : "free",
        emailVerified: isFirstUser ? new Date() : null,
      },
    })

    if (isFirstUser) {
      // Let the edge proxy stop probing /api/auth/check-first-user on every landing hit.
      try {
        const { getRedis } = await import("@/lib/redis")
        await getRedis()?.set("system:first-user-done", "1")
      } catch {
        // non-fatal: proxy falls back to the self-fetch
      }
      return {
        success: true,
        isFirstUser: true,
        autoVerified: true,
        message: "Akun Super Admin berhasil dibuat. Silakan masuk."
      }
    }

    // For all subsequent users: Generate Verification Token (24 hours validity)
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

    // Send activation email
    try {
      await sendVerificationEmail(user.email, token, user.name || "User")
      return { 
        success: true, 
        isFirstUser: false,
        autoVerified: false,
        message: "Pendaftaran berhasil! Kami telah mengirimkan tautan aktivasi ke email Anda." 
      }
    } catch (mailErr: any) {
      console.error("Failed to send verification email during signup:", mailErr)
      return {
        success: true,
        isFirstUser: false,
        autoVerified: false,
        emailDeliveryWarning: true,
        message: "Pendaftaran berhasil dibuat! Namun layanan email sedang mengalami antrean. Anda dapat mengklik 'Kirim Ulang Email' di halaman ini."
      }
    }
  } catch (error) {
    console.error("Registration Error:", error)
    return { error: "Terjadi kesalahan pada server" }
  }
}

export async function resendVerificationAction(email: string): Promise<{ success?: boolean; message?: string; error?: string }> {
  try {
    const rlError = await checkActionRateLimit("resend_verification", await headers(), 5, 300)
    if (rlError) return { error: rlError }

    if (!email) {
      return { error: "Email wajib diisi" }
    }

    const cleanEmail = email.toLowerCase().trim()
    const user = await db.user.findUnique({
      where: { email: cleanEmail },
    })

    const genericSuccess = {
      success: true,
      message: "Jika email terdaftar dan belum diverifikasi, tautan aktivasi baru telah dikirimkan. Silakan periksa kotak masuk atau spam.",
    }

    if (!user || user.emailVerified) {
      return genericSuccess
    }

    // Generate Verification Token (24 hours validity)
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

    await sendVerificationEmail(user.email, token, user.name || "User")

    return { 
      success: true, 
      message: `Tautan aktivasi baru telah dikirimkan ke ${user.email}. Silakan periksa kotak masuk atau spam.` 
    }
  } catch (error: any) {
    console.error("Resend Verification Error:", error)
    return { error: error?.message || "Gagal mengirim ulang email verifikasi. Coba beberapa saat lagi." }
  }
}

export async function forgotPassword(email: string): Promise<ForgotPasswordResult> {

  try {
    const rlError = await checkActionRateLimit("forgot-password", await headers(), 5, 60)
    if (rlError) return { error: rlError }

    if (!email) {
      return { error: "Email wajib diisi" }
    }

    const user = await db.user.findUnique({
      where: { email: email.toLowerCase() },
    })

    // Registered and unregistered emails must get an identical response, or the
    // form becomes an account-enumeration oracle. Failures are reported to ops.
    if (!user) return FORGOT_PASSWORD_RESPONSE

    const token = crypto.randomBytes(32).toString("hex")
    const expires = new Date()
    expires.setHours(expires.getHours() + 1)

    try {
      await db.verificationToken.create({
        data: { identifier: `reset:${user.email}`, token, expires },
      })
      await sendPasswordResetEmail(user.email, token)
    } catch (err) {
      await db.verificationToken.deleteMany({ where: { token } }).catch(() => {})
      console.error("Password reset delivery failed:", err)
      import("@sentry/nextjs")
        .then((Sentry) => Sentry.captureException(err, { tags: { action: "forgot-password" } }))
        .catch(() => {})
    }

    return FORGOT_PASSWORD_RESPONSE
  } catch (error) {
    console.error("Forgot Password Error:", error)
    return { error: "Terjadi kesalahan pada server" }
  }
}

export async function resetPassword(formData: any) {
  try {
    const rlError = await checkActionRateLimit("reset-password", await headers(), 10, 60)
    if (rlError) return { error: rlError }

    const { token, password } = formData

    if (!token || !password) {
      return { error: "Token dan kata sandi baru wajib diisi" }
    }

    const getPasswordStrength = (p: string) => {
      let score = 0
      if (p.length >= 8) score += 1
      if (/\d/.test(p)) score += 1
      if (/[!@#$%^&*(),.?":{}|<>]/.test(p)) score += 1
      if (/[A-Z]/.test(p)) score += 1
      return score
    }

    if (getPasswordStrength(password) < 3) {
      return { error: "Kata sandi terlalu lemah. Pastikan minimal berstatus 'Kuat'." }
    }

    // Find the token
    const verificationToken = await db.verificationToken.findUnique({
      where: { token },
    })

    if (!verificationToken || !verificationToken.identifier.startsWith("reset:")) {
      return { error: "Tautan tidak valid atau sudah kadaluarsa" }
    }

    if (new Date() > verificationToken.expires) {
      await db.verificationToken.delete({ where: { token } })
      return { error: "Tautan verifikasi telah kadaluarsa" }
    }

    const email = verificationToken.identifier.replace("reset:", "")

    const user = await db.user.findUnique({
      where: { email },
    })

    if (!user) {
      return { error: "Pengguna tidak ditemukan" }
    }

    // Hash new password
    const hashedPassword = await hashPassword(password)

    const changed = await db.$transaction(async (tx) => {
      const [account] = await tx.$queryRaw<Array<{ emailVerified: Date | null }>>`
        SELECT "emailVerified" FROM "users" WHERE id = ${user.id} AND email = ${email} FOR UPDATE
      `
      if (!account) return false
      const consumed = await tx.verificationToken.deleteMany({
        where: { token, identifier: verificationToken.identifier, expires: { gt: new Date() } },
      })
      if (!consumed.count) return false

      // Possession of the link sent to this exact inbox proves ownership.
      await tx.user.update({
        where: { id: user.id },
        data: { password: hashedPassword, emailVerified: account.emailVerified ?? new Date() },
      })
      await tx.verificationToken.deleteMany({ where: { identifier: verificationToken.identifier } })
      return true
    })
    if (!changed) return { error: "Tautan tidak valid atau sudah kadaluarsa" }

    // Immediately invalidate all existing JWT/DB sessions after password reset
    await Promise.all([
      revokeUserSessions(user.id),
      db.session?.deleteMany ? db.session.deleteMany({ where: { userId: user.id } }).catch(() => {}) : Promise.resolve(),
    ])

    return { 
      success: true, 
      message: "Kata sandi berhasil diatur ulang. Silakan masuk dengan kata sandi baru Anda." 
    }
  } catch (error) {
    console.error("Reset Password Error:", error)
    return { error: "Terjadi kesalahan pada server" }
  }
}
