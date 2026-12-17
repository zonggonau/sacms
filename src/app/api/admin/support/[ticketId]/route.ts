import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { z } from "zod/v4"
import { sendSupportNotificationEmail } from "@/lib/mail"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { supportAttachmentsSchema } from "@/lib/support-attachments"
import { logAudit } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"

const sendMessageSchema = z.object({
  message: z.string().trim().min(1, "Pesan tidak boleh kosong").max(10000),
  attachments: supportAttachmentsSchema,
})

const updateTicketSchema = z.object({
  status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
})

/** GET — ticket detail + conversation thread + sender names. Marks customer messages read. */
export const GET = withAdminAuth(
  async (_request, context) => {
    const { ticketId } = await context.params
    const ticket = await db.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, role: true } },
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            plan: true,
            status: true,
            customDomain: true,
            databaseUrl: true,
          },
        },
        messages: { orderBy: { createdAt: "asc" } },
      },
    })
    if (!ticket) return apiError("not_found", { message: "Ticket not found" })

    // Resolve staff/user sender display names
    const senderIds = [...new Set(ticket.messages.map((m) => m.senderId).filter(Boolean))]
    const senders =
      senderIds.length > 0
        ? await db.user.findMany({
            where: { id: { in: senderIds } },
            select: { id: true, name: true, email: true, role: true },
          })
        : []
    const senderMap = new Map(senders.map((u) => [u.id, u.name || u.email || "Tim IT SaCMS"]))

    await db.supportMessage
      .updateMany({
        where: { ticketId: ticket.id, senderRole: { not: "admin" }, isRead: false },
        data: { isRead: true },
      })
      .catch(() => {})

    return NextResponse.json({
      ticket: {
        ...ticket,
        tenant: ticket.tenant
          ? {
              id: ticket.tenant.id,
              name: ticket.tenant.name,
              slug: ticket.tenant.slug,
              plan: ticket.tenant.plan,
              status: ticket.tenant.status,
              customDomain: ticket.tenant.customDomain,
              hasDedicatedDb: Boolean(ticket.tenant.databaseUrl),
            }
          : null,
        messages: ticket.messages.map((m) => ({
          ...m,
          senderName: senderMap.get(m.senderId) || null,
        })),
      },
    })
  },
  { allowRoles: ["employee"] },
)

/** POST — staff reply to a ticket. Auto-moves open -> in_progress & audits. */
export const POST = withAdminAuth(
  async (request, context, { session }) => {
    const { ticketId } = await context.params
    const ticket = await db.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        user: { select: { id: true, name: true, email: true } },
        tenant: { select: { slug: true, name: true } },
      },
    })
    if (!ticket) return apiError("not_found", { message: "Ticket not found" })

    if (ticket.status === "closed") {
      return apiError("validation", {
        message: "Tiket sudah ditutup. Buka kembali tiket terlebih dahulu sebelum membalas.",
      })
    }

    const parsed = await readJson(request, sendMessageSchema)
    if (!parsed.ok) return parsed.response

    const newMessage = await db.supportMessage.create({
      data: {
        ticketId: ticket.id,
        senderId: session.user.id,
        senderRole: "admin",
        message: parsed.data.message,
        attachments:
          parsed.data.attachments && parsed.data.attachments.length > 0
            ? (parsed.data.attachments as any)
            : undefined,
        isRead: false,
      },
    })

    const nextStatus = ticket.status === "open" ? "in_progress" : ticket.status
    await db.supportTicket.update({
      where: { id: ticket.id },
      data: { updatedAt: new Date(), status: nextStatus },
    })

    logAudit({
      userId: session.user.id,
      tenantId: ticket.tenantId ?? undefined,
      action: "support.reply_sent",
      entity: "SupportTicket",
      entityId: ticket.id,
      data: {
        senderRole: "admin",
        attachmentCount: parsed.data.attachments?.length ?? 0,
        statusTransition: ticket.status !== nextStatus ? `${ticket.status}->${nextStatus}` : undefined,
      },
    })

    if (ticket.user.email) {
      const mailRl = await rateLimit(`support:mail:user:${ticket.id}`, { limit: 1, windowSeconds: 60 })
      if (mailRl.success) {
        const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
        sendSupportNotificationEmail({
          to: ticket.user.email,
          recipientName: ticket.user.name || "Owner Workspace",
          ticketId: ticket.id,
          subject: ticket.subject,
          senderName: session.user.name || "Tim IT Support SaCMS",
          senderRole: "admin",
          messagePreview: parsed.data.message,
          viewUrl: ticket.tenant?.slug
            ? `${baseUrl}/dashboard/${ticket.tenant.slug}/support?ticketId=${ticket.id}`
            : `${baseUrl}/dashboard`,
        }).catch(() => {})
      }
    }

    return NextResponse.json({
      success: true,
      message: { ...newMessage, senderName: session.user.name || session.user.email || "Tim IT SaCMS" },
      ticketStatus: nextStatus,
    })
  },
  { allowRoles: ["employee"] },
)

/** PATCH — update ticket status/priority from the admin dashboard (with audit log). */
export const PATCH = withAdminAuth(
  async (request, context, { session }) => {
    const { ticketId } = await context.params
    const ticket = await db.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, tenantId: true, status: true, priority: true },
    })
    if (!ticket) return apiError("not_found", { message: "Ticket not found" })

    const parsed = await readJson(request, updateTicketSchema)
    if (!parsed.ok) return parsed.response

    const updateData: Record<string, unknown> = { updatedAt: new Date() }
    if (parsed.data.status) updateData.status = parsed.data.status
    if (parsed.data.priority) updateData.priority = parsed.data.priority

    const updated = await db.supportTicket.update({ where: { id: ticket.id }, data: updateData })

    logAudit({
      userId: session.user.id,
      tenantId: ticket.tenantId ?? undefined,
      action: "support.ticket_updated",
      entity: "SupportTicket",
      entityId: ticket.id,
      data: {
        previousStatus: ticket.status,
        nextStatus: updated.status,
        previousPriority: ticket.priority,
        nextPriority: updated.priority,
      },
    })

    return NextResponse.json({ success: true, ticket: updated })
  },
  { allowRoles: ["employee"] },
)
