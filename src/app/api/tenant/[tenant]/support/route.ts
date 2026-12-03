import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { z } from "zod/v4"
import { sendSupportNotificationEmail } from "@/lib/mail"
import { withStaffAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { supportAttachmentsSchema } from "@/lib/support-attachments"
import { isPlatformStaff } from "@/lib/platform-roles"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit } from "@/lib/audit-log"

const createTicketSchema = z.object({
  subject: z.string().trim().min(3, "Subjek minimal 3 karakter").max(200),
  category: z.enum(["general", "billing", "technical", "infrastructure", "domain"]).default("general"),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  initialMessage: z.string().trim().min(3, "Pesan tidak boleh kosong").max(10000),
  attachments: supportAttachmentsSchema,
})

/** GET /api/tenant/[tenant]/support — support tickets for this workspace (admin/owner+). */
export const GET = withStaffAuth(
  async (_request, _context, { access }) => {
    const tickets = await db.supportTicket.findMany({
      where: { tenantId: access.tenantId },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, role: true } },
        messages: { orderBy: { createdAt: "desc" }, take: 1 },
        _count: { select: { messages: true } },
      },
      orderBy: { updatedAt: "desc" },
    })
    return NextResponse.json({ tickets })
  },
  { minRole: "admin" },
)

/** POST /api/tenant/[tenant]/support — open a support ticket (admin/owner+). */
export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const rl = await rateLimit(`support:create:${session.user.id}`, { limit: 10, windowSeconds: 300 })
    if (!rl.success) {
      return apiError("rate_limited", { message: "Terlalu banyak tiket dibuat dalam waktu singkat. Tunggu beberapa menit." })
    }

    const parsed = await readJson(request, createTicketSchema)
    if (!parsed.ok) return parsed.response
    const { subject, category, priority, initialMessage, attachments } = parsed.data

    const tenant = await db.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true } })
    const isStaffSender = isPlatformStaff(session.user.role) || session.user.role === "employee"

    const ticket = await db.supportTicket.create({
      data: {
        tenantId: access.tenantId,
        userId: session.user.id,
        subject,
        category,
        priority,
        status: "open",
        messages: {
          create: {
            senderId: session.user.id,
            senderRole: isStaffSender ? "admin" : "user",
            message: initialMessage,
            attachments: attachments && attachments.length > 0 ? (attachments as any) : undefined,
            isRead: false,
          },
        },
      },
      include: { messages: true, user: { select: { id: true, name: true, email: true } } },
    })

    logAudit({
      userId: session.user.id,
      tenantId: access.tenantId,
      action: "support.ticket_created",
      entity: "SupportTicket",
      entityId: ticket.id,
      data: { category, priority, attachmentCount: attachments?.length ?? 0 },
    })

    // Notify platform super-admins AND CS staff (employee), throttled per workspace.
    try {
      const mailRl = await rateLimit(`support:mail:new:${access.tenantId}`, { limit: 3, windowSeconds: 120 })
      if (mailRl.success) {
        const recipients = await db.user.findMany({
          where: { role: { in: ["super_admin", "employee"] } },
          select: { email: true },
        })
        const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
        for (const email of [...new Set(recipients.map((a) => a.email).filter(Boolean))]) {
          sendSupportNotificationEmail({
            to: email,
            recipientName: "Tim IT / CS SaCMS",
            ticketId: ticket.id,
            subject: ticket.subject,
            senderName: `${session.user.name || session.user.email} (${tenant?.name ?? ""})`,
            senderRole: "user",
            messagePreview: initialMessage,
            viewUrl: `${baseUrl}/admin/support?ticketId=${ticket.id}`,
          }).catch(() => {})
        }
      }
    } catch {
      /* non-fatal */
    }

    return NextResponse.json({ success: true, ticket })
  },
  { minRole: "admin" },
)
