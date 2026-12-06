import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { getRedis } from "@/lib/redis"
import { withAdminAuth } from "@/lib/api/route-helpers"

export const GET = withAdminAuth(async () => {
  const healthChecks: Record<
    string,
    { status: "healthy" | "degraded" | "down"; latencyMs: number; message?: string }
  > = {}

  // 1. PostgreSQL 17 Master DB
  const dbStart = Date.now()
  try {
    await db.$queryRaw`SELECT 1`
    healthChecks.database = {
      status: "healthy",
      latencyMs: Date.now() - dbStart,
      message: "PostgreSQL 17 connection pool active",
    }
  } catch (err) {
    console.error("[admin/system/health] PostgreSQL health check failed:", err)
    healthChecks.database = {
      status: "down",
      latencyMs: Date.now() - dbStart,
      message: "Database connection failed",
    }
  }

  // 2. Upstash Redis / Memory Fallback
  const redisStart = Date.now()
  const redis = getRedis()
  if (redis) {
    try {
      await redis.ping()
      healthChecks.redis = {
        status: "healthy",
        latencyMs: Date.now() - redisStart,
        message: "Upstash Redis edge cluster active",
      }
    } catch (err) {
      console.error("[admin/system/health] Redis health check failed:", err)
      healthChecks.redis = {
        status: "degraded",
        latencyMs: Date.now() - redisStart,
        message: "Redis unreachable, in-memory fallback active",
      }
    }
  } else {
    healthChecks.redis = {
      status: "degraded",
      latencyMs: 0,
      message: "Redis unconfigured, running in-memory rate limiter",
    }
  }

  // 3. MinIO object storage
  const hasMinio = Boolean(
    process.env.S3_ENDPOINT && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
  )
  healthChecks.storage = {
    status: hasMinio ? "healthy" : "degraded",
    latencyMs: 0,
    message: hasMinio ? "MinIO object storage configured" : "Local disk storage mode",
  }

  return NextResponse.json({
    timestamp: new Date().toISOString(),
    health: healthChecks,
  })
})
