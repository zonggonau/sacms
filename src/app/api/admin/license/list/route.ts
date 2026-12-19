/**
 * GET /api/admin/license/list — paginated enterprise licenses with clamped limits & global KPI summary.
 */
import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth } from "@/lib/api/route-helpers"
import { readContract } from "@/lib/license-contract"

const EXPIRING_SOON_DAYS = 30

export const GET = withAdminAuth(
  async (request) => {
    const { searchParams } = new URL(request.url)
    const status = searchParams.get("status") // all | active | expiring_soon | expired | revoked
    const search = (searchParams.get("search") || "").trim()
    const rawPage = Number.parseInt(searchParams.get("page") || "1", 10)
    const rawLimit = Number.parseInt(searchParams.get("limit") || "20", 10)
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : 20

    const now = new Date()
    const soonThreshold = new Date(now.getTime() + EXPIRING_SOON_DAYS * 86_400_000)

    const and: any[] = []
    if (status === "active") {
      and.push({ status: "active" }, { expiresAt: { gte: now } })
    } else if (status === "expiring_soon") {
      and.push({ status: "active" }, { expiresAt: { gte: now, lte: soonThreshold } })
    } else if (status === "expired") {
      and.push({ status: { not: "revoked" } }, { expiresAt: { lt: now } })
    } else if (status === "revoked") {
      and.push({ status: "revoked" })
    } else if (status === "inactive") {
      and.push({ OR: [{ status: "revoked" }, { expiresAt: { lt: now } }] })
    }
    if (search) {
      and.push({
        OR: [
          { customerName: { contains: search, mode: "insensitive" } },
          { customerEmail: { contains: search, mode: "insensitive" } },
          { organization: { contains: search, mode: "insensitive" } },
        ],
      })
    }
    const where: any = and.length > 0 ? { AND: and } : {}
    const skip = (page - 1) * limit

    const [
      licenses,
      total,
      activeCount,
      expiringSoonCount,
      revokedCount,
      expiredCount,
      activeContractAgg,
    ] = await Promise.all([
      db.enterpriseLicense.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: { _count: { select: { activations: true } } },
      }),
      db.enterpriseLicense.count({ where }),
      db.enterpriseLicense.count({ where: { status: "active", expiresAt: { gte: now } } }),
      db.enterpriseLicense.count({ where: { status: "active", expiresAt: { gte: now, lte: soonThreshold } } }),
      db.enterpriseLicense.count({ where: { status: "revoked" } }),
      db.enterpriseLicense.count({ where: { status: { not: "revoked" }, expiresAt: { lt: now } } }),
      db.enterpriseLicense
        .aggregate({
          where: { status: "active", expiresAt: { gte: now } },
          _sum: { priceIdr: true },
        })
        .catch(() => ({ _sum: { priceIdr: 0 } })),
    ])

    const enriched = licenses.map((l) => ({
      id: l.id,
      // Every key starts the same way, so only the end tells them apart.
      displayKey: `...${l.licenseKey.slice(-6)}`,
      customerName: l.customerName,
      customerEmail: l.customerEmail,
      organization: l.organization,
      type: l.type,
      storageGb: l.storageGb,
      aiCredits: l.aiCredits,
      maxWorkspaces: l.maxWorkspaces,
      priceIdr: l.priceIdr,
      maxInstances: l.maxInstances,
      activationCount: l._count.activations,
      expiresAt: l.expiresAt,
      isExpired: l.expiresAt < now,
      daysRemaining: Math.max(0, Math.floor((l.expiresAt.getTime() - now.getTime()) / 86_400_000)),
      status: l.status,
      lastValidatedAt: l.lastValidatedAt,
      validatedCount: l.validatedCount,
      createdAt: l.createdAt,
      contractNumber: readContract(l.metadata).number,
    }))

    return NextResponse.json({
      licenses: enriched,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      summary: {
        activeCount,
        expiringSoonCount,
        revokedCount,
        expiredCount,
        activeContractValueIdr: activeContractAgg._sum.priceIdr ?? 0,
      },
    })
  },
)
