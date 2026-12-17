import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import {
  diagnoseDomainDns,
  getServerExpectedDnsRecords,
  parseDomainInfo,
} from "@/lib/domain-dns"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { validateBody } from "@/lib/validate"
import { getRedis } from "@/lib/redis"

const adminDomainActionSchema = z.object({
  domainId: z.string().trim().min(1, "Domain ID is required"),
  action: z.enum(["verify", "set_pending", "diagnose"]),
})

const VALID_STATUSES = new Set(["verified", "pending", "failed"])
const VALID_TARGETS = new Set(["cms", "workspace"])

function parsePositiveInt(raw: string | null, fallback: number, max?: number): number {
  const parsed = Number.parseInt(raw || "", 10)
  if (!Number.isFinite(parsed) || parsed < 1) return fallback
  return max ? Math.min(parsed, max) : parsed
}

async function clearDomainRedisKeys(rawDomain: string): Promise<void> {
  const redis = getRedis()
  if (!redis) return
  const normalized = rawDomain.toLowerCase().trim()
  const keys = Array.from(new Set([`domain:${normalized}`, `domain:${rawDomain}`]))
  await Promise.all(keys.map((key) => redis.del(key)))
}

export const GET = withAdminAuth(
  async (request) => {
    const { searchParams } = request.nextUrl
    const search = (searchParams.get("search") || "").trim()
    const statusFilter = (searchParams.get("status") || "").trim().toLowerCase()
    const targetFilter = (searchParams.get("target") || "").trim().toLowerCase()
    const page = parsePositiveInt(searchParams.get("page"), 1)
    const limit = parsePositiveInt(searchParams.get("limit"), 20, 100)

    const where: Record<string, unknown> = {}
    if (search) {
      where.OR = [
        { domain: { contains: search, mode: "insensitive" } },
        { tenant: { name: { contains: search, mode: "insensitive" } } },
        { tenant: { slug: { contains: search, mode: "insensitive" } } },
      ]
    }
    if (VALID_STATUSES.has(statusFilter)) {
      where.status = statusFilter
    }
    if (VALID_TARGETS.has(targetFilter)) {
      where.target = targetFilter
    }

    const skip = (page - 1) * limit

    const [domains, total, totalAll, verifiedCount, pendingCount, failedCount] = await Promise.all([
      db.customDomain.findMany({
        where,
        include: {
          tenant: { select: { id: true, name: true, slug: true, plan: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      db.customDomain.count({ where }),
      db.customDomain.count(),
      db.customDomain.count({ where: { status: "verified" } }),
      db.customDomain.count({ where: { status: "pending" } }),
      db.customDomain.count({ where: { status: "failed" } }),
    ])

    const enrichedDomains = domains.map((item) => ({
      ...item,
      domainInfo: parseDomainInfo(item.domain),
      expectedRecords: getServerExpectedDnsRecords(item.domain, item.tenantId),
    }))

    return NextResponse.json({
      domains: enrichedDomains,
      total,
      totalAll,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      verifiedCount,
      pendingCount,
      failedCount,
    })
  },
)

export const POST = withAdminAuth(
  async (request, _context, { session }) => {
    const validated = await validateBody(request, adminDomainActionSchema)
    if ("error" in validated) return validated.error

    const { domainId, action } = validated.data

    const existingDomain = await db.customDomain.findUnique({
      where: { id: domainId },
      include: {
        tenant: { select: { id: true, slug: true, status: true } },
      },
    })
    if (!existingDomain) {
      return apiError("not_found", { message: "Custom domain not found" })
    }

    const normalizedHost = existingDomain.domain.toLowerCase().trim()

    if (action === "diagnose") {
      const diagnostics = await diagnoseDomainDns(normalizedHost, existingDomain.tenantId)
      return NextResponse.json({
        success: true,
        domain: existingDomain,
        diagnostics,
      })
    }

    if (action === "verify") {
      if (existingDomain.tenant && existingDomain.tenant.status !== "active") {
        return apiError("conflict", {
          message: `Workspace "${existingDomain.tenant.slug}" sedang berstatus ${existingDomain.tenant.status}. Aktifkan workspace terlebih dahulu sebelum memverifikasi custom domain.`,
        })
      }

      const diagnostics = await diagnoseDomainDns(normalizedHost, existingDomain.tenantId)
      if (!diagnostics.verified) {
        const nextStatus = diagnostics.status === "invalid_configuration" ? "failed" : "pending"
        const updatedFailed = await db.customDomain.update({
          where: { id: domainId },
          data: { status: nextStatus, verifiedAt: null },
        })
        await clearDomainRedisKeys(existingDomain.domain)

        logAudit({
          userId: session.user.id,
          action: AuditAction.SETTINGS_UPDATED,
          entity: "CustomDomain",
          entityId: domainId,
          tenantId: existingDomain.tenantId,
          data: {
            action: "verify_failed",
            domain: normalizedHost,
            status: nextStatus,
            summaryMessage: diagnostics.summaryMessage,
          },
        })

        return NextResponse.json(
          {
            error: diagnostics.summaryMessage || "DNS check failed — records do not yet point to SaCMS.",
            domain: updatedFailed,
            diagnostics,
          },
          { status: 400 }
        )
      }

      const updated = await db.customDomain.update({
        where: { id: domainId },
        data: { status: "verified", verifiedAt: new Date() },
      })

      // Sync proxy routing map in Redis (`domain:<lowercase-host>`) with slug, id, and target
      // so src/proxy.ts does not need a fallback DB lookup on hot requests.
      const redis = getRedis()
      if (redis && existingDomain.tenant) {
        await redis.set(
          `domain:${normalizedHost}`,
          JSON.stringify({
            slug: existingDomain.tenant.slug,
            id: existingDomain.tenantId,
            target: existingDomain.target || "cms",
          })
        )
      }

      logAudit({
        userId: session.user.id,
        action: AuditAction.SETTINGS_UPDATED,
        entity: "CustomDomain",
        entityId: domainId,
        tenantId: existingDomain.tenantId,
        data: { action: "verify", domain: normalizedHost, target: existingDomain.target },
      })

      return NextResponse.json({ success: true, domain: updated, diagnostics })
    }

    if (action === "set_pending") {
      const updated = await db.customDomain.update({
        where: { id: domainId },
        data: { status: "pending", verifiedAt: null },
      })

      await clearDomainRedisKeys(existingDomain.domain)

      logAudit({
        userId: session.user.id,
        action: AuditAction.SETTINGS_UPDATED,
        entity: "CustomDomain",
        entityId: domainId,
        tenantId: existingDomain.tenantId,
        data: { action: "set_pending", domain: normalizedHost },
      })

      return NextResponse.json({ success: true, domain: updated })
    }

    return apiError("validation", { message: "Invalid action" })
  },
)

export const DELETE = withAdminAuth(
  async (request, _context, { session }) => {
    const id = (new URL(request.url).searchParams.get("id") || "").trim()
    if (!id) return apiError("validation", { message: "Domain ID is required" })

    const existingDomain = await db.customDomain.findUnique({ where: { id } })
    if (!existingDomain) return apiError("not_found", { message: "Custom domain not found" })

    const normalizedHost = existingDomain.domain.toLowerCase().trim()

    await db.customDomain.delete({ where: { id } })

    // If the deleted domain was primary, promote another domain in the same workspace (preferring verified)
    if (existingDomain.isPrimary) {
      const replacement = await db.customDomain.findFirst({
        where: { tenantId: existingDomain.tenantId },
        orderBy: [{ status: "desc" }, { createdAt: "desc" }],
        select: { id: true },
      })
      if (replacement) {
        await db.customDomain.update({
          where: { id: replacement.id },
          data: { isPrimary: true },
        }).catch(() => {})
      }
    }

    await clearDomainRedisKeys(existingDomain.domain)

    logAudit({
      userId: session.user.id,
      action: AuditAction.SETTINGS_UPDATED,
      entity: "CustomDomain",
      entityId: id,
      tenantId: existingDomain.tenantId,
      data: { action: "delete", domain: normalizedHost },
    })

    return NextResponse.json({ success: true })
  },
)
