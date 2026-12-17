import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { rateLimit } from "@/lib/rate-limit"

function boundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number(raw ?? fallback)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

/** GET /api/tenant/[tenant]/audit-logs — workspace audit trail (admin/owner only). */
export const GET = withStaffAuth(
  async (request, _context, { access, session }) => {
    const rl = await rateLimit(`tenant-audit-logs:${access.tenantId}:${session.user.id}`, {
      limit: 60,
      windowSeconds: 60,
    })
    if (!rl.success) {
      return apiError("rate_limited", { message: "Terlalu banyak permintaan log audit. Coba lagi sebentar lagi." })
    }

    const { searchParams } = new URL(request.url)
    const page = boundedInt(searchParams.get("page"), 1, 1, 100_000)
    const limit = boundedInt(searchParams.get("limit"), 50, 1, 100)
    const action = searchParams.get("action")?.trim().slice(0, 100) || null
    const entity = searchParams.get("entity")?.trim().slice(0, 100) || null
    const userId = searchParams.get("userId")?.trim().slice(0, 100) || null
    const search = searchParams.get("search")?.trim().slice(0, 100) || null

    const where: Record<string, unknown> = { tenantId: access.tenantId }
    if (action) where.action = action
    if (entity) where.entity = entity
    if (userId) where.userId = userId

    if (search) {
      // Scope actor search strictly to members of this tenant (prevents global user-table scan).
      const matchingUsers = await db.user.findMany({
        where: {
          tenants: { some: { tenantId: access.tenantId } },
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
          ],
        },
        select: { id: true },
        take: 100,
      })
      where.OR = [
        { action: { contains: search, mode: "insensitive" } },
        { entity: { contains: search, mode: "insensitive" } },
        ...(matchingUsers.length > 0 ? [{ userId: { in: matchingUsers.map((u) => u.id) } }] : []),
      ]
    }

    const [total, logs] = await Promise.all([
      db.auditLog.count({ where }),
      db.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ])

    // AuditLog has no Prisma relation to User — hydrate manually.
    const userIds = Array.from(new Set(logs.map((log) => log.userId).filter(Boolean))) as string[]
    const users =
      userIds.length > 0
        ? await db.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, name: true, email: true, image: true },
          })
        : []
    const userMap = new Map(users.map((u) => [u.id, u]))
    const logsWithUser = logs.map((log) => ({
      ...log,
      user: log.userId ? userMap.get(log.userId) || null : null,
    }))

    return NextResponse.json(
      {
        logs: logsWithUser,
        meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)
