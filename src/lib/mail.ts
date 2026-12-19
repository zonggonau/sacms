import nodemailer, { type Transporter } from "nodemailer"
import { Resend } from "resend"
import { getResolvedMailConfig, getPlatformSettings } from "./settings"

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function stripHeaderNewlines(s: string): string {
  return s.replace(/[\r\n]+/g, " ").trim()
}

// Cached transporter per config signature
let cachedTransporter: Transporter | null = null
let cachedSignature = ""

async function getTransporter(): Promise<Transporter | null> {
  const config = await getResolvedMailConfig()
  const sig = `${config.smtpHost}:${config.smtpPort}:${config.smtpUser}:${config.smtpPass}:${config.smtpSecure}`

  if (cachedTransporter && cachedSignature === sig) {
    return cachedTransporter
  }

  if (config.smtpHost && config.smtpPort) {
    // Use real SMTP server from settings or .env
    cachedTransporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: config.smtpUser ? {
        user: config.smtpUser,
        pass: config.smtpPass,
      } : undefined,
    })
    cachedSignature = sig
    return cachedTransporter
  }

  if (process.env.NODE_ENV !== "production") {
    // Generate test SMTP service account from ethereal.email in dev only
    try {
      console.warn("No SMTP config found. Using Ethereal Email for local dev...")
      const testAccount = await nodemailer.createTestAccount()
      
      cachedTransporter = nodemailer.createTransport({
        host: "smtp.ethereal.email",
        port: 587,
        secure: false,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      })
      cachedSignature = "ethereal"
      return cachedTransporter
    } catch {
      return null
    }
  }

  return null
}

async function getResendClient(): Promise<{ client: Resend | null; fromEmail: string }> {
  const config = await getResolvedMailConfig()
  if (config.resendApiKey) {
    return {
      client: new Resend(config.resendApiKey),
      fromEmail: config.resendFrom || "SaCMS <noreply@mail.sacms.cloud>",
    }
  }
  return { client: null, fromEmail: config.resendFrom || "SaCMS <noreply@mail.sacms.cloud>" }
}

/** Logo image with "Smart CMS" under the wordmark, which starts 23px in. */
const emailLogo = (baseUrl: string) =>
  `<div><img src="${baseUrl}/assets/img/header-footer-black-email.png" alt="SaCMS" height="28" style="display: block; width: auto;" /><div style="margin: -5px 0 0 23px; font-size: 10px; line-height: 12px; font-weight: 600; color: #64748b;">Smart CMS</div></div>`

export async function getBaseUrl(): Promise<string> {
  try {
    const settings = await getPlatformSettings()
    if (settings.siteUrl && settings.siteUrl.startsWith("http")) {
      return settings.siteUrl.replace(/\/$/, "")
    }
  } catch {}

  if (process.env.NEXT_PUBLIC_APP_URL && process.env.NEXT_PUBLIC_APP_URL.startsWith("http")) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")
  }
  if (process.env.NEXTAUTH_URL && process.env.NEXTAUTH_URL.startsWith("http") && !process.env.NEXTAUTH_URL.includes("localhost")) {
    return process.env.NEXTAUTH_URL.replace(/\/$/, "")
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`.replace(/\/$/, "")
  }
  if (process.env.NODE_ENV === "production") {
    return "https://sacms.cloud"
  }
  return process.env.NEXTAUTH_URL?.replace(/\/$/, "") || "http://localhost:3000"
}

export async function sendVerificationEmail(email: string, token: string, name: string = "User") {
  const baseUrl = await getBaseUrl()
  const verifyUrl = `${baseUrl}/api/auth/verify?token=${encodeURIComponent(token)}`
  const safeName = escapeHtml(name)
  const safeVerifyUrl = escapeHtml(verifyUrl)
  const safeBaseUrl = escapeHtml(baseUrl)
  const subject = "Verifikasi Alamat Email Anda — SaCMS"
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <div style="margin-bottom: 20px; border-bottom: 2px solid #f97316; padding-bottom: 12px; display: flex; align-items: center; gap: 8px;">
        ${emailLogo(safeBaseUrl)}
      </div>
      <h2 style="color: #0f172a; margin-top: 0;">Selamat Datang di SaCMS!</h2>
      <p style="color: #334155; font-size: 15px; line-height: 1.6;">Halo <strong>${safeName}</strong>,</p>
      <p style="color: #475569; font-size: 14px; line-height: 1.6;">Terima kasih telah mendaftar di SaCMS (Smart Content Management System). Silakan klik tombol di bawah untuk memverifikasi alamat email Anda dan mengaktifkan akun:</p>
      <div style="margin: 28px 0;">
        <a href="${safeVerifyUrl}" style="background-color: #f97316; color: white; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px rgba(249, 115, 22, 0.25);">Verifikasi Email Saya</a>
      </div>
      <p style="color: #64748b; font-size: 13px;">Atau salin tautan berikut ke browser Anda:</p>
      <p style="word-break: break-all; color: #f97316; font-size: 13px;"><a href="${safeVerifyUrl}" style="color: #f97316;">${safeVerifyUrl}</a></p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
      <p style="color: #94a3b8; font-size: 12px;">Jika Anda tidak merasa mendaftar di SaCMS, abaikan email ini.</p>
    </div>
  `

  const { client: resend, fromEmail } = await getResendClient()
  if (resend) {
    try {
      console.log(`[Mail] Attempting to send verification email to ${email} via Resend (${fromEmail})...`)
      const res = await resend.emails.send({
        from: fromEmail,
        to: email,
        subject,
        html,
      })

      if (res.error) {
        console.warn("⚠️ [Mail] Resend returned error, falling back to SMTP:", res.error.message || JSON.stringify(res.error))

        // If domain is not verified, attempt Resend sandbox sender (onboarding@resend.dev)
        if (res.error.message?.includes("domain is not verified") && !fromEmail.includes("resend.dev")) {
          console.log("[Mail] Domain mail.sacms.cloud not verified on Resend. Trying sandbox sender 'onboarding@resend.dev'...")
          try {
            const sandboxRes = await resend.emails.send({
              from: "SaCMS <onboarding@resend.dev>",
              to: email,
              subject,
              html,
            })
            if (!sandboxRes.error) {
              console.log("✅ [Mail] Verification email sent via Resend sandbox (onboarding@resend.dev). ID:", sandboxRes.data?.id)
              return sandboxRes
            } else {
              console.warn("⚠️ [Mail] Resend sandbox error:", sandboxRes.error.message)
            }
          } catch (sandboxErr: any) {
            console.warn("⚠️ [Mail] Resend sandbox exception:", sandboxErr?.message || sandboxErr)
          }
        }
      } else {
        console.log("✅ [Mail] Verification email successfully sent via Resend. ID:", res.data?.id)
        return res
      }
    } catch (err: any) {
      console.warn("⚠️ [Mail] Resend exception, falling back to SMTP:", err?.message || err)
    }
  }

  // Fallback to SMTP / Ethereal
  try {
    const t = await getTransporter()
    if (!t) {
      console.warn("⚠️ [Mail] No email provider (Resend or SMTP) configured. Skipping email dispatch.")
      if (process.env.NODE_ENV !== "production") {
        console.log("================================================================")
        console.log("🔗 [DEV] DIRECT VERIFICATION LINK (Copy & Paste to Browser):")
        console.log(verifyUrl)
        console.log("================================================================")
        return { success: false, fallbackUrl: verifyUrl }
      }
      return { success: false }
    }
    const mailConfig = await getResolvedMailConfig()
    const info = await t.sendMail({
      from: mailConfig.smtpFrom || fromEmail || '"SaCMS" <noreply@mail.sacms.cloud>',
      to: email,
      subject,
      html,
    })

    if (info.messageId && !mailConfig.smtpHost && process.env.NODE_ENV !== "production") {
      console.log("=========================================")
      console.log("✉️  VERIFICATION EMAIL SENT TO ETHEREAL!")
      console.log("Preview URL: %s", nodemailer.getTestMessageUrl(info))
      console.log("Direct Link: %s", verifyUrl)
      console.log("=========================================")
    } else {
      console.log("✅ [Mail] Verification email sent via SMTP. MessageId:", info.messageId)
    }
    return info
  } catch (smtpErr: any) {
    console.error("❌ [Mail] SMTP send error:", smtpErr?.message || smtpErr)
    if (process.env.NODE_ENV !== "production") {
      console.log("================================================================")
      console.log("🔗 [DEV FALLBACK] DIRECT VERIFICATION LINK (Copy & Paste to Browser):")
      console.log(verifyUrl)
      console.log("================================================================")
      return { success: false, fallbackUrl: verifyUrl }
    }
    throw new Error(smtpErr?.message || "Gagal mengirim email verifikasi via SMTP.")
  }
}

export async function sendPasswordResetEmail(email: string, token: string) {
  const baseUrl = await getBaseUrl()
  const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`
  const safeResetUrl = escapeHtml(resetUrl)
  const safeBaseUrl = escapeHtml(baseUrl)
  const subject = "Atur Ulang Kata Sandi — SaCMS"
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <div style="margin-bottom: 20px; border-bottom: 2px solid #f97316; padding-bottom: 12px; display: flex; align-items: center; gap: 8px;">
        ${emailLogo(safeBaseUrl)}
      </div>
      <h2 style="color: #0f172a; margin-top: 0;">Permintaan Reset Kata Sandi</h2>
      <p style="color: #475569; font-size: 14px; line-height: 1.6;">Kami menerima permintaan untuk mengatur ulang kata sandi akun SaCMS Anda. Klik tombol di bawah untuk membuat kata sandi baru:</p>
      <div style="margin: 28px 0;">
        <a href="${safeResetUrl}" style="background-color: #f97316; color: white; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px rgba(249, 115, 22, 0.25);">Atur Ulang Kata Sandi</a>
      </div>
      <p style="color: #64748b; font-size: 13px;">Atau salin tautan berikut ke browser Anda:</p>
      <p style="word-break: break-all; color: #f97316; font-size: 13px;"><a href="${safeResetUrl}" style="color: #f97316;">${safeResetUrl}</a></p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
      <p style="color: #94a3b8; font-size: 12px;">Jika Anda tidak meminta reset kata sandi, abaikan email ini.</p>
    </div>
  `

  const { client: resend, fromEmail } = await getResendClient()
  if (resend) {
    try {
      console.log(`[Mail] Attempting to send password reset email to ${email} via Resend (${fromEmail})...`)
      const res = await resend.emails.send({
        from: fromEmail,
        to: email,
        subject,
        html,
      })

      if (res.error) {
        console.warn("⚠️ [Mail] Resend returned error on password reset, falling back to SMTP:", res.error.message || JSON.stringify(res.error))

        // If domain is not verified, attempt Resend sandbox sender (onboarding@resend.dev)
        if (res.error.message?.includes("domain is not verified") && !fromEmail.includes("resend.dev")) {
          console.log("[Mail] Domain not verified on Resend. Trying sandbox sender 'onboarding@resend.dev' for password reset...")
          try {
            const sandboxRes = await resend.emails.send({
              from: "SaCMS <onboarding@resend.dev>",
              to: email,
              subject,
              html,
            })
            if (!sandboxRes.error) {
              console.log("✅ [Mail] Password reset email sent via Resend sandbox (onboarding@resend.dev). ID:", sandboxRes.data?.id)
              return sandboxRes
            }
          } catch (sandboxErr: any) {
            console.warn("⚠️ [Mail] Resend sandbox reset exception:", sandboxErr?.message || sandboxErr)
          }
        }
      } else {
        console.log("✅ [Mail] Password reset email successfully sent via Resend. ID:", res.data?.id)
        return res
      }
    } catch (err: any) {
      console.warn("⚠️ [Mail] Resend password reset exception, falling back to SMTP:", err?.message || err)
    }
  }

  // Fallback to SMTP
  try {
    const t = await getTransporter()
    if (!t) {
      throw new Error("No email provider is configured")
    }
    const mailConfig = await getResolvedMailConfig()
    const info = await t.sendMail({
      from: mailConfig.smtpFrom || fromEmail || '"SaCMS" <noreply@mail.sacms.cloud>',
      to: email,
      subject,
      html,
    })
    console.log("✅ [Mail] Password reset email sent via SMTP. MessageId:", info.messageId)
    return info
  } catch {
    throw new Error("Gagal mengirim email reset kata sandi.")
  }
}


/**
 * Build a member-facing auth link. Headless members live under a tenant and
 * their frontend is the developer's own app, so the link points at a
 * tenant-configured redirect when set, otherwise a SaCMS-hosted fallback page
 * scoped to the tenant. The one-time code is always passed as `?code=`.
 */
function buildMemberAuthLink(
  redirect: string | null | undefined,
  fallbackPath: string,
  code: string,
): string {
  if (redirect && /^https?:\/\//.test(redirect)) {
    const url = new URL(redirect)
    url.searchParams.set("code", code)
    return url.toString()
  }
  // fallbackPath already includes the tenant slug, e.g. /t/acme/verify-email
  return `${fallbackPath}${fallbackPath.includes("?") ? "&" : "?"}code=${encodeURIComponent(code)}`
}

async function dispatch(
  subject: string,
  html: string,
  to: string,
  fromOverride?: string | null,
) {
  const safeSubject = stripHeaderNewlines(subject)
  const safeFromOverride = fromOverride ? stripHeaderNewlines(fromOverride) : null
  const { client: resend, fromEmail } = await getResendClient()
  if (resend) {
    try {
      const res = await resend.emails.send({ from: safeFromOverride || fromEmail, to, subject: safeSubject, html })
      if (!res.error) {
        console.log("✅ [Mail] sent via Resend. ID:", res.data?.id)
        return res
      }
      console.warn("⚠️ [Mail] Resend error, falling back to SMTP:", res.error.message || JSON.stringify(res.error))
    } catch (err: any) {
      console.warn("⚠️ [Mail] Resend exception, falling back to SMTP:", err?.message || err)
    }
  }

  const t = await getTransporter()
  if (!t) {
    throw new Error("Layanan email belum dikonfigurasi (Resend API key atau SMTP).")
  }
  const mailConfig = await getResolvedMailConfig()
  const info = await t.sendMail({
    from: safeFromOverride || mailConfig.smtpFrom || fromEmail || '"SaCMS" <noreply@mail.sacms.cloud>',
    to,
    subject: safeSubject,
    html,
  })
  if (info.messageId && !mailConfig.smtpHost && process.env.NODE_ENV !== "production") {
    console.log("✉️  [Mail] Ethereal preview:", nodemailer.getTestMessageUrl(info))
  } else {
    console.log("✅ [Mail] sent via SMTP. MessageId:", info.messageId)
  }
  return info
}

type MemberMailTenant = {
  slug: string
  name?: string | null
  brandName?: string | null
  customEmailSender?: string | null
  memberEmailConfirmationRedirect?: string | null
  memberPasswordResetRedirect?: string | null
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`)
}

/** Shared HTML shell for the member auth emails. */
function memberAuthEmailHtml(copy: {
  heading: string
  body: string
  button: string
  linkFallback: string
  expiry: string
  link: string
}): string {
  const safeLink = escapeHtml(copy.link)
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <h2 style="color: #0f172a; margin-top: 0;">${copy.heading}</h2>
      <p style="color: #475569; font-size: 14px; line-height: 1.6;">${copy.body}</p>
      <div style="margin: 28px 0;">
        <a href="${safeLink}" style="background-color: #f97316; color: white; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">${copy.button}</a>
      </div>
      <p style="color: #64748b; font-size: 13px;">${copy.linkFallback}</p>
      <p style="word-break: break-all; color: #f97316; font-size: 13px;"><a href="${safeLink}" style="color: #f97316;">${safeLink}</a></p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
      <p style="color: #94a3b8; font-size: 12px;">${copy.expiry}</p>
    </div>`
}

/** Headless-member email copy, in Bahasa Indonesia — SaCMS's sole UI language. */
const MEMBER_EMAIL_COPY = {
  verify: {
    subject: "Verifikasi alamat email Anda — {brand}",
    heading: "Konfirmasi alamat email Anda",
    body: "Hai {name}, selamat datang di {brand}. Silakan konfirmasi alamat email Anda untuk mengaktifkan akun:",
    button: "Konfirmasi email",
    linkFallback: "Atau tempel tautan ini di browser Anda:",
    expiry: "Tautan ini kedaluwarsa dalam 24 jam. Jika Anda tidak membuat akun, abaikan email ini.",
  },
  reset: {
    subject: "Atur ulang kata sandi Anda — {brand}",
    heading: "Atur ulang kata sandi Anda",
    body: "Kami menerima permintaan untuk mengatur ulang kata sandi akun {brand} Anda. Klik di bawah untuk memilih kata sandi baru:",
    button: "Atur ulang kata sandi",
    linkFallback: "Atau tempel tautan ini di browser Anda:",
    expiry: "Tautan ini kedaluwarsa dalam 1 jam. Jika Anda tidak meminta ini, abaikan email ini.",
  },
} as const

/** Headless-member email-verification email, tenant-aware. */
export async function sendMemberVerificationEmail(
  tenant: MemberMailTenant,
  email: string,
  code: string,
  name: string = "there",
) {
  const t = MEMBER_EMAIL_COPY.verify
  const baseUrl = await getBaseUrl()
  const link = buildMemberAuthLink(
    tenant.memberEmailConfirmationRedirect,
    `${baseUrl}/t/${tenant.slug}/verify-email`,
    code,
  )
  const brand = tenant.brandName || tenant.name || "SaCMS"
  const subject = fill(t.subject, { brand: stripHeaderNewlines(brand) })
  const html = memberAuthEmailHtml({
    heading: t.heading,
    body: fill(t.body, { name: escapeHtml(name), brand: escapeHtml(brand) }),
    button: t.button,
    linkFallback: t.linkFallback,
    expiry: t.expiry,
    link,
  })
  return dispatch(subject, html, email, tenant.customEmailSender)
}

/** Headless-member password-reset email, tenant-aware. */
export async function sendMemberPasswordResetEmail(
  tenant: MemberMailTenant,
  email: string,
  code: string,
) {
  const t = MEMBER_EMAIL_COPY.reset
  const baseUrl = await getBaseUrl()
  const link = buildMemberAuthLink(
    tenant.memberPasswordResetRedirect,
    `${baseUrl}/t/${tenant.slug}/reset-password`,
    code,
  )
  const brand = tenant.brandName || tenant.name || "SaCMS"
  const subject = fill(t.subject, { brand: stripHeaderNewlines(brand) })
  const html = memberAuthEmailHtml({
    heading: t.heading,
    body: fill(t.body, { brand: escapeHtml(brand) }),
    button: t.button,
    linkFallback: t.linkFallback,
    expiry: t.expiry,
    link,
  })
  return dispatch(subject, html, email, tenant.customEmailSender)
}


export async function sendSupportNotificationEmail({
  to,
  recipientName = "Pengguna SaCMS",
  ticketId,
  subject,
  senderName,
  senderRole,
  messagePreview,
  viewUrl,
}: {
  to: string
  recipientName?: string
  ticketId: string
  subject: string
  senderName: string
  senderRole: "user" | "admin"
  messagePreview: string
  viewUrl: string
}) {
  const safeRecipientName = escapeHtml(recipientName)
  const safeSenderName = escapeHtml(senderName)
  const safeSubject = escapeHtml(subject)
  const safeMessagePreview = escapeHtml(messagePreview)
  const baseUrl = await getBaseUrl()

  // Header injection guard: a crafted ticket subject/sender name containing
  // CR/LF could otherwise inject extra headers into the raw email subject line.
  const isFromAdmin = senderRole === "admin"
  const emailSubject = isFromAdmin
    ? `[Support SaCMS] Balasan Tiket #${ticketId.slice(-6)}: ${stripHeaderNewlines(subject)}`
    : `[Tiket Baru #${ticketId.slice(-6)}] Pesan dari ${stripHeaderNewlines(senderName)}: ${stripHeaderNewlines(subject)}`

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <div style="margin-bottom: 20px; border-bottom: 2px solid #f97316; padding-bottom: 12px; display: flex; align-items: center; gap: 8px;">
        ${emailLogo(baseUrl)}
        <span style="font-size: 14px; font-weight: 700; color: #0f172a;">Support</span>
      </div>
      <h3 style="color: #0f172a; margin-top: 0;">Halo ${safeRecipientName},</h3>
      <p style="color: #475569; font-size: 14px; line-height: 1.6;">
        ${isFromAdmin ? `Tim IT / Customer Support SaCMS telah membalas tiket pertanyaan Anda:` : `Ada pesan baru dari <strong>${safeSenderName}</strong> untuk tiket support:`}
      </p>
      <div style="background-color: #f8fafc; border-left: 4px solid #f97316; padding: 16px; margin: 20px 0; border-radius: 6px;">
        <div style="font-size: 11px; font-weight: bold; text-transform: uppercase; color: #64748b; margin-bottom: 6px;">
          Tiket: ${safeSubject} (#${ticketId.slice(-6)})
        </div>
        <p style="margin: 0; color: #1e293b; font-size: 14px; font-style: italic; white-space: pre-wrap;">"${safeMessagePreview}"</p>
      </div>
      <div style="margin: 30px 0;">
        <a href="${escapeHtml(viewUrl)}" style="background-color: #f97316; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">
          Buka Percakapan Tiket
        </a>
      </div>
      <p style="color: #94a3b8; font-size: 12px; margin-top: 24px;">
        Anda menerima email ini karena terdaftar pada tiket dukungan teknis SaCMS.
      </p>
    </div>
  `

  const { client: resend, fromEmail } = await getResendClient()
  if (resend) {
    return resend.emails.send({
      from: fromEmail,
      to,
      subject: emailSubject,
      html,
    })
  }

  const t = await getTransporter()
  if (!t) {
    throw new Error("Layanan email belum dikonfigurasi di Super Admin Settings.")
  }
  const mailConfig = await getResolvedMailConfig()
  const info = await t.sendMail({
    from: mailConfig.smtpFrom || fromEmail || '"SaCMS Support" <support@sacms.local>',
    to,
    subject: emailSubject,
    html,
  })

  return info
}

/** Billing notices (service expiry reminders) to one recipient. */
export async function sendBillingNoticeEmail(to: string, subject: string, html: string) {
  return dispatch(subject, html, to)
}
