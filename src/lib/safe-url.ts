import { lookup } from "dns/promises"
import net from "net"
import path from "path"

/**
 * SSRF guard for server-side fetches of user-supplied URLs.
 *
 * `assertPublicUrl` rejects anything that isn't a plain http(s) URL resolving to
 * a public IP address — no loopback, private, link-local, unique-local, NAT64,
 * 6to4, Teredo, or IPv4-mapped IPv6 ranges, no `file:`/`gopher:`/etc.
 * `safeFetch` additionally pins the validated IP address via an undici Agent
 * custom lookup to close DNS-rebinding (TOCTOU) windows.
 */

export class SsrfError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SsrfError"
  }
}

function stripIpBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host
}

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split(".")
  if (parts.length !== 4) return null
  let out = 0
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null
    const n = Number(p)
    if (n < 0 || n > 255) return null
    out = ((out << 8) | n) >>> 0
  }
  return out
}

function isPrivateIpv4(ip: string): boolean {
  const n = ipv4ToUint32(ip)
  if (n === null) return true
  const a = (n >>> 24) & 0xff
  const b = (n >>> 16) & 0xff
  const c = (n >>> 8) & 0xff
  if (a === 0) return true // 0.0.0.0/8
  if (a === 10) return true // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64.0.0/10
  if (a === 127) return true // loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true // link-local / metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true // IETF protocol 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true // TEST-NET-1 192.0.2.0/24
  if (a === 192 && b === 168) return true // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true // benchmarking 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true // TEST-NET-2 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return true // TEST-NET-3 203.0.113.0/24
  if (a >= 224) return true // multicast & reserved 224.0.0.0/4+
  return false
}

function parseIpv6ToBigInt(raw: string): bigint | null {
  const ip = raw.split("%")[0].toLowerCase()
  const halves = ip.split("::")
  if (halves.length > 2) return null

  const parseGroups = (part: string): number[] | null => {
    if (!part) return []
    const tokens = part.split(":")
    const groups: number[] = []
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]
      if (tok.includes(".")) {
        if (i !== tokens.length - 1) return null
        const v4 = ipv4ToUint32(tok)
        if (v4 === null) return null
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff)
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null
        groups.push(parseInt(tok, 16))
      }
    }
    return groups
  }

  const left = parseGroups(halves[0])
  const right = halves.length === 2 ? parseGroups(halves[1]) : []
  if (!left || !right) return null

  const total = left.length + right.length
  if (halves.length === 1 && total !== 8) return null
  if (halves.length === 2 && total >= 8) return null

  const zeros = halves.length === 2 ? new Array<number>(8 - total).fill(0) : []
  const all = [...left, ...zeros, ...right]
  let val = BigInt(0)
  for (const g of all) {
    val = (val << BigInt(16)) | BigInt(g)
  }
  return val
}

function uint32ToIpv4(v: number): string {
  return `${(v >>> 24) & 0xff}.${(v >>> 16) & 0xff}.${(v >>> 8) & 0xff}.${v & 0xff}`
}

export function isPrivateIp(rawIp: string): boolean {
  const ip = stripIpBrackets(rawIp.trim())
  if (net.isIPv4(ip)) {
    return isPrivateIpv4(ip)
  }
  if (net.isIPv6(ip)) {
    const val = parseIpv6ToBigInt(ip)
    if (val === null) return true
    if (val === BigInt(0) || val === BigInt(1)) return true // :: and ::1
    const top16 = Number((val >> BigInt(112)) & BigInt(0xffff))
    const top32 = Number((val >> BigInt(96)) & BigInt(0xffffffff))
    // IPv4-mapped ::ffff:0:0/96 (both dotted and hex forms)
    if ((val >> BigInt(32)) === BigInt(0xffff)) {
      return isPrivateIpv4(uint32ToIpv4(Number(val & BigInt(0xffffffff))))
    }
    // IPv4-compatible ::/96 (deprecated, non-zero low 32 bits)
    if ((val >> BigInt(32)) === BigInt(0)) return true
    // NAT64 well-known prefix 64:ff9b::/96 and local 64:ff9b:1::/48
    if ((val >> BigInt(32)) === (BigInt(0x0064ff9b) << BigInt(64))) {
      return isPrivateIpv4(uint32ToIpv4(Number(val & BigInt(0xffffffff))))
    }
    if ((val >> BigInt(80)) === BigInt(0x0064ff9b0001)) return true
    // Discard-only 100::/64
    if ((val >> BigInt(64)) === (BigInt(0x0100) << BigInt(48))) return true
    // Teredo 2001:0000::/32 and documentation 2001:db8::/32
    if (top32 === 0x20010000 || top32 === 0x20010db8) return true
    // 6to4 2002::/16 (embeds IPv4 in bits 16..47)
    if (top16 === 0x2002) {
      const embedded = Number((val >> BigInt(80)) & BigInt(0xffffffff))
      return isPrivateIpv4(uint32ToIpv4(embedded))
    }
    // Unique-local fc00::/7
    if ((top16 & 0xfe00) === 0xfc00) return true
    // Link-local fe80::/10
    if ((top16 & 0xffc0) === 0xfe80) return true
    // Multicast ff00::/8
    if ((top16 & 0xff00) === 0xff00) return true
    return false
  }
  return true
}

interface ResolvedPublicUrl {
  url: URL
  resolvedAddress: string
  family: 4 | 6
}

async function resolveAndValidatePublicUrl(
  input: string,
  opts: { allowHttp?: boolean } = {},
): Promise<ResolvedPublicUrl> {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new SsrfError("Not a valid URL")
  }

  const scheme = url.protocol.replace(":", "")
  if (scheme !== "https" && !(opts.allowHttp && scheme === "http")) {
    throw new SsrfError(`Blocked URL scheme: ${scheme}`)
  }

  const host = stripIpBrackets(url.hostname.toLowerCase())
  if (
    !host ||
    host === "localhost" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local")
  ) {
    throw new SsrfError("Blocked host")
  }

  const ipVersion = net.isIP(host)
  if (ipVersion) {
    if (isPrivateIp(host)) throw new SsrfError("URL resolves to a private address")
    return { url, resolvedAddress: host, family: ipVersion === 6 ? 6 : 4 }
  }

  let records: { address: string; family?: number }[]
  try {
    records = await lookup(host, { all: true })
  } catch {
    throw new SsrfError("Host does not resolve")
  }
  if (records.length === 0) throw new SsrfError("Host does not resolve")
  for (const r of records) {
    if (isPrivateIp(r.address)) {
      throw new SsrfError("URL resolves to a private address")
    }
  }

  const first = records[0]
  return {
    url,
    resolvedAddress: first.address,
    family: first.family === 6 || net.isIPv6(first.address) ? 6 : 4,
  }
}

/**
 * Throws {@link SsrfError} if `input` is not a fetch-safe public URL.
 * Returns the parsed, normalised URL on success.
 */
export async function assertPublicUrl(
  input: string,
  opts: { allowHttp?: boolean } = {},
): Promise<URL> {
  const { url } = await resolveAndValidatePublicUrl(input, opts)
  return url
}

/**
 * Like {@link assertPublicUrl} but for a bare hostname (SMTP host, DB host, …).
 * Throws {@link SsrfError} if it's localhost or resolves to a private address.
 */
export async function assertPublicHost(host: string): Promise<void> {
  const h = stripIpBrackets(host.trim().toLowerCase())
  if (
    !h ||
    h === "localhost" ||
    h === "0.0.0.0" ||
    h.endsWith(".localhost") ||
    h.endsWith(".internal") ||
    h.endsWith(".local")
  ) {
    throw new SsrfError("Blocked host")
  }
  if (net.isIP(h)) {
    if (isPrivateIp(h)) throw new SsrfError("Host is a private address")
    return
  }
  let records: { address: string }[]
  try {
    records = await lookup(h, { all: true })
  } catch {
    throw new SsrfError("Host does not resolve")
  }
  if (records.length === 0) throw new SsrfError("Host does not resolve")
  for (const r of records) {
    if (isPrivateIp(r.address)) throw new SsrfError("Host resolves to a private address")
  }
}

/**
 * `fetch` that validates every resolved IP via {@link assertPublicUrl}, disables
 * redirects (so a public URL can't 30x to a private one), and pins the outbound
 * socket connection to the already-validated IP address (closing DNS rebinding).
 */
export async function safeFetch(
  url: string,
  init: RequestInit & { allowHttp?: boolean } = {},
): Promise<Response> {
  const { allowHttp, ...rest } = init
  const { url: safe, resolvedAddress, family } = await resolveAndValidatePublicUrl(url, { allowHttp })

  // Pin the resolved IP using undici.Agent + undici.fetch so DNS-rebinding
  // protection holds in BOTH Node and Bun runtimes (Bun's global fetch ignores
  // `dispatcher`, whereas undici.fetch honors it directly). If globalThis.fetch
  // is replaced by a test mock, route through it so unit tests remain interceptable.
  let dispatcher: unknown
  let undiciFetch: ((input: string, init?: Record<string, unknown>) => Promise<Response>) | null = null
  const isMockedGlobalFetch = typeof (globalThis.fetch as { mock?: unknown })?.mock !== "undefined"
  try {
    const undici = await import("undici")
    if (undici?.Agent) {
      dispatcher = new undici.Agent({
        connect: {
          lookup: (_hostname, _opts, cb) => {
            cb(null, [{ address: resolvedAddress, family }])
          },
        },
      })
      if (!isMockedGlobalFetch && typeof undici.fetch === "function") {
        undiciFetch = undici.fetch as unknown as (input: string, init?: Record<string, unknown>) => Promise<Response>
      }
    }
  } catch {
    // Non-Node/mocked environment: fall back to standard fetch with redirect: "error".
  }

  try {
    // Never allow auto-following redirects ("follow"); callers that validate
    // each redirect hop explicitly may pass `redirect: "manual"`.
    const safeRedirect = rest.redirect === "manual" ? "manual" : "error"
    const fetchOpts: RequestInit & { dispatcher?: unknown } = { ...rest, redirect: safeRedirect }
    if (dispatcher) fetchOpts.dispatcher = dispatcher
    if (undiciFetch) {
      return await undiciFetch(safe.toString(), fetchOpts as unknown as Record<string, unknown>)
    }
    return await fetch(safe.toString(), fetchOpts)
  } finally {
    if (dispatcher && typeof (dispatcher as { close?: () => Promise<void> }).close === "function") {
      ;(dispatcher as { close: () => Promise<void> }).close().catch(() => {})
    }
  }
}

/**
 * Resolve a request-relative or absolute path against a base directory, throwing
 * if the result escapes the base (path traversal). Returns the safe absolute
 * path.
 */
export function resolveWithinBase(base: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(base)
  const target = path.resolve(resolvedBase, ...segments.map((s) => s.replace(/^[/\\]+/, "")))
  if (target !== resolvedBase && !target.startsWith(resolvedBase + path.sep)) {
    throw new SsrfError("Path escapes the allowed directory")
  }
  return target
}
