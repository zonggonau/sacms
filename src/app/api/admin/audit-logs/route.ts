import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth } from "@/lib/api/route-helpers"

function parsePositiveInt(raw: string | null, fallback: number, max?: number): number {
  const parsed = Number.parseInt(raw || "", 10)
  if (!Number.isFinite(parsed) || parsed < 1) return fallback
  return max ? Math.min(parsed, max) : parsed
}

function parseDateParam(raw: string | null, endOfDay = false): Date | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
  const parsed = new Date(isDateOnly ? `${trimmed}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z` : trimmed)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export const GET = withAdminAuth(async (request) => {
  const { searchParams } = new URL(request.url)
  const page = parsePositiveInt(searchParams.get("page"), 1)
  const limit = parsePositiveInt(searchParams.get("limit"), 50, 100)
  const tenantId = (searchParams.get("tenantId") || "").trim()
  const userId = (searchParams.get("userId") || "").trim()
  const action = (searchParams.get("action") || "").trim()
  const entity = (searchParams.get("entity") || "").trim()
  const search = (searchParams.get("search") || "").trim()
  const fromDate = parseDateParam(searchParams.get("from"), false)
  const toDate = parseDateParam(searchParams.get("to"), true)

  const where: Record<string, unknown> = {}
  if (tenantId) where.tenantId = tenantId
  if (userId) where.userId = userId
  if (action && action !== "all") where.action = action
  if (entity && entity !== "all") where.entity = entity

  if (fromDate || toDate) {
    const createdAt: Record<string, Date> = {}
    if (fromDate) createdAt.gte = fromDate
    if (toDate) createdAt.lte = toDate
    where.createdAt = createdAt
  }

  if (search) {
    const [matchedUsers, matchedTenants] = await Promise.all([
      db.user.findMany({
        where: {
          OR: [
            { email: { contains: search, mode: "insensitive" } },
            { name: { contains: search, mode: "insensitive" } },
          ],
        },
        select: { id: true },
        take: 50,
      }),
      db.tenant.findMany({
        where: {
          OR: [
            { slug: { contains: search, mode: "insensitive" } },
            { name: { contains: search, mode: "insensitive" } },
          ],
        },
        select: { id: true },
        take: 50,
      }),
    ])
    const matchedUserIds = matchedUsers.map((u) => u.id)
    const matchedTenantIds = matchedTenants.map((t) => t.id)

    where.OR = [
      { userId: { contains: search, mode: "insensitive" } },
      { entityId: { contains: search, mode: "insensitive" } },
      { action: { contains: search, mode: "insensitive" } },
      { entity: { contains: search, mode: "insensitive" } },
      { ipAddress: { contains: search, mode: "insensitive" } },
      ...(matchedUserIds.length > 0 ? [{ userId: { in: matchedUserIds } }] : []),
      ...(matchedTenantIds.length > 0 ? [{ tenantId: { in: matchedTenantIds } }] : []),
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

  const uniqueUserIds = Array.from(
    new Set(logs.map((l) => l.userId).filter((id): id is string => Boolean(id)))
  )
  const uniqueTenantIds = Array.from(
    new Set(logs.map((l) => l.tenantId).filter((id): id is string => Boolean(id)))
  )

  const [users, tenants] = await Promise.all([
    uniqueUserIds.length > 0
      ? db.user.findMany({
          where: { id: { in: uniqueUserIds } },
          select: { id: true, name: true, email: true, role: true },
        })
      : Promise.resolve([] as Array<{ id: string; name: string | null; email: string; role: string }>),
    uniqueTenantIds.length > 0
      ? db.tenant.findMany({
          where: { id: { in: uniqueTenantIds } },
          select: { id: true, name: true, slug: true },
        })
      : Promise.resolve([] as Array<{ id: string; name: string; slug: string }>),
  ])

  const userMap = new Map(users.map((u) => [u.id, u] as const))
  const tenantMap = new Map(tenants.map((t) => [t.id, t] as const))

  const enrichedLogs = logs.map((log) => ({
    ...log,
    actor: log.userId ? userMap.get(log.userId) || null : null,
    tenant: log.tenantId ? tenantMap.get(log.tenantId) || null : null,
  }))

  return NextResponse.json({
    logs: enrichedLogs,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  })
})
