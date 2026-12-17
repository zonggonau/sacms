// OAuth 2.1 protocol helpers for the per-workspace MCP server. Pure functions
// only: metadata documents, redirect-URI rules, PKCE, and secret generation.
// Database work lives in service.ts.
//
// Standards implemented:
//   RFC 9728  OAuth Protected Resource Metadata (what the MCP 401 points at)
//   RFC 8414  Authorization Server Metadata
//   RFC 7591  Dynamic Client Registration
//   RFC 7636  PKCE (S256 only)
//   RFC 8707  `resource` indicator (must name this MCP server if sent)

import { createHash, randomBytes, timingSafeEqual } from "crypto"
import { AGENT_TEAM_ROLES } from "../agent-team/types"

export const MCP_OAUTH_SCOPE = "mcp"
export const ACCESS_TOKEN_TTL_SECONDS = 4 * 60 * 60 // 4 hours; refreshed via refresh_token
export const REFRESH_GRACE_WINDOW_MS = 60 * 1000 // 60s concurrent-refresh grace window for parallel MCP tool calls
export const REFRESH_TOKEN_TTL_DAYS = 30
export const AUTH_CODE_TTL_SECONDS = 10 * 60

/** Public origin of this deployment, without a trailing slash. */
export function publicOrigin(requestOrigin?: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim()
  const origin = configured && /^https?:\/\//.test(configured) ? configured : requestOrigin || "http://localhost:3000"
  return origin.replace(/\/+$/, "")
}

export const WORKSPACE_SLUG_PATTERN = /^[A-Za-z0-9_-]{1,80}$/

/**
 * The protected resource. Without a slug it is the shared endpoint, where the
 * owner picks a workspace on the consent page. With a slug it is that workspace's
 * own endpoint (`/api/mcp/w/<slug>`), so the consent page has nothing to choose.
 */
export function mcpResource(origin: string, workspaceSlug?: string): string {
  return workspaceSlug ? `${origin}/api/mcp/w/${workspaceSlug}` : `${origin}/api/mcp`
}

const ALLOWED_PROFILES = new Set([
  "full",
  "builder",
  "content",
  "ops",
  ...AGENT_TEAM_ROLES.map((r) => `role:${r}`),
])

/** Which MCP endpoint a resource URL names: shared (`workspaceSlug: null`), one workspace, or neither (`null`).
 *  Tolerates an optional `?profile=builder|content|ops|full` query param (since the
 *  dashboard MCP page defaults to `/api/mcp/w/<slug>?profile=builder`), while still
 *  rejecting fragments, userinfo, or unexpected paths/params. */
export function parseMcpResource(origin: string, resource: string): { workspaceSlug: string | null } | null {
  let parsed: URL
  let expectedOrigin: URL
  try {
    parsed = new URL(resource)
    expectedOrigin = new URL(origin)
  } catch {
    return null
  }
  if (parsed.origin !== expectedOrigin.origin) return null
  if (parsed.hash || parsed.username || parsed.password) return null

  for (const [k, v] of parsed.searchParams.entries()) {
    if (k !== "profile" || !ALLOWED_PROFILES.has(v.trim().toLowerCase())) {
      return null
    }
  }

  if (parsed.pathname === "/api/mcp") return { workspaceSlug: null }
  const prefix = "/api/mcp/w/"
  if (parsed.pathname.startsWith(prefix)) {
    const slug = parsed.pathname.slice(prefix.length)
    if (WORKSPACE_SLUG_PATTERN.test(slug)) return { workspaceSlug: slug }
  }
  return null
}

export function protectedResourceMetadata(origin: string, workspaceSlug?: string) {
  return {
    resource: mcpResource(origin, workspaceSlug),
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [MCP_OAUTH_SCOPE],
    resource_name: workspaceSlug ? `SaCMS MCP: ${workspaceSlug}` : "SaCMS Workspace MCP",
  }
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [MCP_OAUTH_SCOPE],
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

/**
 * A redirect URI may be https on any host (ChatGPT, Grok, and Claude.ai use
 * their own https callbacks), or http only for a loopback address (local
 * desktop tools). No fragments, no userinfo.
 */
export function isAllowedRedirectUri(uri: string): boolean {
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return false
  }
  if (url.hash || url.username || url.password) return false
  if (url.protocol === "https:") return true
  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)
}

const VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/

/** RFC 7636 S256: challenge = BASE64URL(SHA256(verifier)). Constant-time compare. */
export function verifyPkce(codeVerifier: string, codeChallenge: string): boolean {
  if (!VERIFIER_PATTERN.test(codeVerifier)) return false
  const computed = createHash("sha256").update(codeVerifier).digest("base64url")
  const a = Buffer.from(computed)
  const b = Buffer.from(codeChallenge)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function isValidCodeChallenge(challenge: string): boolean {
  // A S256 challenge is 43 base64url characters.
  return /^[A-Za-z0-9\-_]{43}$/.test(challenge)
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

/** Random opaque secret with a readable prefix, e.g. `mcpc_…`. */
export function randomSecret(prefix: string, bytes = 24): string {
  return `${prefix}${randomBytes(bytes).toString("hex")}`
}

/** Build a token response in the shape RFC 6749 section 5.1 requires. */
export function tokenResponse(accessToken: string, refreshToken: string) {
  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    scope: MCP_OAUTH_SCOPE,
  }
}

/** RFC 6749 section 5.2 error body. */
export function oauthError(error: string, description: string) {
  return { error, error_description: description }
}
