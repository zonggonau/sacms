/**
 * Trusted client-IP resolution.
 *
 * `X-Forwarded-For` is a comma-separated chain: `client, proxy1, proxy2, ...`.
 * The left-most entry is fully attacker-controlled — a client can send
 * `X-Forwarded-For: 1.2.3.4` and every proxy in front of us only *appends*.
 * So the trustworthy address is counted from the RIGHT: with N trusted reverse
 * proxies in front of the app, the real client is the (N+1)-th entry from the end.
 *
 * SaCMS runs behind a single Caddy gateway in production, so the default is 1
 * trusted hop. Override with `TRUSTED_PROXY_HOPS` if the topology changes
 * (e.g. Cloudflare -> Caddy -> app would be 2).
 */

const TRUSTED_HOPS = (() => {
  const raw = Number(process.env.TRUSTED_PROXY_HOPS)
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 1
})()

const FALLBACK_IP = "127.0.0.1"

function isPlausibleIp(value: string): boolean {
  if (!value) return false
  // IPv4 or (loose) IPv6 — good enough to reject obvious garbage / header injection.
  return /^[0-9a-fA-F:.]+$/.test(value) && value.length <= 45
}

/**
 * Resolve the caller's IP for security decisions (rate limiting, blacklists).
 *
 * Prefers `X-Real-IP` (single value, set by the immediate proxy) and otherwise
 * walks `X-Forwarded-For` from the right by the configured number of trusted hops.
 *
 * Takes anything with a `.headers` that exposes `.get()` — a `Request`, or a
 * plain `{ headers }` wrapper around the `headers()` helper from
 * `next/headers`, which Server Actions use since they have no Request object.
 */
export function getClientIp(request: { headers: { get(name: string): string | null } }): string {
  const xff = request.headers.get("x-forwarded-for")
  let xffIp: string | null = null
  if (xff) {
    const chain = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    if (chain.length > 0) {
      // With N trusted proxies each appending the peer IP on the right, the real
      // client IP sits N entries from the end (index = chain.length - max(1, N)).
      const idx = Math.max(0, chain.length - Math.max(1, TRUSTED_HOPS))
      const candidate = chain[idx]
      if (isPlausibleIp(candidate)) xffIp = candidate
    }
  }

  // Only trust X-Real-IP above X-Forwarded-For when explicitly opted in via
  // TRUST_X_REAL_IP=true (e.g. Nginx/Cloudflare setups proven to overwrite it).
  // Caddy does NOT strip attacker-supplied X-Real-IP headers by default, so
  // prioritizing X-Real-IP would allow trivial IP spoofing across rate-limits,
  // IP blacklists, and maintenance whitelists.
  const trustXRealIp = process.env.TRUST_X_REAL_IP === "true"
  const realIp = request.headers.get("x-real-ip")?.trim()
  const validRealIp = realIp && isPlausibleIp(realIp) ? realIp : null

  if (trustXRealIp && validRealIp) {
    // Prevent spoofing X-Real-IP: 127.0.0.1 to bypass loopback checks when XFF reports a non-loopback client
    if (isLoopbackIp(validRealIp) && xffIp && !isLoopbackIp(xffIp)) {
      return xffIp
    }
    return validRealIp
  }

  if (xffIp) return xffIp

  // In non-production environments (local/tests), allow X-Real-IP as fallback when XFF is absent
  if (process.env.NODE_ENV !== "production" && validRealIp) {
    return validRealIp
  }

  return FALLBACK_IP
}

export function isLoopbackIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase()
  return (
    clean === "127.0.0.1" ||
    clean === "::1" ||
    clean === "0:0:0:0:0:0:0:1" ||
    clean === "::ffff:127.0.0.1" ||
    clean === "localhost" ||
    clean.startsWith("127.") ||
    clean.startsWith("::ffff:127.")
  )
}
