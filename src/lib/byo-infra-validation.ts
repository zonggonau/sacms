import net from "net"
import dns from "dns/promises"
import { z } from "zod"
import { assertPublicHost, assertPublicUrl, SsrfError } from "@/lib/safe-url"

/**
 * Shared shape/format checks for the owner's "bring your own infrastructure"
 * (BYODB/BYOS) settings — used by both /api/user/infrastructure (save) and
 * /api/user/infrastructure/test-connection (connection test) so the two
 * never drift.
 */
export const MinioConfigSchema = z.object({
  endpoint: z.string().trim().min(1).max(500),
  accessKey: z.string().trim().min(1).max(500),
  secretKey: z.string().trim().min(1).max(500),
  bucket: z.string().trim().min(1).max(255),
})

export type MinioConfigInput = z.infer<typeof MinioConfigSchema>

export function isValidPostgresUrl(url: string): boolean {
  return /^postgres(ql)?:\/\//.test(url)
}

const STRICT_HOSTNAME_REGEX = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/

/**
 * Strictly validate and normalize an SSH / server host (IPv4, IPv6, or RFC-compliant hostname).
 * Rejects slashes, whitespace, shell metacharacters, and URL paths so the value can never
 * inject commands into remote provisioning scripts or forge credentials.
 */
export function normalizeAndValidateHostFormat(rawHost: string): string {
  const cleaned = rawHost.trim().replace(/^ssh:\/\//i, "")
  if (!cleaned || cleaned.length > 253) {
    throw new SsrfError("Host/IP server tidak valid.")
  }
  // Reject any whitespace, path separators, or shell metacharacters
  if (/[\s/\\;|&$`()<>'"!*?{}[\]]/.test(cleaned)) {
    throw new SsrfError("Host/IP server mengandung karakter yang tidak diizinkan.")
  }
  if (net.isIP(cleaned) || STRICT_HOSTNAME_REGEX.test(cleaned)) {
    return cleaned.toLowerCase()
  }
  throw new SsrfError("Format host/IP server tidak valid.")
}

/**
 * Validate format AND ensure the SSH target resolves only to public IP addresses.
 */
export async function assertSafeSshHost(rawHost: string): Promise<string> {
  const normalized = normalizeAndValidateHostFormat(rawHost)
  await assertPublicHost(normalized)
  return normalized
}

const ALLOWED_POSTGRES_QUERY_PARAMS = new Set([
  "sslmode",
  "schema",
  "pgbouncer",
  "connect_timeout",
  "connection_limit",
  "pool_timeout",
  "statement_cache_size",
  "application_name",
  "channel_binding",
])

function extractPostgresTarget(rawUrl: string): { host: string; port: string; dbName: string } | null {
  try {
    const parsed = new URL(rawUrl)
    return {
      host: parsed.hostname.toLowerCase().replace(/\.+$/, ""),
      port: parsed.port || "5432",
      dbName: parsed.pathname.replace(/^\/+/, "").toLowerCase(),
    }
  } catch {
    return null
  }
}

async function resolveHostIpsSafe(hostname: string): Promise<Set<string>> {
  const clean = hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "")
  if (net.isIP(clean)) return new Set([clean])
  try {
    const records = await dns.lookup(clean, { all: true })
    return new Set(records.map((r) => r.address.toLowerCase()))
  } catch {
    return new Set()
  }
}

/**
 * Validate a user-supplied external PostgreSQL URL:
 * - Must be postgres:// or postgresql://
 * - Rejects fragment, multi-host syntax, and dangerous libpq/quaint query params
 *   (e.g., ?host=, ?hostaddr=, ?port=, ?service=, ?passfile=, ?options=) that
 *   override the URL authority hostname to target internal/Unix sockets
 * - Hostname must resolve strictly to public IPs (SSRF guard)
 * - Must not point to SaCMS's own primary DATABASE_URL / DIRECT_URL server (by hostname OR resolved IP)
 */
export async function assertSafeExternalPostgresUrl(rawUrl: string): Promise<URL> {
  if (!isValidPostgresUrl(rawUrl)) {
    throw new SsrfError("URL database harus dimulai dengan postgres:// atau postgresql://")
  }
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new SsrfError("Format URL database PostgreSQL tidak valid.")
  }
  if (!parsed.hostname) {
    throw new SsrfError("Hostname database tidak valid.")
  }
  if (parsed.hash) {
    throw new SsrfError("URL database tidak boleh mengandung fragment (#).")
  }
  // Reject libpq multi-host syntax (e.g. postgres://public.example,127.0.0.1/db)
  if (parsed.host.includes(",") || rawUrl.split("?")[0].includes(",")) {
    throw new SsrfError("URL database multi-host tidak diizinkan.")
  }
  // Strict allowlist on query parameters so libpq/quaint overrides like ?host= or ?hostaddr=
  // cannot redirect connections to loopback, Docker containers, or Unix sockets.
  for (const key of parsed.searchParams.keys()) {
    if (!ALLOWED_POSTGRES_QUERY_PARAMS.has(key.toLowerCase())) {
      throw new SsrfError(`Parameter query database '${key}' tidak diizinkan.`)
    }
  }

  const normalizedHost = parsed.hostname.toLowerCase().replace(/\.+$/, "")
  await assertPublicHost(normalizedHost)

  const target = extractPostgresTarget(rawUrl)
  const candidateIps = target ? await resolveHostIpsSafe(target.host) : new Set<string>()

  for (const internalEnv of [process.env.DATABASE_URL, process.env.DIRECT_URL]) {
    if (!internalEnv) continue
    const internal = extractPostgresTarget(internalEnv)
    if (!target || !internal) continue

    // Block ANY database on the same internal master host+port (hostname OR resolved IP match)
    if (target.port === internal.port) {
      if (target.host === internal.host) {
        throw new SsrfError("URL database tidak boleh menunjuk ke server database internal utama SaCMS.")
      }
      const internalIps = await resolveHostIpsSafe(internal.host)
      for (const ip of candidateIps) {
        if (internalIps.has(ip)) {
          throw new SsrfError("URL database tidak boleh menunjuk ke server database internal utama SaCMS.")
        }
      }
    }
  }

  return parsed
}

/**
 * Validate a user-supplied MinIO/S3 endpoint URL against SSRF.
 */
export async function assertSafeMinioEndpoint(endpoint: string): Promise<URL> {
  return assertPublicUrl(endpoint, { allowHttp: true })
}
