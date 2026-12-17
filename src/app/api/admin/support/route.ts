import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth } from "@/lib/api/route-helpers"

// GET /api/admin/support - paginated tickets across all tenants with global KPI summary & per-ticket unread counts
export const GET = withAdminAuth(
  async (request) => {
    const { searchParams } = new URL(request.url)
    const status = searchParams.get("status")
    const category = searchParams.get("category")
    const priority = searchParams.get("priority")
    const search = (searchParams.get("search") || "").trim()
    const rawPage = Number.parseInt(searchParams.get("page") || "1", 10)
    const rawLimit = Number.parseInt(searchParams.get("limit") || "50", 10)
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : 50

    const where: any = {}
    if (status && status !== "all") where.status = status
    if (category && category !== "all") where.category = category
    if (priority && priority !== "all") where.priority = priority
    if (search) {
      where.OR = [
        { subject: { contains: search, mode: "insensitive" } },
        { user: { name: { contains: search, mode: "insensitive" } } },
        { user: { email: { contains: search, mode: "insensitive" } } },
        { tenant: { name: { contains: search, mode: "insensitive" } } },
        { tenant: { slug: { contains: search, mode: "insensitive" } } },
      ]
    }

    const skip = (page - 1) * limit

    const [tickets, filteredTotal, statusGroups, urgentActiveCount] = await Promise.all([
      db.supportTicket.findMany({
        where,
        skip,
        take: limit,
        include: {
          user: { select: { id: true, name: true, email: true, image: true, role: true } },
          tenant: { select: { id: true, name: true, slug: true, plan: true, status: true, logo: true } },
          messages: {
            orderBy: { createdAt: "desc" },
            take: 1,
          },
          _count: {
            select: { messages: true },
          },
        },
        orderBy: { updatedAt: "desc" },
      }),
      db.supportTicket.count({ where }),
      db.supportTicket.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      db.supportTicket.count({
        where: {
          status: { in: ["open", "in_progress"] },
          priority: { in: ["urgent", "high"] },
        },
      }),
    ])

    // Fetch unread customer message counts for the returned page of tickets
    const ticketIds = tickets.map((t) => t.id)
    const unreadGroups =
      ticketIds.length > 0
        ? await db.supportMessage.groupBy({
            by: ["ticketId"],
            where: {
              ticketId: { in: ticketIds },
              senderRole: "user",
              isRead: false,
            },
            _count: { _all: true },
          })
        : []
    const unreadMap = new Map(unreadGroups.map((g) => [g.ticketId, g._count._all]))

    const countByStatus = new Map(statusGroups.map((g) => [g.status, g._count._all]))
    const open = countByStatus.get("open") ?? 0
    const inProgress = countByStatus.get("in_progress") ?? 0
    const resolved = (countByStatus.get("resolved") ?? 0) + (countByStatus.get("closed") ?? 0)
    const total = statusGroups.reduce((sum, g) => sum + g._count._all, 0)

    const enrichedTickets = tickets.map((t) => ({
      ...t,
      unreadCount: unreadMap.get(t.id) ?? 0,
    }))

    return NextResponse.json({
      tickets: enrichedTickets,
      summary: {
        total,
        open,
        inProgress,
        resolved,
        urgent: urgentActiveCount,
      },
      pagination: {
        page,
        limit,
        total: filteredTotal,
        totalPages: Math.max(1, Math.ceil(filteredTotal / limit)),
      },
    })
  },
  { allowRoles: ["employee"] },
)
