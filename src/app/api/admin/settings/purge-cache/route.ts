import { NextResponse } from "next/server"
import { getRedis } from "@/lib/redis"
import { invalidatePattern } from "@/lib/cache"
import { getPlatformSettings, syncPlatformSettingsCache } from "@/lib/settings"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth } from "@/lib/api/route-helpers"

// Only clear content & pricing cache namespaces — NEVER wildcard-purge `system:*`,
// which would wipe `system:license-lockout` (the tamper-resistant Enterprise license
// hard lockout in src/proxy.ts) and `system:first-user-done`. Instead, explicitly
// refresh `system:platform-settings` from the database.
const SAFE_CACHE_KEY_PATTERNS = ["content:*", "pricing:*"] as const

export const POST = withAdminAuth(async (_request, _context, { session }) => {
  const redis = getRedis()
  if (redis) {
    try {
      await Promise.all(SAFE_CACHE_KEY_PATTERNS.map((pattern) => invalidatePattern(pattern)))
      await redis.del("system:platform-settings")
      const freshSettings = await getPlatformSettings()
      await syncPlatformSettingsCache(freshSettings)
    } catch (err) {
      console.warn("Redis cache purge warning:", err)
    }
  }

  logAudit({
    userId: session.user.id,
    action: AuditAction.CACHE_PURGED,
    entity: "PlatformCache",
    data: {
      patterns: [...SAFE_CACHE_KEY_PATTERNS],
      refreshedPlatformSettings: true,
    },
  })

  return NextResponse.json({
    success: true,
    message: "Cache konten, pricing, dan pengaturan platform berhasil disegarkan.",
  })
})
