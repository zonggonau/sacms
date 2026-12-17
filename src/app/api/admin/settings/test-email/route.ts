import { NextResponse } from "next/server"
import { z } from "zod"
import nodemailer from "nodemailer"
import { Resend } from "resend"
import { withAdminAuth, readJson } from "@/lib/api/route-helpers"
import { isUnchangedSecretValue } from "@/lib/settings-secrets"
import { getResolvedMailConfig } from "@/lib/settings"
import { assertPublicHost, SsrfError } from "@/lib/safe-url"

const testEmailSchema = z.object({
  targetEmail: z.string().trim().email("Format email tujuan tidak valid").optional().or(z.literal("")),
  resendApiKey: z.string().optional(),
  resendFrom: z.string().optional(),
  smtpHost: z.string().optional(),
  smtpPort: z.union([z.string(), z.number()]).optional(),
  smtpSecure: z.union([z.string(), z.boolean()]).optional(),
  smtpUser: z.string().optional(),
  smtpPass: z.string().optional(),
  smtpFrom: z.string().optional(),
})

export const POST = withAdminAuth(async (request, _context, { session }) => {
  const parsed = await readJson(request, testEmailSchema)
  if (!parsed.ok) return parsed.response

  try {
    let {
      targetEmail,
      resendApiKey,
      resendFrom,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      smtpFrom,
    } = parsed.data

    const usingStoredResend = typeof resendApiKey !== "string" || isUnchangedSecretValue(resendApiKey)
    const usingStoredSmtpPass = typeof smtpPass !== "string" || isUnchangedSecretValue(smtpPass)

    if (usingStoredResend || usingStoredSmtpPass) {
      const stored = await getResolvedMailConfig()
      if (usingStoredResend) {
        resendApiKey = stored.resendApiKey
      }
      if (usingStoredSmtpPass) {
        // Prevent SMTP credential exfiltration: never send the stored SMTP password
        // to a newly-supplied host/port/user that differs from the saved config.
        const reqHost = (smtpHost || "").trim()
        const reqPort = smtpPort !== undefined && String(smtpPort).trim() !== "" ? Number(smtpPort) : stored.smtpPort
        const reqUser = (smtpUser || "").trim()
        const hostChanged = Boolean(reqHost && stored.smtpHost && reqHost.toLowerCase() !== stored.smtpHost.toLowerCase())
        const portChanged = Boolean(Number.isFinite(reqPort) && stored.smtpPort && reqPort !== stored.smtpPort)
        const userChanged = Boolean(reqUser && stored.smtpUser && reqUser !== stored.smtpUser)

        if (stored.smtpPass && (hostChanged || portChanged || userChanged)) {
          return NextResponse.json(
            {
              success: false,
              message:
                "Untuk menguji SMTP Host/Port/User baru, masukkan SMTP Password secara eksplisit — password tersimpan tidak dapat dikirim ke server SMTP lain.",
            },
            { status: 400 }
          )
        }
        smtpPass = stored.smtpPass
      }
    }

    const recipient = (targetEmail || session.user.email || "").trim()
    if (!recipient) {
      return NextResponse.json({ success: false, message: "Email tujuan tidak boleh kosong." }, { status: 400 })
    }

    const subject = "🧪 Tes Pengiriman Email — SaCMS Platform"
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
        <div style="margin-bottom: 16px; border-bottom: 2px solid #f97316; padding-bottom: 10px;">
          <span style="font-size: 20px; font-weight: 900; color: #0f172a;">Sa<span style="color: #f97316;">CMS</span> Platform</span>
        </div>
        <h3 style="color: #0f172a; margin-top: 0;">Uji Coba Pengiriman Email Berhasil! 🎉</h3>
        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          Konfigurasi pengiriman email di dashboard Super Admin SaCMS telah terhubung dan berfungsi dengan baik.
        </p>
        <div style="background: #f8fafc; padding: 12px 16px; border-radius: 8px; font-size: 12px; color: #64748b; margin-top: 16px;">
          Waktu pengujian: <strong>${new Date().toLocaleString("id-ID")}</strong>
        </div>
      </div>
    `

    // Test Resend first if key is provided
    if (resendApiKey) {
      try {
        const from = resendFrom || "SaCMS <noreply@mail.sacms.cloud>"
        const resend = new Resend(resendApiKey)
        const result = await resend.emails.send({
          from,
          to: recipient,
          subject,
          html,
        })
        if (result.error) {
          return NextResponse.json({ success: false, message: `Resend error: ${result.error.message}` }, { status: 400 })
        }
        return NextResponse.json({ success: true, message: `Email tes berhasil dikirim ke ${recipient} via Resend!` })
      } catch (err: unknown) {
        return NextResponse.json(
          { success: false, message: `Resend exception: ${err instanceof Error ? err.message : "Unknown error"}` },
          { status: 400 }
        )
      }
    }

    // Test SMTP
    if (smtpHost && smtpPort !== undefined && String(smtpPort).trim() !== "") {
      const portNum = Number.parseInt(String(smtpPort), 10)
      if (!Number.isSafeInteger(portNum) || portNum < 1 || portNum > 65535) {
        return NextResponse.json({ success: false, message: "SMTP Port harus antara 1 sampai 65535." }, { status: 400 })
      }

      try {
        await assertPublicHost(smtpHost)
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: portNum,
          secure: smtpSecure === "true" || smtpSecure === true || portNum === 465,
          auth: smtpUser
            ? {
                user: smtpUser,
                pass: smtpPass,
              }
            : undefined,
        })

        await transporter.verify()
        await transporter.sendMail({
          from: smtpFrom || resendFrom || '"SaCMS" <noreply@mail.sacms.cloud>',
          to: recipient,
          subject,
          html,
        })

        return NextResponse.json({
          success: true,
          message: `Email tes berhasil dikirim ke ${recipient} via SMTP (${smtpHost}:${portNum})!`,
        })
      } catch (err: unknown) {
        if (err instanceof SsrfError) {
          return NextResponse.json(
            {
              success: false,
              message: "SMTP Host tidak valid: harus mengarah ke alamat publik, bukan alamat internal/privat.",
            },
            { status: 400 }
          )
        }
        return NextResponse.json(
          { success: false, message: `SMTP error: ${err instanceof Error ? err.message : "Unknown error"}` },
          { status: 400 }
        )
      }
    }

    return NextResponse.json(
      { success: false, message: "Harap masukkan Resend API Key atau konfigurasi SMTP Host & Port." },
      { status: 400 }
    )
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Gagal menguji pengiriman email." },
      { status: 500 }
    )
  }
})
