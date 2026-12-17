import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { getRedis } from "@/lib/redis"
import { getResolvedMidtransConfig } from "@/lib/settings"
import { collectSystemMetrics } from "@/lib/monitoring"
import { withAdminAuth } from "@/lib/api/route-helpers"

const METRICS_COLLECTION_TTL_MS = 10_000
let lastCollectedAt = 0

async function checkComponentHealth() {
  const [database, midtrans, webhookWorker] = await Promise.all([
    (async () => {
      const start = Date.now()
      try {
        await db.$queryRaw`SELECT 1`
        return { name: "Database Cluster", status: "HEALTHY" as const, detail: `${Date.now() - start}ms` }
      } catch {
        return { name: "Database Cluster", status: "DOWN" as const, detail: "Connection failed" }
      }
    })(),
    (async () => {
      try {
        const config = await getResolvedMidtransConfig()
        if (!config.serverKey) {
          return { name: "Payment Gateway Midtrans", status: "NOT_CONFIGURED" as const, detail: "No server key set" }
        }
        return {
          name: "Payment Gateway Midtrans",
          status: "CONFIGURED" as const,
          detail: config.isProduction ? "Production" : "Sandbox",
        }
      } catch {
        return { name: "Payment Gateway Midtrans", status: "UNKNOWN" as const, detail: "Check failed" }
      }
    })(),
    (async () => {
      const redis = getRedis()
      if (!redis) {
        return { name: "Webhook Worker", status: "NOT_CONFIGURED" as const, detail: "Redis not configured" }
      }
      try {
        await redis.ping()
        return { name: "Webhook Worker", status: "RUNNING" as const, detail: "Redis reachable" }
      } catch {
        return { name: "Webhook Worker", status: "DOWN" as const, detail: "Redis unreachable" }
      }
    })(),
  ])
  return [database, midtrans, webhookWorker]
}

// GET /api/admin/monitoring/metrics - Get system metrics (throttled collection + bounded DB read)
export const GET = withAdminAuth(async () => {
  const now = Date.now()
  const shouldCollect = now - lastCollectedAt >= METRICS_COLLECTION_TTL_MS
  if (shouldCollect) {
    lastCollectedAt = now
  }

  const [freshMetrics, componentHealth] = await Promise.all([
    shouldCollect ? collectSystemMetrics() : Promise.resolve(null),
    checkComponentHealth(),
  ])

  const oneHourAgo = new Date(now - 60 * 60 * 1000)

  // Bound the read to the most recent 50 samples (5 metric types × 10 samples)
  const latestMetrics = await db.systemMetric.findMany({
    where: { timestamp: { gte: oneHourAgo } },
    orderBy: { timestamp: "desc" },
    take: 50,
  })

  const seenTypes = new Set<string>()
  const metrics = latestMetrics.filter((m) => {
    if (seenTypes.has(m.type)) return false
    seenTypes.add(m.type)
    return true
  })

  if (metrics.length === 0 && freshMetrics) {
    return NextResponse.json({
      metrics: [
        { type: "cpu", value: freshMetrics.cpu, metadata: null, timestamp: freshMetrics.timestamp.toISOString() },
        {
          type: "memory",
          value: freshMetrics.memory,
          metadata: JSON.stringify(freshMetrics.memoryMetadata),
          timestamp: freshMetrics.timestamp.toISOString(),
        },
        ...(freshMetrics.disk !== null
          ? [
              {
                type: "disk",
                value: freshMetrics.disk,
                metadata: JSON.stringify(freshMetrics.diskMetadata),
                timestamp: freshMetrics.timestamp.toISOString(),
              },
            ]
          : []),
        {
          type: "requests",
          value: freshMetrics.requests,
          metadata: null,
          timestamp: freshMetrics.timestamp.toISOString(),
        },
        { type: "errors", value: freshMetrics.errors, metadata: null, timestamp: freshMetrics.timestamp.toISOString() },
      ],
      componentHealth,
    })
  }

  return NextResponse.json({ metrics, componentHealth })
})
