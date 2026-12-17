import { getRedis } from "@/lib/redis"

const REVOKED_KEY_PREFIX = "auth:revoked_before:"
// Slightly longer than NextAuth JWT maxAge (24h) so every pre-existing token expires before this key does.
const REVOCATION_TTL_SECONDS = 25 * 60 * 60

// Bounded in-memory mirror/fallback so revocations survive transient Redis outages
// without leaking unbounded heap memory.
const MAX_MEMORY_REVOCATIONS = 50_000
const memoryRevocations = new Map<string, { revokedBeforeMs: number; expiresAt: number }>()

function setMemoryRevocation(userId: string, revokedBeforeMs: number): void {
  const now = Date.now()
  if (memoryRevocations.size >= MAX_MEMORY_REVOCATIONS && !memoryRevocations.has(userId)) {
    for (const [k, v] of memoryRevocations) {
      if (v.expiresAt <= now) memoryRevocations.delete(k)
    }
    while (memoryRevocations.size >= MAX_MEMORY_REVOCATIONS) {
      const oldest = memoryRevocations.keys().next().value
      if (oldest === undefined) break
      memoryRevocations.delete(oldest)
    }
  }
  const existing = memoryRevocations.get(userId)
  const effectiveMs = existing && existing.expiresAt > now
    ? Math.max(existing.revokedBeforeMs, revokedBeforeMs)
    : revokedBeforeMs
  memoryRevocations.set(userId, {
    revokedBeforeMs: effectiveMs,
    expiresAt: now + REVOCATION_TTL_SECONDS * 1000,
  })
}

/**
 * Marks all JWT sessions issued before `now` for `userId` as revoked.
 * Evaluated inside NextAuth's `jwt()` callback so password resets, role/email
 * changes, verification revocations, or manual force-logouts take effect
 * immediately without requiring a database schema migration.
 */
export async function revokeUserSessions(userId: string, nowMs: number = Date.now()): Promise<void> {
  if (!userId) return
  const key = `${REVOKED_KEY_PREFIX}${userId}`
  setMemoryRevocation(userId, nowMs)
  try {
    const redis = getRedis()
    if (redis) {
      await redis.set(key, String(nowMs), { ex: REVOCATION_TTL_SECONDS })
    }
  } catch (err) {
    console.warn(`[auth-revocation] Failed to persist revocation for ${userId}:`, err)
  }
}

export async function getSessionRevokedBeforeMs(userId: string): Promise<number | null> {
  if (!userId) return null
  const mem = memoryRevocations.get(userId)
  if (mem) {
    if (mem.expiresAt > Date.now()) {
      // Check Redis as well if available so multi-instance revocations are respected
      try {
        const redis = getRedis()
        if (redis) {
          const raw = await redis.get<string | number>(`${REVOKED_KEY_PREFIX}${userId}`)
          const parsed = raw !== null && raw !== undefined ? Number(raw) : NaN
          if (Number.isFinite(parsed)) {
            const latest = Math.max(mem.revokedBeforeMs, parsed)
            setMemoryRevocation(userId, latest)
            return latest
          }
        }
      } catch {
        // Fall through to in-memory timestamp
      }
      return mem.revokedBeforeMs
    }
    memoryRevocations.delete(userId)
  }

  try {
    const redis = getRedis()
    if (!redis) return null
    const raw = await redis.get<string | number>(`${REVOKED_KEY_PREFIX}${userId}`)
    if (raw === null || raw === undefined) return null
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) {
      // Mirror observed Redis revocations locally so a later Redis hiccup stays fail-closed
      setMemoryRevocation(userId, parsed)
      return parsed
    }
    return null
  } catch {
    return null
  }
}

export async function isSessionRevoked(userId: string, tokenIssuedAtMs: number | undefined): Promise<boolean> {
  const revokedBeforeMs = await getSessionRevokedBeforeMs(userId)
  if (revokedBeforeMs === null) return false
  // If an older token predates `authIssuedAtMs` (and has no iat), treat it as issued before revocation.
  if (typeof tokenIssuedAtMs !== "number" || !Number.isFinite(tokenIssuedAtMs)) return true
  return tokenIssuedAtMs < revokedBeforeMs
}

export function clearMemorySessionRevocationsForTest(): void {
  memoryRevocations.clear()
}
