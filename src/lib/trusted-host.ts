import { getRedis } from "@/lib/redis"

/**
 * Guard against host-header injection. Returns a `proto://host` origin only when
 * `host` is one we actually serve:
 *   - the platform root domain and its subdomains (api./cms./admin./…)
 *   - localhost (any port) in dev
 *   - a tenant custom domain registered in Redis (`domain:<host>`)
 * Otherwise falls back to NEXTAUTH_URL / NEXT_PUBLIC_APP_URL / the prod default.
 *
 * Used where the request host would otherwise flow into a redirect target,
 * an email link, or NEXTAUTH_URL.
 */

const ROOT_DOMAIN = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "sacms.cloud").toLowerCase()

function fallbackOrigin(): string {
  const env =
    (process.env.NEXTAUTH_URL && !process.env.NEXTAUTH_URL.includes("localhost")
      ? process.env.NEXTAUTH_URL
      : null) ||
    (process.env.NEXT_PUBLIC_APP_URL?.startsWith("http")
      ? process.env.NEXT_PUBLIC_APP_URL
      : null)
  if (env) return env.replace(/\/$/, "")
  return process.env.NODE_ENV === "production"
    ? `https://developer.${ROOT_DOMAIN}`
    : "http://localhost:3000"
}

const STRICT_HOST_WITH_OPTIONAL_PORT_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::(\d{1,5}))?$/i

function parseStrictHost(raw: string): { host: string; hostname: string } | null {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed || trimmed.length > 260) return null
  // Explicitly reject userinfo (@), path (/), query (?), fragment (#), backslash (\), whitespace
  if (/[@/?#\\\s]/.test(trimmed)) return null
  const match = STRICT_HOST_WITH_OPTIONAL_PORT_RE.exec(trimmed)
  if (!match) return null
  if (match[1] !== undefined) {
    const port = Number(match[1])
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  }
  const hostname = trimmed.split(":")[0]
  return { host: trimmed, hostname }
}

function safeProto(raw: string | null, host: string): "http" | "https" {
  const isLocal = host === "localhost" || host.startsWith("localhost:") || host.endsWith(".localhost") || host.startsWith("127.")
  if (process.env.NODE_ENV === "production" && !isLocal) {
    return "https"
  }
  const parts = raw ? raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : []
  const candidate = parts.length > 0 ? parts[parts.length - 1] : undefined
  if (candidate === "http" || candidate === "https") return candidate
  return isLocal ? "http" : "https"
}

export function isPlatformHost(host: string): boolean {
  const parsed = parseStrictHost(host)
  if (!parsed) return false
  const h = parsed.hostname
  if (process.env.NODE_ENV !== "production" && (h === "localhost" || h.endsWith(".localhost") || h === "127.0.0.1")) {
    return true
  }
  if (h.endsWith(`.preview.${ROOT_DOMAIN}`) || h.endsWith(`.sites.${ROOT_DOMAIN}`)) {
    return false
  }
  return h === ROOT_DOMAIN || h.endsWith(`.${ROOT_DOMAIN}`)
}

async function isRegisteredCustomDomain(host: string): Promise<boolean> {
  const parsed = parseStrictHost(host)
  if (!parsed) return false
  const redis = getRedis()
  if (!redis) return false
  try {
    return Boolean(await redis.get<string>(`domain:${parsed.hostname}`))
  } catch {
    return false
  }
}

function extractRequestHost(req: { headers: { get(name: string): string | null } }): string {
  const forwarded = req.headers.get("x-forwarded-host")
  if (forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean)
    if (parts.length > 0) return parts[parts.length - 1]
  }
  return (req.headers.get("host") || "").trim()
}

/**
 * Resolve a safe absolute origin (`proto://host`) for the request, or the
 * configured fallback if the request host isn't one we recognise.
 */
export async function resolveTrustedOrigin(req: {
  headers: { get(name: string): string | null }
}): Promise<string> {
  const parsed = parseStrictHost(extractRequestHost(req))
  if (!parsed) return fallbackOrigin()

  const proto = safeProto(req.headers.get("x-forwarded-proto"), parsed.host)

  if (isPlatformHost(parsed.host) || (await isRegisteredCustomDomain(parsed.host))) {
    return `${proto}://${parsed.host}`
  }
  return fallbackOrigin()
}

/** Synchronous variant — platform hosts + localhost only, no Redis lookup. */
export function resolveTrustedOriginSync(req: {
  headers: { get(name: string): string | null }
}): string {
  const parsed = parseStrictHost(extractRequestHost(req))
  if (!parsed) return fallbackOrigin()
  const proto = safeProto(req.headers.get("x-forwarded-proto"), parsed.host)
  return isPlatformHost(parsed.host) ? `${proto}://${parsed.host}` : fallbackOrigin()
}
