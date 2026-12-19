import { NextResponse } from "next/server"
import { z } from "zod/v4"
import {
  db,
  clearTenantDatabaseCooldown,
  evictOwnerMasterInfraCache,
  getTenantDatabaseUrl,
  getTenantDbById,
  getTenantPoolDiagnostics,
} from "@/lib/database"
import { getRedis } from "@/lib/redis"
import { RATE_LIMITS, getPublicApiRateLimit } from "@/lib/rate-limit"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { validateBody } from "@/lib/validate"

const adminDatabaseActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test_tenant_db"),
    tenantId: z.string().trim().min(1, "Tenant ID is required"),
  }),
  z.object({
    action: z.literal("clear_cooldown"),
    tenantId: z.string().trim().min(1).optional(),
  }),
])

const VALID_MODES = new Set(["all", "dedicated", "workspace_dedicated", "owner_dedicated", "shared"])

function parsePositiveInt(val: string | null, fallback = 1, max?: number): number {
  const n = Number.parseInt(val || "", 10)
  if (!Number.isFinite(n) || n < 1) return fallback
  return max ? Math.min(n, max) : n
}

const OWNER_MASTER_DB_FILTER = {
  AND: [
    { databaseUrl: null },
    { useOwnerInfra: true },
    {
      OR: [
        { owner: { is: { masterDatabaseUrl: { not: null } } } },
        { members: { some: { role: "owner", user: { masterDatabaseUrl: { not: null } } } } },
      ],
    },
  ],
}

const TRACKED_ROUTING_FILTER = {
  OR: [
    { databaseUrl: { not: null } },
    { plan: "enterprise" },
    OWNER_MASTER_DB_FILTER,
  ],
}

export const GET = withAdminAuth(
  async (request) => {
    const { searchParams } = request.nextUrl
    const search = (searchParams.get("search") || "").trim()
    const rawMode = (searchParams.get("mode") || "all").trim().toLowerCase()
    const mode = VALID_MODES.has(rawMode) ? rawMode : "all"
    const page = parsePositiveInt(searchParams.get("page"), 1)
    const limit = parsePositiveInt(searchParams.get("limit"), 20, 100)

    const startTime = Date.now()

    // Check Primary PostgreSQL
    let pgStatus: "healthy" | "unhealthy" = "healthy"
    let pgLatency = 0
    let pgError: string | null = null

    try {
      await db.$queryRaw`SELECT 1`
      pgLatency = Date.now() - startTime
    } catch (err) {
      pgStatus = "unhealthy"
      console.error("[admin/databases] PostgreSQL health check failed:", err)
      pgError = "Database connection error"
    }

    // Check Redis Status
    let redisStatus: "connected" | "error" | "not_configured" = "not_configured"
    let redisLatency = 0
    let redisError: string | null = null

    const redis = getRedis()
    if (redis) {
      const rStartTime = Date.now()
      try {
        await redis.ping()
        redisStatus = "connected"
        redisLatency = Date.now() - rStartTime
      } catch (err) {
        redisStatus = "error"
        console.error("[admin/databases] Redis health check failed:", err)
        redisError = "Redis ping failed"
      }
    }

    // Build routing filter for list query
    let modeFilter: Record<string, unknown> = TRACKED_ROUTING_FILTER
    if (mode === "workspace_dedicated") {
      modeFilter = { databaseUrl: { not: null } }
    } else if (mode === "owner_dedicated") {
      modeFilter = OWNER_MASTER_DB_FILTER
    } else if (mode === "dedicated") {
      modeFilter = {
        OR: [{ databaseUrl: { not: null } }, OWNER_MASTER_DB_FILTER],
      }
    } else if (mode === "shared") {
      modeFilter = {
        AND: [
          { plan: "enterprise" },
          { databaseUrl: null },
          { NOT: OWNER_MASTER_DB_FILTER },
        ],
      }
    }

    const listWhere: Record<string, unknown> = search
      ? {
          AND: [
            modeFilter,
            {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { slug: { contains: search, mode: "insensitive" } },
              ],
            },
          ],
        }
      : modeFilter

    const [
      tenantCount,
      userCount,
      contentCount,
      mediaCount,
      auditLogCount,
      filteredRoutingTotal,
      workspaceDedicatedCount,
      ownerDedicatedCount,
      totalTrackedCount,
      trackedTenants,
    ] = await Promise.all([
      db.tenant.count(),
      db.user.count(),
      db.contentEntry.count(),
      db.media.count(),
      db.auditLog.count(),
      db.tenant.count({ where: listWhere }),
      db.tenant.count({ where: { databaseUrl: { not: null } } }),
      db.tenant.count({ where: OWNER_MASTER_DB_FILTER }),
      db.tenant.count({ where: TRACKED_ROUTING_FILTER }),
      db.tenant.findMany({
        where: listWhere,
        select: {
          id: true,
          name: true,
          slug: true,
          plan: true,
          databaseUrl: true,
          useOwnerInfra: true,
          status: true,
          createdAt: true,
          owner: {
            select: {
              id: true,
              masterDatabaseUrl: true,
            },
          },
          members: {
            where: { role: "owner" },
            take: 1,
            select: {
              user: {
                select: {
                  id: true,
                  masterDatabaseUrl: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ])

    const poolDiagnostics = getTenantPoolDiagnostics()

    const mappedTenants = trackedTenants.map((t) => {
      const hasWorkspaceDb = Boolean(t.databaseUrl)
      const ownerMasterDbConfigured =
        Boolean(t.owner?.masterDatabaseUrl) ||
        Boolean(t.members?.[0]?.user?.masterDatabaseUrl)
      const usesOwnerMasterDb = !hasWorkspaceDb && t.useOwnerInfra !== false && ownerMasterDbConfigured

      const routingMode = hasWorkspaceDb
        ? "workspace_dedicated"
        : usesOwnerMasterDb
        ? "owner_dedicated"
        : "shared"

      const dbMode = hasWorkspaceDb
        ? "Dedicated (Workspace Override)"
        : usesOwnerMasterDb
        ? "Dedicated (Owner Master DB)"
        : "Shared Primary Pool"

      // NEVER return databaseUrl or masterDatabaseUrl in the API response
      return {
        id: t.id,
        name: t.name,
        slug: t.slug,
        plan: t.plan,
        hasDedicatedDb: hasWorkspaceDb || usesOwnerMasterDb,
        routingMode,
        dbMode,
        useOwnerInfra: t.useOwnerInfra,
        status: t.status,
        createdAt: t.createdAt.toISOString(),
      }
    })

    const dedicatedInstances = workspaceDedicatedCount + ownerDedicatedCount

    return NextResponse.json({
      primaryDb: {
        engine: "PostgreSQL",
        orm: "Prisma Client 6",
        isolation: "App-Scoped (tenantId) + Hybrid Dedicated DB",
        pool: "Prisma Client (Shared Multi-tenant Pool)",
        status: pgStatus,
        latencyMs: pgLatency,
        error: pgError,
      },
      cache: {
        engine: "Upstash Redis",
        status: redisStatus,
        latencyMs: redisLatency,
        error: redisError,
        rateLimits: {
          publicApi: { ...RATE_LIMITS.publicApi, limit: await getPublicApiRateLimit() },
          dashboardApi: RATE_LIMITS.api,
          auth: RATE_LIMITS.auth,
        },
      },
      poolDiagnostics,
      metrics: {
        totalTenants: tenantCount,
        totalUsers: userCount,
        totalContentEntries: contentCount,
        totalMediaFiles: mediaCount,
        totalAuditLogs: auditLogCount,
        contentMetricsScope: "primary_shared_db",
      },
      enterpriseRouting: {
        totalEnterpriseTenants: totalTrackedCount,
        dedicatedInstances,
        workspaceDedicatedCount,
        ownerDedicatedCount,
        sharedEnterpriseCount: Math.max(0, totalTrackedCount - dedicatedInstances),
        page,
        limit,
        total: filteredRoutingTotal,
        totalPages: Math.max(1, Math.ceil(filteredRoutingTotal / limit)),
        tenants: mappedTenants,
      },
    })
  },
)

export const POST = withAdminAuth(
  async (request, _context, { session }) => {
    const validated = await validateBody(request, adminDatabaseActionSchema)
    if ("error" in validated) return validated.error

    const body = validated.data

    if (body.action === "test_tenant_db") {
      const tenant = await db.tenant.findUnique({
        where: { id: body.tenantId },
        select: { id: true, slug: true, name: true, databaseUrl: true },
      })
      if (!tenant) {
        return apiError("not_found", { message: "Workspace not found" })
      }

      const dedicatedUrl = await getTenantDatabaseUrl(tenant)
      if (!dedicatedUrl) {
        return apiError("validation", {
          message: "Workspace ini menggunakan Shared Primary Pool (tidak memiliki dedicated database aktif).",
        })
      }

      const start = Date.now()
      try {
        const tenantDb = await getTenantDbById(tenant.id, true)
        await tenantDb.$queryRaw`SELECT 1`
        const latencyMs = Date.now() - start

        logAudit({
          userId: session.user.id,
          action: AuditAction.DATABASE_TESTED,
          entity: "TenantDatabase",
          entityId: tenant.id,
          tenantId: tenant.id,
          data: { slug: tenant.slug, status: "healthy", latencyMs },
        })

        return NextResponse.json({
          success: true,
          tenantId: tenant.id,
          status: "healthy",
          latencyMs,
          poolDiagnostics: getTenantPoolDiagnostics(),
        })
      } catch (err) {
        const latencyMs = Date.now() - start
        console.warn(`[admin/databases] Dedicated DB health test failed for workspace ${tenant.slug}:`, err)

        logAudit({
          userId: session.user.id,
          action: AuditAction.DATABASE_TESTED,
          entity: "TenantDatabase",
          entityId: tenant.id,
          tenantId: tenant.id,
          data: { slug: tenant.slug, status: "unhealthy", latencyMs },
        })

        // Sanitized message — never return raw driver error that may contain credentials/hosts
        return NextResponse.json(
          {
            success: false,
            tenantId: tenant.id,
            status: "unhealthy",
            latencyMs,
            error: "Koneksi ke database dedicated gagal atau timeout. Periksa server PostgreSQL & kredensial.",
            poolDiagnostics: getTenantPoolDiagnostics(),
          },
          { status: 502 }
        )
      }
    }

    if (body.action === "clear_cooldown") {
      if (body.tenantId) {
        const tenant = await db.tenant.findUnique({
          where: { id: body.tenantId },
          select: { id: true, slug: true, databaseUrl: true },
        })
        if (!tenant) {
          return apiError("not_found", { message: "Workspace not found" })
        }

        const dedicatedUrl = await getTenantDatabaseUrl(tenant)
        clearTenantDatabaseCooldown(dedicatedUrl)
        evictOwnerMasterInfraCache(tenant.id)

        logAudit({
          userId: session.user.id,
          action: AuditAction.DATABASE_COOLDOWN_CLEARED,
          entity: "TenantDatabase",
          entityId: tenant.id,
          tenantId: tenant.id,
          data: { scope: "tenant", slug: tenant.slug },
        })

        return NextResponse.json({
          success: true,
          message: `Cooldown & pool cache untuk workspace "${tenant.slug}" berhasil direset.`,
          poolDiagnostics: getTenantPoolDiagnostics(),
        })
      }

      clearTenantDatabaseCooldown()

      logAudit({
        userId: session.user.id,
        action: AuditAction.DATABASE_COOLDOWN_CLEARED,
        entity: "TenantDatabase",
        data: { scope: "all" },
      })

      return NextResponse.json({
        success: true,
        message: "Seluruh cooldown circuit breaker dedicated database berhasil direset.",
        poolDiagnostics: getTenantPoolDiagnostics(),
      })
    }

    return apiError("validation", { message: "Invalid action" })
  },
)
