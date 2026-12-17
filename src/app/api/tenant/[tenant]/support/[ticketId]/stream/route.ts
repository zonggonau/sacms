import { db } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const MAX_CONCURRENT_STREAMS_PER_USER = 5
const activeStreamsByUser = new Map<string, number>()

export const GET = withStaffAuth(
  async (request, context, { access, session }) => {
    const userId = session.user.id
    const currentStreams = activeStreamsByUser.get(userId) ?? 0
    if (currentStreams >= MAX_CONCURRENT_STREAMS_PER_USER) {
      return apiError("rate_limited", { message: "Terlalu banyak koneksi live chat aktif." })
    }

    const { ticketId } = await context.params
    const ticket = await db.supportTicket.findFirst({
      where: { id: ticketId, tenantId: access.tenantId },
      select: { id: true },
    })
    if (!ticket) return apiError("not_found", { message: "Ticket not found" })

    const encoder = new TextEncoder()
    let lastCheckedTime = new Date(Date.now() - 5000)
    const seenIds = new Set<string>()

    const MAX_LIFETIME_MS = 15 * 60 * 1000
    const POLL_MS = 3000
    const startedAt = Date.now()

    activeStreamsByUser.set(userId, currentStreams + 1)
    let released = false
    const releaseSlot = () => {
      if (released) return
      released = true
      const next = (activeStreamsByUser.get(userId) ?? 1) - 1
      if (next <= 0) activeStreamsByUser.delete(userId)
      else activeStreamsByUser.set(userId, next)
    }

    let isClosed = false
    let timerId: ReturnType<typeof setTimeout> | null = null

    const stream = new ReadableStream({
      start(controller) {
        const stop = () => {
          if (isClosed) return
          isClosed = true
          if (timerId) {
            clearTimeout(timerId)
            timerId = null
          }
          releaseSlot()
          try {
            controller.close()
          } catch {}
        }

        request.signal.addEventListener("abort", stop)
        controller.enqueue(
          encoder.encode(`event: connected\ndata: ${JSON.stringify({ status: "connected", ticketId })}\n\n`),
        )

        const poll = async () => {
          if (isClosed || request.signal.aborted || Date.now() - startedAt > MAX_LIFETIME_MS) {
            stop()
            return
          }

          try {
            const newMessages = await db.supportMessage.findMany({
              where: {
                ticketId,
                createdAt: { gte: lastCheckedTime },
              },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              take: 50,
            })

            const unseen = newMessages.filter((m) => !seenIds.has(m.id))
            if (unseen.length > 0) {
              lastCheckedTime = unseen[unseen.length - 1].createdAt
              const unreadAdminIds: string[] = []
              for (const msg of unseen) {
                seenIds.add(msg.id)
                if (msg.senderRole === "admin" && !msg.isRead) unreadAdminIds.push(msg.id)
                controller.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify(msg)}\n\n`))
              }
              if (seenIds.size > 500) {
                const trim = [...seenIds].slice(-200)
                seenIds.clear()
                trim.forEach((id) => seenIds.add(id))
              }
              if (unreadAdminIds.length > 0) {
                await db.supportMessage
                  .updateMany({ where: { id: { in: unreadAdminIds } }, data: { isRead: true } })
                  .catch(() => {})
              }
            } else {
              controller.enqueue(encoder.encode(`: ping\n\n`))
            }
          } catch {
            if (isClosed || request.signal.aborted) {
              stop()
              return
            }
          }

          if (!isClosed && !request.signal.aborted) {
            timerId = setTimeout(poll, POLL_MS)
          }
        }

        timerId = setTimeout(poll, POLL_MS)
      },
      cancel() {
        isClosed = true
        if (timerId) {
          clearTimeout(timerId)
          timerId = null
        }
        releaseSlot()
      },
    })

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
      },
    })
  },
  { minRole: "admin" },
)
