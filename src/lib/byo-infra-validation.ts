import net from "net"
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

function extractPostgresTarget(rawUrl: string): { host: string; port: string; dbName: string } | null {
  try {
    const parsed = new URL(rawUrl)
    return {
      host: parsed.hostname.toLowerCase(),
      port: parsed.port || "5432",
      dbName: parsed.pathname.replace(/^\/+/, "").toLowerCase(),
    }
  } catch {
    return null
  }
}

/**
 * Validate a user-supplied external PostgreSQL URL:
 * - Must be postgres:// or postgresql://
 * - Hostname must resolve strictly to public IPs (SSRF guard)
 * - Must not point to SaCMS's own primary DATABASE_URL / DIRECT_URL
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

  await assertPublicHost(parsed.hostname)

  const target = extractPostgresTarget(rawUrl)
  for (const internalEnv of [process.env.DATABASE_URL, process.env.DIRECT_URL]) {
    if (!internalEnv) continue
    const internal = extractPostgresTarget(internalEnv)
    if (
      target &&
      internal &&
      target.host === internal.host &&
      target.port === internal.port &&
      target.dbName === internal.dbName
    ) {
      throw new SsrfError("URL database tidak boleh menunjuk ke database internal utama SaCMS.")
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
