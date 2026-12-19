import { getRedis } from "@/lib/redis"
import { getPlatformSettings } from "@/lib/settings"
import { getClientIp, isLoopbackIp } from "@/lib/client-ip"

/**
 * Rate limiter with Upstash Redis support (Edge compatible) and in-memory fallback.
 * Uses Redis INCR + EXPIRE for distributed rate limiting.
 */

interface RateLimitEntry {
  count: number
  resetAt: number
}

const store = new Map<string, RateLimitEntry>()
const MAX_MEMORY_ENTRIES = 50_000

// Cleanup stale entries periodically
if (typeof window === "undefined") {
  const cleanupTimer = setInterval(() => {
    const now = Date.now()
    for (const [key, entry] of store) {
      if (entry.resetAt < now) {
        store.delete(key)
      }
    }
  }, 60_000)
  if (typeof cleanupTimer === "object" && "unref" in cleanupTimer && typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref()
  }
}

interface RateLimitConfig {
  /** Max requests per window */
  limit: number
  /** Window duration in seconds */
  windowSeconds: number
  /** Platform setting that overrides `limit` */
  setting?: "publicApiRateLimitPerMinute"
}

let configuredLimit: { value: number; readAt: number } | null = null
const CONFIGURED_LIMIT_TTL_MS = 10_000

/** Public API limit set in Pengaturan Platform, re-read at most every 10 seconds. */
export async function getPublicApiRateLimit(): Promise<number> {
  const now = Date.now()
  if (configuredLimit && now - configuredLimit.readAt < CONFIGURED_LIMIT_TTL_MS) return configuredLimit.value
  const stored = Number(await getPlatformSettings().then((s) => s.publicApiRateLimitPerMinute).catch(() => NaN))
  const value = Number.isInteger(stored) && stored > 0 ? stored : RATE_LIMITS.publicApi.limit
  configuredLimit = { value, readAt: now }
  return value
}

interface RateLimitResult {
  success: boolean
  limit: number
  remaining: number
  resetAt: number
}

/**
 * Check rate limit for a given identifier (e.g., IP address or API token).
 * Tries Redis first, falls back to in-memory.
 */
export async function rateLimit(
  identifier: string,
  preset: RateLimitConfig
): Promise<RateLimitResult> {
  const config = preset.setting ? { ...preset, limit: await getPublicApiRateLimit() } : preset
  const redis = getRedis()

  if (redis) {
    try {
      const redisKey = `cf:rl:${identifier}`
      
      // Fixed-window INCR: set EXPIRE only on the first hit (or heal if TTL missing)
      // so blocked retry loops cannot extend the lockout window indefinitely.
      const count = await redis.incr(redisKey)
      let ttlSeconds = config.windowSeconds
      if (count === 1) {
        await redis.expire(redisKey, config.windowSeconds)
      } else if (typeof redis.ttl === "function") {
        const currentTtl = await redis.ttl(redisKey)
        if (typeof currentTtl === "number" && currentTtl > 0) {
          ttlSeconds = currentTtl
        } else {
          await redis.expire(redisKey, config.windowSeconds)
        }
      }
      const resetAt = Date.now() + ttlSeconds * 1000

      return {
        success: count <= config.limit,
        limit: config.limit,
        remaining: Math.max(0, config.limit - count),
        resetAt,
      }
    } catch (error) {
      console.error("Rate limit Redis error:", error)
      // Fall through to in-memory
    }
  }

  // In-memory fallback
  return rateLimitMemory(identifier, config)
}

/**
 * In-memory rate limit (fallback when Redis is unavailable).
 */
function rateLimitMemory(
  identifier: string,
  config: RateLimitConfig
): RateLimitResult {
  const now = Date.now()
  const key = identifier
  const entry = store.get(key)

  if (!entry || entry.resetAt < now) {
    // New window — bound in-memory map size to prevent OOM under IP-flooding
    if (store.size >= MAX_MEMORY_ENTRIES && !store.has(key)) {
      for (const [k, v] of store) {
        if (v.resetAt < now) store.delete(k)
      }
      while (store.size >= MAX_MEMORY_ENTRIES) {
        const oldestKey = store.keys().next().value
        if (oldestKey === undefined) break
        store.delete(oldestKey)
      }
    }
    const resetAt = now + config.windowSeconds * 1000
    store.set(key, { count: 1, resetAt })
    return {
      success: true,
      limit: config.limit,
      remaining: config.limit - 1,
      resetAt,
    }
  }

  if (entry.count >= config.limit) {
    return {
      success: false,
      limit: config.limit,
      remaining: 0,
      resetAt: entry.resetAt,
    }
  }

  entry.count++
  return {
    success: true,
    limit: config.limit,
    remaining: config.limit - entry.count,
    resetAt: entry.resetAt,
  }
}

/** Preset rate limit configs */
export const RATE_LIMITS = {
  /** Public API: 1000 requests per minute unless changed in Pengaturan Platform */
  publicApi: { limit: 1000, windowSeconds: 60, setting: "publicApiRateLimitPerMinute" },
  /** Auth endpoints: 15 attempts per minute per IP (brute-force protection) */
  auth: { limit: 15, windowSeconds: 60 },
  /** Dashboard API: 300 requests per minute per user */
  api: { limit: 300, windowSeconds: 60 },
} as const

/**
 * Server Actions post to the page's own route (e.g. `/forgot-password`),
 * not an `/api/...` path, so they never go through src/proxy.ts's
 * path-prefixed rate limiting — that covers login, but nothing else
 * invoked via a Server Action. Call this at the top of any sensitive one
 * (password reset, registration, placing an order, …) instead. Needs
 * `await headers()` from `next/headers` passed in since Server Actions
 * have no Request object of their own.
 */
export async function checkActionRateLimit(
  bucket: string,
  requestHeaders: { get(name: string): string | null },
  limit: number,
  windowSeconds: number,
): Promise<string | null> {
  const ip = getClientIp({ headers: requestHeaders })
  if (isLoopbackIp(ip)) return null
  const rl = await rateLimit(`action:${bucket}:${ip}`, { limit, windowSeconds })
  if (!rl.success) return "Terlalu banyak percobaan. Silakan coba lagi beberapa menit lagi."
  return null
}

/**
 * Returns rate limit configuration based on tenant plan.
 */
export function getTenantRateLimit(plan: string): RateLimitConfig {
  switch (plan?.toLowerCase()) {
    case "enterprise":
      return { limit: 2000, windowSeconds: 60 } // 2000 RPM
    case "pro":
      return { limit: 1000, windowSeconds: 60 } // 1000 RPM
    case "starter":
      return { limit: 500, windowSeconds: 60 } // 500 RPM
    case "free":
    default:
      return { limit: 100, windowSeconds: 60 } // 100 RPM
  }
}
