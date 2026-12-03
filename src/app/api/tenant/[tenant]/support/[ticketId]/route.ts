import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { z } from "zod/v4"
import { sendSupportNotificationEmail } from "@/lib/mail"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { supportAttachmentsSchema } from "@/lib/support-attachments"
import { isPlatformStaff } from "@/lib/platform-roles"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit } from "@/lib/audit-log"

const sendMessageSchema = z.object({
  message: z.string().trim().min(1, "Pesan tidak boleh kosong").max(10000),
  attachments: supportAttachmentsSchema,
})

const tenantUpdateTicketSchema = z.object({
  status: z.enum(["open", "closed"]),
})

/** GET — ticket detail + conversation thread (admin/owner+). Marks ONLY admin replies as read. */
export const GET = withStaffAuth(
  async (_request, context, { access }) => {
    const { ticketId } = await context.params
    const ticket = await db.supportTicket.findFirst({
      where: { id: ticketId, tenantId: access.tenantId },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, role: true } },
        tenant: { select: { id: true, name: true, slug: true, plan: true } },
        messages: { orderBy: { createdAt: "asc" } },
      },
    })
    if (!ticket) return apiError("not_found", { message: "Ticket not found" })

    // Only mark CS/admin replies read — never clear customer messages before support staff see them
    await db.supportMessage
      .updateMany({
        where: { ticketId: ticket.id, senderRole: "admin", isRead: false },
        data: { isRead: true },
      })
      .catch(() => {})

    return NextResponse.json({ ticket })
  },
  { minRole: "admin" },
)

/** POST — reply to a ticket (admin/owner+). */
export const POST = withStaffAuth(
  async (request, context, { access, session }) => {
    const rl = await rateLimit(`support:reply:${session.user.id}`, { limit: 30, windowSeconds: 60 })
    if (!rl.success) {
      return apiError("rate_limited", { message: "Terlalu banyak pesan dikirim. Tunggu sebentar." })
    }

    const { ticketId } = await context.params
    const ticket = await db.supportTicket.findFirst({
      where: { id: ticketId, tenantId: access.tenantId },
      include: {
        user: { select: { id: true, name: true, email: true } },
        tenant: { select: { slug: true, name: true } },
      },
    })
    if (!ticket) return apiError("not_found", { message: "Ticket not found" })

    const parsed = await readJson(request, sendMessageSchema)
    if (!parsed.ok) return parsed.response

    const isSupportStaff = isPlatformStaff(session.user.role) || session.user.role === "employee"
    const senderRole = isSupportStaff ? "admin" : "user"

    if (ticket.status === "closed" && isSupportStaff) {
      return apiError("validation", { message: "Tiket sudah ditutup. Buka kembali tiket terlebih dahulu." })
    }

    const newMessage = await db.supportMessage.create({
      data: {
        ticketId: ticket.id,
        senderId: session.user.id,
        senderRole,
        message: parsed.data.message,
        attachments:
          parsed.data.attachments && parsed.data.attachments.length > 0
            ? (parsed.data.attachments as any)
            : undefined,
        isRead: false,
      },
    })

    const newStatus =
      !isSupportStaff && (ticket.status === "resolved" || ticket.status === "closed")
        ? "open"
        : ticket.status
    await db.supportTicket.update({ where: { id: ticket.id }, data: { updatedAt: new Date(), status: newStatus } })

    logAudit({
      userId: session.user.id,
      tenantId: access.tenantId,
      action: "support.reply_sent",
      entity: "SupportTicket",
      entityId: ticket.id,
      data: { senderRole, attachmentCount: parsed.data.attachments?.length ?? 0 },
    })

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
    if (isSupportStaff && ticket.user.email) {
      const mailRl = await rateLimit(`support:mail:user:${ticket.id}`, { limit: 1, windowSeconds: 60 })
      if (mailRl.success) {
        sendSupportNotificationEmail({
          to: ticket.user.email,
          recipientName: ticket.user.name || "Owner Workspace",
          ticketId: ticket.id,
          subject: ticket.subject,
          senderName: session.user.name || "Tim IT Support SaCMS",
          senderRole: "admin",
          messagePreview: parsed.data.message,
          viewUrl: `${baseUrl}/dashboard/${ticket.tenant?.slug}/support?ticketId=${ticket.id}`,
        }).catch(() => {})
      }
    } else if (!isSupportStaff) {
      try {
        const mailRl = await rateLimit(`support:mail:staff:${ticket.id}`, { limit: 1, windowSeconds: 90 })
        if (mailRl.success) {
          const staffRecipients = await db.user.findMany({
            where: { role: { in: ["super_admin", "employee"] } },
            select: { email: true },
          })
          for (const email of [...new Set(staffRecipients.map((a) => a.email).filter(Boolean))]) {
            sendSupportNotificationEmail({
              to: email,
              recipientName: "Tim IT Support SaCMS",
              ticketId: ticket.id,
              subject: ticket.subject,
              senderName: `${session.user.name || session.user.email} (${ticket.tenant?.name ?? ""})`,
              senderRole: "user",
              messagePreview: parsed.data.message,
              viewUrl: `${baseUrl}/admin/support?ticketId=${ticket.id}`,
            }).catch(() => {})
          }
        }
      } catch {
        /* non-fatal */
      }
    }

    return NextResponse.json({ success: true, message: newMessage, ticketStatus: newStatus })
  },
  { minRole: "admin" },
)

/** PATCH — close or reopen ticket (admin/owner+, Zod validated). */
export const PATCH = withStaffAuth(
  async (request, context, { access, session }) => {
    const { ticketId } = await context.params
    const ticket = await db.supportTicket.findFirst({
      where: { id: ticketId, tenantId: access.tenantId },
      select: { id: true, status: true },
    })
    if (!ticket) return apiError("not_found", { message: "Ticket not found" })

    const parsed = await readJson(request, tenantUpdateTicketSchema)
    if (!parsed.ok) return parsed.response

    const updated = await db.supportTicket.update({
      where: { id: ticket.id },
      data: { status: parsed.data.status, updatedAt: new Date() },
    })

    logAudit({
      userId: session.user.id,
      tenantId: access.tenantId,
      action: "support.ticket_updated",
      entity: "SupportTicket",
      entityId: ticket.id,
      data: { previousStatus: ticket.status, nextStatus: updated.status },
    })

    return NextResponse.json({ success: true, ticket: updated })
  },
  { minRole: "admin" },
)
