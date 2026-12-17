import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth } from "@/lib/api/route-helpers"

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"])

function parsePositiveInt(raw: string | null, fallback: number, max?: number): number {
  const parsed = Number.parseInt(raw || "", 10)
  if (!Number.isFinite(parsed) || parsed < 1) return fallback
  return max ? Math.min(parsed, max) : parsed
}

// GET /api/admin/monitoring/requests - Get recent API request logs
export const GET = withAdminAuth(async (request) => {
  const { searchParams } = request.nextUrl
  const page = parsePositiveInt(searchParams.get("page"), 1)
  const limit = parsePositiveInt(searchParams.get("limit"), 10, 100)
  const search = (searchParams.get("search") || "").trim()
  const statusFilter = (searchParams.get("status") || "all").trim().toLowerCase()
  const methodFilter = (searchParams.get("method") || "all").trim().toUpperCase()

  const where: Record<string, unknown> = {}

  if (search) {
    const matchingTenants = await db.tenant.findMany({
      where: {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { slug: { contains: search, mode: "insensitive" } },
        ],
      },
      select: { id: true },
      take: 50,
    })
    const matchingTenantIds = matchingTenants.map((t) => t.id)
    where.OR = [
      { endpoint: { contains: search, mode: "insensitive" } },
      { tenantId: { contains: search, mode: "insensitive" } },
      ...(matchingTenantIds.length > 0 ? [{ tenantId: { in: matchingTenantIds } }] : []),
    ]
  }

  if (ALLOWED_METHODS.has(methodFilter)) {
    where.method = methodFilter
  }

  if (statusFilter === "success") {
    where.statusCode = { lt: 400 }
  } else if (statusFilter === "client_error") {
    where.statusCode = { gte: 400, lt: 500 }
  } else if (statusFilter === "server_error") {
    where.statusCode = { gte: 500 }
  }

  const skip = (page - 1) * limit

  const [requests, total] = await Promise.all([
    db.apiRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    db.apiRequest.count({ where }),
  ])

  const tenantIds = Array.from(
    new Set(requests.map((r) => r.tenantId).filter((id): id is string => Boolean(id)))
  )
  const tenants = tenantIds.length
    ? await db.tenant.findMany({
        where: { id: { in: tenantIds } },
        select: { id: true, name: true, slug: true },
      })
    : []
  const tenantMap = new Map(tenants.map((t) => [t.id, t]))

  const enriched = requests.map((r) => ({
    ...r,
    tenant: r.tenantId ? tenantMap.get(r.tenantId) || null : null,
  }))

  return NextResponse.json({
    requests: enriched,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  })
})
