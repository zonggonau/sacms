import { NextResponse } from "next/server"
import { validateBody } from "@/lib/validate"
import { z } from "zod/v4"
import nodemailer from "nodemailer"
import { db } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { assertPublicHost, SsrfError } from "@/lib/safe-url"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit } from "@/lib/audit-log"

const SECRET_MASK = "••••••••"

const testEmailSchema = z.object({
  toEmail: z.string().email("Alamat email penerima tidak valid"),
  smtpHost: z.string().trim().min(1, "SMTP Host wajib diisi").max(255),
  smtpPort: z.union([z.string(), z.number()]),
  smtpUser: z.string().trim().min(1, "SMTP Username wajib diisi").max(255),
  smtpPassword: z.string().min(1, "SMTP Password wajib diisi").max(512),
  fromEmail: z.string().trim().email("Alamat email pengirim tidak valid").optional().or(z.literal("")),
  fromName: z.string().trim().max(120).optional(),
})

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function sanitizeHeaderDisplay(value: string): string {
  return value.replace(/[\r\n"<>]/g, "").trim()
}

export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const rl = await rateLimit(`tenant-email-test:${access.tenantId}:${session.user.id}`, {
      limit: 5,
      windowSeconds: 60,
    })
    if (!rl.success) {
      return apiError("rate_limited", { message: "Terlalu banyak pengujian email. Coba lagi dalam 1 menit." })
    }

    const result = await validateBody(request, testEmailSchema)
    if ("error" in result) return result.error

    const {
      toEmail,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPassword,
      fromEmail,
      fromName,
    } = result.data

    const portNum = typeof smtpPort === "string" ? parseInt(smtpPort, 10) : smtpPort
    if (isNaN(portNum) || portNum <= 0 || portNum > 65535) {
      return apiError("validation", { message: "Port SMTP harus berupa angka yang valid (misal: 587 atau 465)" })
    }

    // SSRF guard: don't let an admin point the test at an internal host.
    try {
      await assertPublicHost(smtpHost)
    } catch (e) {
      return apiError("validation", {
        message: e instanceof SsrfError ? `SMTP host tidak diizinkan: ${e.message}` : "SMTP host tidak valid",
      })
    }

    // Resolve masked password ONLY when smtpHost matches the workspace's stored host
    // so a malicious admin cannot exfiltrate the stored password to an attacker-controlled host.
    let resolvedPassword = smtpPassword
    if (smtpPassword === SECRET_MASK) {
      const storedRows = await db.setting.findMany({
        where: {
          tenantId: access.tenantId,
          key: { in: [`${access.tenantId}_smtpHost`, `${access.tenantId}_smtpPassword`] },
        },
        select: { key: true, value: true },
      })
      const storedHost = storedRows.find((r) => r.key === `${access.tenantId}_smtpHost`)?.value?.trim()
      const storedPass = storedRows.find((r) => r.key === `${access.tenantId}_smtpPassword`)?.value
      if (!storedPass || !storedHost || storedHost.toLowerCase() !== smtpHost.toLowerCase()) {
        return apiError("validation", {
          message: "Masukkan ulang SMTP Password saat mengubah SMTP Host.",
        })
      }
      resolvedPassword = storedPass
    }

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: portNum,
        secure: portNum === 465,
        auth: {
          user: smtpUser,
          pass: resolvedPassword,
        },
        tls: {
          rejectUnauthorized: process.env.NODE_ENV === "production",
        },
      })

      await transporter.verify()

      const safeFromName = sanitizeHeaderDisplay(fromName || "SaCMS Workspace") || "SaCMS Workspace"
      const senderAddress = fromEmail || smtpUser
      const sender = `"${safeFromName}" <${senderAddress}>`

      const info = await transporter.sendMail({
        from: sender,
        to: toEmail,
        subject: "Uji Coba Konfigurasi Email SMTP - SaCMS",
        html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <h2 style="color: #0f172a; margin-top: 0;">Koneksi SMTP Berhasil!</h2>
          <p style="color: #334155; font-size: 14px; line-height: 1.6;">
            Email ini merupakan pesan uji coba untuk memvalidasi bahwa server SMTP khusus Anda telah terkonfigurasi dengan benar di SaCMS.
          </p>
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; padding: 16px; border-radius: 8px; margin: 20px 0; font-size: 13px;">
            <p style="margin: 0 0 8px 0;"><strong>Host:</strong> ${escapeHtml(smtpHost)}:${portNum}</p>
            <p style="margin: 0 0 8px 0;"><strong>Username:</strong> ${escapeHtml(smtpUser)}</p>
            <p style="margin: 0;"><strong>Pengirim:</strong> ${escapeHtml(sender)}</p>
          </div>
          <p style="color: #64748b; font-size: 12px; margin-bottom: 0;">
            Waktu pengujian: ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB
          </p>
        </div>
      `,
      })

      logAudit({
        tenantId: access.tenantId,
        userId: session.user.id,
        action: "settings.smtp_tested",
        entity: "TenantSettings",
        entityId: access.tenantId,
        data: { smtpHost, port: portNum, toEmail },
      })

      return NextResponse.json(
        {
          success: true,
          messageId: info.messageId,
          message: `Email uji coba berhasil dikirim ke ${toEmail}`,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      )
    } catch (error: unknown) {
      console.error("Error sending test email:", error)
      return apiError("validation", {
        message: error instanceof Error ? error.message : "Gagal menghubungi server SMTP. Periksa kembali host, port, dan kredensial Anda.",
      })
    }
  },
  { minRole: "admin" },
)
