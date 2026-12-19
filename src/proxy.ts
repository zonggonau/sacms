import { matchesPreviewCredential, previewCredential, previewProbePath } from "@/lib/infrastructure/preview-access"
import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { getToken } from "next-auth/jwt"
import { getRedis } from "@/lib/redis"
import { getPlatformSettings } from "@/lib/settings"
import { getClientIp, isLoopbackIp } from "@/lib/client-ip"
import { parseDomainInfo } from "@/lib/domain-parser"
import { ROOT_DOMAIN } from "@/lib/portal-urls"
import { db } from "@/lib/database"
import { resolveWorkspaceApiPolicy } from "@/lib/workspace-api-policy"

// The canonical hostname of this app (without https://)
const APP_HOST = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000")
  .replace(/^https?:\/\//, "")
  .split(":")[0] // strip port
  .toLowerCase()

/**
 * Security proxy: adds security headers, CORS, API versioning,
 * rate limiting, custom domain routing, and self-hosted mode enforcement.
 */
/**
 * Paths that never need platform checks, routing, or rate limiting — bail out
 * before touching Redis or doing any other work.
 */
function isSkippablePath(pathname: string): boolean {
  // Never skip API routes, even if they end in static extensions (.css, .js)
  if (pathname.startsWith("/api/")) return false

  return (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/opengraph-image" ||
    /\.(?:ico|png|jpg|jpeg|gif|svg|webp|avif|woff2?|ttf|otf|eot|css|js|map|txt|xml|webmanifest)$/i.test(pathname)
  )
}

// Internal app API namespaces — the dashboard/admin UI's own management
// endpoints (member list, domains, billing, etc.), never a tenant content
// shortcut. A custom domain or built-in subdomain must pass these through
// untouched even while serving /dashboard/* pages, exactly like the main
// platform domain does — otherwise every client-side fetch('/api/tenant/...')
// made from a dashboard page gets silently hijacked into the public content
// API below and 404s (confirmed live: the Infrastruktur > Domains tab came
// back empty on a custom domain because its fetch to
// /api/tenant/[tenant]/white-label/domain was rewritten to
// /api/public/<tenant>/tenant/[tenant]/white-label/domain, a route that
// doesn't exist).
const INTERNAL_API_NAMESPACES = new Set([
  "admin", "ai", "auth", "billing", "categories", "cron", "debug", "docs",
  "domain", "enterprise", "geoip", "health", "mcp", "media", "oauth", "public",
  "statuses", "support", "tenant", "tenants", "test", "user",
])
function isInternalApiPath(pathname: string): boolean {
  const match = pathname.match(/^\/api\/([^/]+)/)
  return !match || INTERNAL_API_NAMESPACES.has(match[1])
}

let inMemoryFirstUserDone = false

const LEGACY_AUTH_PAGES: Record<string, string> = {
  "/auth/login": "/login",
  "/auth/register": "/register",
  "/auth/forgot-password": "/forgot-password",
  "/auth/reset-password": "/reset-password",
}

function redirectLegacyAuthPath(request: NextRequest, pathname: string): NextResponse | null {
  for (const [oldPath, newPath] of Object.entries(LEGACY_AUTH_PAGES)) {
    if (pathname === oldPath || pathname.startsWith(`${oldPath}/`)) {
      const redirectUrl = request.nextUrl.clone()
      redirectUrl.pathname = newPath + pathname.slice(oldPath.length)
      const response = NextResponse.redirect(redirectUrl, 308)
      applySecurityHeaders(response, newPath)
      return response
    }
  }
  return null
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function renderMaintenanceHtml(message: string): string {
  const safeMessage = escapeHtml(message)
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pemeliharaan Terjadwal — SaCMS</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,sans-serif;background:#09090b;color:#fafafa;padding:24px}main{max-width:460px;text-align:center;border:1px solid #27272a;border-radius:16px;padding:32px;background:#18181b}h1{margin:0 0 12px;font-size:20px}p{margin:0;color:#a1a1aa;line-height:1.6;font-size:14px}</style></head><body><main><h1>Sedang Dalam Pemeliharaan</h1><p>${safeMessage}</p></main></body></html>`
}

/** Super admins keep working during maintenance, as the settings page promises. */
async function isSuperAdminRequest(request: NextRequest): Promise<boolean> {
  const secureName = "__Secure-next-auth.session-token"
  const secure = request.cookies.getAll().some((cookie) => cookie.name.startsWith(secureName))
  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
    secureCookie: secure,
    cookieName: secure ? secureName : "next-auth.session-token",
  }).catch(() => null)
  return token?.role === "super_admin"
}

async function enforcePublicApiIpRateLimit(ip: string, request: NextRequest): Promise<NextResponse | null> {
  if (request.method === "OPTIONS") return null
  const rl = await rateLimit(`ip:${ip}`, RATE_LIMITS.publicApi)
  if (!rl.success) {
    return new NextResponse(
      JSON.stringify({
        error: "Too Many Requests",
        message: "Rate limit exceeded. Please try again later.",
        resetAt: new Date(rl.resetAt).toISOString(),
      }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "X-RateLimit-Limit": rl.limit.toString(),
          "X-RateLimit-Remaining": rl.remaining.toString(),
          "X-RateLimit-Reset": rl.resetAt.toString(),
        },
      }
    )
  }
  return null
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Handle every asset on a preview host before platform routes or cookies.
  const previewHost = (request.headers.get("host")?.split(":")[0] ?? request.nextUrl.hostname).toLowerCase()
  if (previewHost.endsWith(".preview.sacms.cloud")) {
    const match = /^([a-f0-9]{16})\.preview\.sacms\.cloud$/.exec(previewHost)
    if (!match) return new NextResponse(null, { status: 404 })
    const session = await db.mcpPreviewSession.findUnique({ where: { id: match[1] },
      select: { scope: true, status: true, expiresAt: true, upstream: true } })
    if (!session || !["global", "workspace"].includes(session.scope) || !["starting", "ready", "editing"].includes(session.status) ||
      session.expiresAt.getTime() <= Date.now() || !session.upstream) return new NextResponse(null, { status: 410 })
    if (pathname === previewProbePath && request.method === "HEAD" &&
      matchesPreviewCredential(request.headers.get("x-sacms-preview-probe") ?? undefined, previewCredential(match[1], "probe"))) {
      let probeUrl: URL
      try {
        probeUrl = new URL("/", session.upstream)
      } catch {
        return new NextResponse(null, { status: 502 })
      }
      const upstream = await fetch(probeUrl, {
        method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(6000),
        headers: { "x-sacms-preview": previewCredential(match[1], "upstream") },
      }).catch(() => null)
      if (!upstream?.ok) return new NextResponse(null, { status: 502 })
      return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store", "x-sacms-preview-proof": previewCredential(match[1], "proof") } })
    }
    const previewIp = getClientIp(request)
    const previewRl = await rateLimit(`preview:${previewIp}`, RATE_LIMITS.api)
    if (!previewRl.success) {
      return new NextResponse("Too Many Requests", {
        status: 429,
        headers: { "cache-control": "no-store", "retry-after": "60" },
      })
    }
    if (session.status === "starting") return new NextResponse(null, { status: 503 })
    if (!["GET", "HEAD"].includes(request.method)) return new NextResponse(null, { status: 405 })
    const expected = previewCredential(match[1], "browser")
    const grant = request.nextUrl.searchParams.get("preview_access")
    if (grant && matchesPreviewCredential(grant, expected)) {
      const clean = new URL(`https://${previewHost}`)
      clean.pathname = pathname
      clean.search = request.nextUrl.search
      clean.searchParams.delete("preview_access")
      const redirect = NextResponse.redirect(clean)
      redirect.headers.set("cache-control", "no-store")
      redirect.headers.set("referrer-policy", "no-referrer")
      redirect.headers.set("x-content-type-options", "nosniff")
      redirect.headers.set("strict-transport-security", "max-age=63072000; includeSubDomains; preload")
      // Lax, not Strict: the accessUrl is usually opened from an AI chat on another
      // site, and browsers withhold Strict cookies on the redirect that follows a
      // cross-site navigation. No expires: the session row decides validity, so
      // extend_preview works without re-issuing the cookie.
      redirect.cookies.set("__Host-sacms-preview", expected, { secure: true, httpOnly: true, sameSite: "lax", path: "/" })
      return redirect
    }
    if (!matchesPreviewCredential(request.cookies.get("__Host-sacms-preview")?.value, expected)) return new NextResponse(null, { status: 403 })
    let upstream: URL
    try {
      upstream = new URL(session.upstream)
      upstream.pathname = pathname
      upstream.search = request.nextUrl.search
    } catch {
      return new NextResponse("Invalid preview upstream", { status: 502, headers: { "cache-control": "no-store" } })
    }
    const response = await fetch(upstream, {
      method: request.method,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      headers: { accept: request.headers.get("accept") || "*/*", "x-sacms-preview": previewCredential(match[1], "upstream") },
    }).catch(() => null)
    if (!response) {
      return new NextResponse("Preview upstream unavailable", { status: 502, headers: { "cache-control": "no-store" } })
    }
    const headers = new Headers({
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
    })
    for (const key of ["content-type", "content-language"]) {
      const value = response.headers.get(key)
      if (value) headers.set(key, value)
    }
    const location = response.headers.get("location")
    if (location) {
      try {
        const next = new URL(location, upstream)
        if (next.origin === upstream.origin) headers.set("location", `https://${previewHost}` + next.pathname + next.search + next.hash)
      } catch {
        // Ignore malformed upstream Location header rather than throwing 500
      }
    }
    return new NextResponse(response.body, { status: response.status, headers })
  }
  // Fast path: static assets and Next internals need none of the logic below.
  if (isSkippablePath(pathname)) {
    const response = NextResponse.next()
    applySecurityHeaders(response, pathname)
    return response
  }

  const host = request.headers.get("host")?.split(":")[0] || ""
  const ip = getClientIp(request)

  // ==================== ENTERPRISE LICENSE HARD LOCKOUT ====================
  // Standalone/self-hosted installs (e.g. a government appliance) enforce
  // their license expiry here — deliberately structured as its own
  // self-contained block, separate from the admin-togglable maintenance-mode
  // check below, so this can never be disabled by a tenant's own admin (who,
  // on a single-tenant appliance, IS the first-registered super_admin — see
  // src/actions/auth.ts). The flag is refreshed by src/app/api/cron/license-check/route.ts
  // (which reuses validateLicense() from src/lib/license.ts — no license
  // logic lives here). Fails OPEN on any Redis error: a transient infra
  // hiccup on our side should never turn into an outage for a paying
  // customer — see the plan's "Keputusan fail-open" note.
  const redis = getRedis()
  if (redis) {
    try {
      const lockout = await redis.get<any>("system:license-lockout")
      if (
        lockout?.locked &&
        !pathname.startsWith("/api/health") &&
        !pathname.startsWith("/api/cron/") &&
        pathname !== "/license-expired"
      ) {
        if (pathname.startsWith("/api/")) {
          return new NextResponse(
            JSON.stringify({ error: "license_expired", locked: true, reason: lockout.reason }),
            { status: 503, headers: { "Content-Type": "application/json" } }
          )
        }
        const rewriteUrl = request.nextUrl.clone()
        rewriteUrl.pathname = "/license-expired"
        const response = NextResponse.rewrite(rewriteUrl)
        applySecurityHeaders(response, pathname)
        return response
      }
    } catch {
      // Fail open — see comment above.
    }
  }

  // ==================== PLATFORM SETTINGS & MAINTENANCE CHECK ====================
  if (redis) {
    try {
      // The cache entry lives 5 minutes. Reload it when it has expired, otherwise
      // maintenance mode and the IP blacklist would silently switch off.
      const platformSettings = (await redis.get<any>("system:platform-settings")) ?? (await getPlatformSettings())
      if (platformSettings) {
        // 1. IP Blacklist check
        if (platformSettings.ipBlacklist) {
          const blacklistedIps = platformSettings.ipBlacklist.split(",").map((s: string) => s.trim()).filter(Boolean)
          if (blacklistedIps.includes(ip)) {
            return new NextResponse(
              JSON.stringify({ error: "Forbidden", message: "Your IP address has been blacklisted from accessing this service." }),
              { status: 403, headers: { "Content-Type": "application/json" } }
            )
          }
        }

        // 2. Maintenance Mode check (only affects non-superadmin and non-whitelisted IPs)
        // Always exempt /admin and its API, /api/auth, /api/health, and /login so super admins can
        // sign back in to turn off maintenance mode and container healthchecks stay green.
        // Cron jobs (secret-protected) and payment notifications must not be lost either.
        const isMaintenanceExempt =
          pathname.startsWith("/admin") ||
          pathname.startsWith("/api/admin/") ||
          pathname.startsWith("/api/cron/") ||
          pathname.startsWith("/api/billing/midtrans/webhooks") ||
          pathname.startsWith("/api/auth") ||
          pathname.startsWith("/api/health") ||
          pathname === "/login" ||
          pathname === "/auth/login"

        if (platformSettings.maintenanceMode === "true" && !isMaintenanceExempt) {
          const whitelist = (platformSettings.maintenanceIpWhitelist || "127.0.0.1").split(",").map((s: string) => s.trim())
          if (!whitelist.includes(ip) && ip !== "::1" && !(await isSuperAdminRequest(request))) {
            const message = platformSettings.maintenanceMessage || "Platform SaCMS sedang dalam pemeliharaan terjadwal."
            const wantsHtml = !pathname.startsWith("/api/") && (request.headers.get("accept") || "").includes("text/html")
            if (wantsHtml) {
              const htmlResponse = new NextResponse(renderMaintenanceHtml(message), {
                status: 503,
                headers: {
                  "Content-Type": "text/html; charset=utf-8",
                  "Retry-After": "300",
                  "Cache-Control": "no-store",
                },
              })
              applySecurityHeaders(htmlResponse, pathname)
              return htmlResponse
            }
            return new NextResponse(
              JSON.stringify({
                error: "Service Unavailable",
                maintenance: true,
                message,
              }),
              {
                status: 503,
                headers: {
                  "Content-Type": "application/json",
                  "Retry-After": "300",
                  "Cache-Control": "no-store",
                },
              }
            )
          }
        }
      }
    } catch {
      // Redis failover - allow request
    }
  }

  // ==================== FIRST USER REDIRECT ====================
  // If no super-admin exists yet, send /login and / to /register.
  // Once one exists it can never revert, so an in-memory and Redis flag lets us skip
  // the self-fetch on every landing-page hit thereafter.
  if ((pathname === "/login" || pathname === "/") && !inMemoryFirstUserDone) {
    let firstUserResolved = false
    let isFirstUser = false

    if (redis) {
      try {
        const done = await redis.get<string>("system:first-user-done")
        if (done) {
          firstUserResolved = true
          isFirstUser = false
          inMemoryFirstUserDone = true
        }
      } catch {
        // fall through to the self-fetch
      }
    }

    if (!firstUserResolved) {
      try {
        const checkUrl = new URL("/api/auth/check-first-user", request.url).toString()
        const res = await fetch(checkUrl, { signal: AbortSignal.timeout(3000) })
        if (res.ok) {
          const data = await res.json()
          isFirstUser = !!data.isFirstUser
          if (!isFirstUser) {
            inMemoryFirstUserDone = true
            if (redis) {
              redis.set("system:first-user-done", "1").catch(() => {})
            }
          }
        }
      } catch {
        // Fail silently — let the page render normally
      }
    }

    if (isFirstUser) {
      return NextResponse.redirect(new URL("/register", request.url))
    }
  }


  // ==================== RATE LIMITING ====================
  // Apply rate limiting to all API routes with appropriate configs.
  // Track whether the global public API IP limit already ran so rewritten
  // public API aliases (api.*, /api/v1/*, {tenant}.*, custom domains) enforce
  // the exact same IP budget without double-counting canonical /api/public/* hits.
  let publicApiIpRateLimited = false
  if (pathname.startsWith("/api/public/")) {
    publicApiIpRateLimited = true
    const limited = await enforcePublicApiIpRateLimit(ip, request)
    if (limited) return limited
  }

  // B6 Fix: Rate limit auth endpoints (Brute-force protection for login attempts)
  if (pathname.startsWith("/api/auth/")) {
    // Only strictly rate-limit login credential submission (POST /api/auth/callback/credentials)
    const isLoginAttempt = request.method === "POST" && pathname.includes("/callback/credentials")

    if (!isLoopbackIp(ip)) {
      const config = isLoginAttempt ? RATE_LIMITS.auth : { limit: 300, windowSeconds: 60 }
      const rl = await rateLimit(`auth:${ip}${isLoginAttempt ? ":login" : ""}`, config)

      if (!rl.success) {
        return new NextResponse(
          JSON.stringify({
            error: "Too Many Requests",
            message: "Authentication rate limit exceeded. Please try again later.",
            resetAt: new Date(rl.resetAt).toISOString(),
          }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "X-RateLimit-Limit": rl.limit.toString(),
              "X-RateLimit-Remaining": rl.remaining.toString(),
              "X-RateLimit-Reset": rl.resetAt.toString(),
            },
          }
        )
      }
    }
  }

  // B6 Fix: Rate limit tenant management API (300 req/min per IP)
  if (pathname.startsWith("/api/tenant/")) {
    const rl = await rateLimit(`api:${ip}`, RATE_LIMITS.api)

    if (!rl.success) {
      return new NextResponse(
        JSON.stringify({
          error: "Too Many Requests",
          message: "API rate limit exceeded.",
          resetAt: new Date(rl.resetAt).toISOString(),
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "X-RateLimit-Limit": rl.limit.toString(),
            "X-RateLimit-Remaining": rl.remaining.toString(),
            "X-RateLimit-Reset": rl.resetAt.toString(),
          },
        }
      )
    }
  }


  // ==================== PLATFORM SUBDOMAIN & CUSTOM DOMAIN ROUTING ====================
  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || ROOT_DOMAIN).toLowerCase()
  const cleanHost = (host.split(":")[0] || "").toLowerCase()

  const hasAuthCookie = Boolean(
    request.cookies.get("next-auth.session-token") ||
    request.cookies.get("__Secure-next-auth.session-token")
  )

  let platformSubdomain: "api" | "cms" | "admin" | "developer" | null = null
  let dynamicSubdomain: string | null = null

  if (cleanHost === `api.${rootDomain}` || cleanHost === "api.localhost") {
    platformSubdomain = "api"
  } else if (cleanHost === `cms.${rootDomain}` || cleanHost === "cms.localhost") {
    platformSubdomain = "cms"
  } else if (cleanHost === `admin.${rootDomain}` || cleanHost === "admin.localhost") {
    platformSubdomain = "admin"
  } else if (cleanHost === `developer.${rootDomain}` || cleanHost === "developer.localhost") {
    // Alternate alias for the main SaCMS entry (landing, auth, pricing, dashboard).
    // The apex rootDomain itself already serves the same app normally (it falls
    // through to the default catch-all below), so this just keeps the alias working
    // instead of being read as a workspace named "developer".
    platformSubdomain = "developer"
  } else if (cleanHost.endsWith(`.${rootDomain}`) && cleanHost !== `www.${rootDomain}` && cleanHost !== rootDomain) {
    dynamicSubdomain = cleanHost.replace(`.${rootDomain}`, "")
  } else if (cleanHost.endsWith(".localhost") && cleanHost !== "localhost") {
    dynamicSubdomain = cleanHost.replace(".localhost", "")
  }

  // 1. Dedicated API Subdomain (api.sacms.cloud)
  if (platformSubdomain === "api") {
    // Static assets & internal Next.js paths
    if (
      pathname.startsWith("/_next/") ||
      pathname.startsWith("/favicon") ||
      pathname.startsWith("/robots") ||
      pathname.startsWith("/sitemap")
    ) {
      const response = NextResponse.next()
      applySecurityHeaders(response, pathname)
      return response
    }

    // Health check
    if (pathname === "/health" || pathname === "/api/health") {
      const rewriteUrl = request.nextUrl.clone()
      rewriteUrl.pathname = "/api/health"
      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, pathname)
      applyCorsHeaders(response, request)
      return response
    }

    // Interactive Docs on root or /docs
    if (pathname === "/" || pathname === "" || pathname === "/docs" || pathname === "/api-docs") {
      const rewriteUrl = request.nextUrl.clone()
      rewriteUrl.pathname = "/api-docs"
      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, pathname)
      applyCorsHeaders(response, request)
      response.headers.set("X-Subdomain-Portal", "api")
      return response
    }

    // Passthrough for standard API paths (/api/auth/..., /api/public/..., /api/tenant/...)
    if (pathname.startsWith("/api/")) {
      const response = NextResponse.next()
      applySecurityHeaders(response, pathname)
      response.headers.set("X-Subdomain-Portal", "api")
      if (pathname.startsWith("/api/public/")) {
        if (isMemberAuthRoute(pathname)) return response
        const blocked = await applyWorkspaceApiPolicy(response, request, pathname, ip)
        if (blocked) return blocked
        if (request.method === "OPTIONS") {
          return new NextResponse(null, { status: 204, headers: response.headers })
        }
      }
      return response
    }

    // Versioned Route (e.g., /v1/tenant/content/posts -> /api/public/tenant/content/posts)
    const vMatch = pathname.match(/^\/(v[12])\/([^/]+)\/(.+)$/)
    if (vMatch) {
      const ver = vMatch[1]
      const tenant = vMatch[2]
      const rest = vMatch[3].replace(/^single-types(\/|$)/, "single$1")
      if (!publicApiIpRateLimited) {
        const limited = await enforcePublicApiIpRateLimit(ip, request)
        if (limited) return limited
      }
      const rewriteUrl = request.nextUrl.clone()
      rewriteUrl.pathname = `/api/public/${tenant}/${rest}`
      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, pathname)
      response.headers.set("X-API-Version", ver)
      response.headers.set("X-Subdomain-Portal", "api")
      if (!isMemberAuthRoute(rewriteUrl.pathname)) {
        const blocked = await applyWorkspaceApiPolicy(response, request, rewriteUrl.pathname, ip)
        if (blocked) return blocked
        if (request.method === "OPTIONS") {
          return new NextResponse(null, { status: 204, headers: response.headers })
        }
      }
      return response
    }

    // Direct Tenant REST API (e.g. api.sacms.cloud/delvia/content/posts -> /api/public/delvia/content/posts)
    const tenantContentMatch = pathname.match(/^\/([^/]+)\/(content|single-types|single|graphql|brand|openapi\.json)(\/.*)?$/)
    if (tenantContentMatch) {
      const tenant = tenantContentMatch[1]
      const action = tenantContentMatch[2]
      const rest = tenantContentMatch[3] || ""
      if (!publicApiIpRateLimited) {
        const limited = await enforcePublicApiIpRateLimit(ip, request)
        if (limited) return limited
      }
      const rewriteUrl = request.nextUrl.clone()
      if (action === "single-types" || action === "single") {
        rewriteUrl.pathname = `/api/public/${tenant}/single${rest}`
      } else {
        rewriteUrl.pathname = `/api/public/${tenant}/${action}${rest}`
      }
      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, pathname)
      const blocked = await applyWorkspaceApiPolicy(response, request, rewriteUrl.pathname, ip)
      if (blocked) return blocked
      response.headers.set("X-Subdomain-Portal", "api")
      if (request.method === "OPTIONS") {
        return new NextResponse(null, { status: 204, headers: response.headers })
      }
      return response
    }

    // Fallback pass-through (no wildcard/credentialed CORS on non-public paths)
    const response = NextResponse.next()
    applySecurityHeaders(response, pathname)
    response.headers.set("X-Subdomain-Portal", "api")
    return response
  }

  // 2. Dedicated CMS Subdomain (cms.sacms.cloud)
  if (platformSubdomain === "cms") {
    const legacyAuthRedirect = redirectLegacyAuthPath(request, pathname)
    if (legacyAuthRedirect) return legacyAuthRedirect

    // Static assets & Auth
    if (
      pathname.startsWith("/_next/") ||
      pathname.startsWith("/favicon") ||
      pathname.startsWith("/robots") ||
      pathname.startsWith("/sitemap") ||
      pathname.startsWith("/api/auth") ||
      pathname.startsWith("/login") ||
      pathname.startsWith("/register") ||
      pathname.startsWith("/forgot-password") ||
      pathname.startsWith("/reset-password")
    ) {
      const response = NextResponse.next()
      applySecurityHeaders(response, pathname)
      return response
    }

    // Root CMS access -> workspace selector (if authenticated) or login (if unauthenticated)
    if (pathname === "/" || pathname === "") {
      const rewriteUrl = request.nextUrl.clone()
      rewriteUrl.pathname = hasAuthCookie ? "/dashboard" : "/login"
      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, rewriteUrl.pathname)
      response.headers.set("X-Subdomain-Portal", "cms")
      return response
    }

    // Passthrough if already dashboard path
    if (pathname === "/dashboard" || pathname.startsWith("/dashboard/") || pathname.startsWith("/api/")) {
      const response = NextResponse.next()
      applySecurityHeaders(response, pathname)
      if (pathname.startsWith("/api/public/") && !isMemberAuthRoute(pathname)) {
        const blocked = await applyWorkspaceApiPolicy(response, request, pathname, ip)
        if (blocked) return blocked
        if (request.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: response.headers })
      }
      response.headers.set("X-Subdomain-Portal", "cms")
      return response
    }

    // Map cms.sacms.cloud/tenant/content/... -> /dashboard/tenant/cms/content/...
    const cmsMatch = pathname.match(/^\/([^/]+)(.*)$/)
    if (cmsMatch) {
      const tenant = cmsMatch[1]
      const rest = cmsMatch[2] || ""
      const rewriteUrl = request.nextUrl.clone()

      if (rest.startsWith("/cms")) {
        rewriteUrl.pathname = `/dashboard/${tenant}${rest}`
      } else if (rest.startsWith("/content")) {
        rewriteUrl.pathname = `/dashboard/${tenant}/cms${rest}`
      } else if (rest.startsWith("/single-types") || rest.startsWith("/media") || rest.startsWith("/graphql")) {
        rewriteUrl.pathname = `/dashboard/${tenant}/cms${rest}`
      } else if (rest === "" || rest === "/") {
        rewriteUrl.pathname = `/dashboard/${tenant}/cms`
      } else {
        // Fallback to dashboard route group
        rewriteUrl.pathname = `/dashboard/${tenant}${rest}`
      }

      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, rewriteUrl.pathname)
      response.headers.set("X-Subdomain-Portal", "cms")
      return response
    }
  }

  // 3. Dedicated Admin Subdomain (admin.sacms.cloud)
  if (platformSubdomain === "admin") {
    const legacyAuthRedirect = redirectLegacyAuthPath(request, pathname)
    if (legacyAuthRedirect) return legacyAuthRedirect

    // Static assets & Auth
    if (
      pathname.startsWith("/_next/") ||
      pathname.startsWith("/favicon") ||
      pathname.startsWith("/robots") ||
      pathname.startsWith("/sitemap") ||
      pathname.startsWith("/api/auth") ||
      pathname.startsWith("/login") ||
      pathname.startsWith("/register") ||
      pathname.startsWith("/forgot-password") ||
      pathname.startsWith("/reset-password")
    ) {
      const response = NextResponse.next()
      applySecurityHeaders(response, pathname)
      return response
    }

    // Superadmin route passthrough
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      const response = NextResponse.next()
      applySecurityHeaders(response, pathname)
      response.headers.set("X-Subdomain-Portal", "admin")
      return response
    }

    // Root admin access -> workspace hub (if authenticated) or login (if unauthenticated)
    if (pathname === "/" || pathname === "") {
      const rewriteUrl = request.nextUrl.clone()
      rewriteUrl.pathname = hasAuthCookie ? "/dashboard" : "/login"
      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, rewriteUrl.pathname)
      response.headers.set("X-Subdomain-Portal", "admin")
      return response
    }

    // Already dashboard or API path
    if (pathname === "/dashboard" || pathname.startsWith("/dashboard/") || pathname.startsWith("/api/")) {
      const response = NextResponse.next()
      applySecurityHeaders(response, pathname)
      if (pathname.startsWith("/api/public/") && !isMemberAuthRoute(pathname)) {
        const blocked = await applyWorkspaceApiPolicy(response, request, pathname, ip)
        if (blocked) return blocked
        if (request.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: response.headers })
      }
      response.headers.set("X-Subdomain-Portal", "admin")
      return response
    }

    // Map admin.sacms.cloud/tenant/... -> /dashboard/tenant/...
    const adminMatch = pathname.match(/^\/([^/]+)(.*)$/)
    if (adminMatch) {
      const tenant = adminMatch[1]
      const rest = adminMatch[2] || ""
      const rewriteUrl = request.nextUrl.clone()
      rewriteUrl.pathname = `/dashboard/${tenant}${rest}`
      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, rewriteUrl.pathname)
      response.headers.set("X-Subdomain-Portal", "admin")
      return response
    }
  }

  // 4. Dynamic Owner / Workspace Subdomain Routing (*.sacms.cloud)
  if (dynamicSubdomain) {
    const legacyAuthRedirect = redirectLegacyAuthPath(request, pathname)
    if (legacyAuthRedirect) return legacyAuthRedirect

    // Static assets & NextAuth internals — plain passthrough.
    if (
      pathname.startsWith("/_next/") ||
      pathname.startsWith("/favicon") ||
      pathname.startsWith("/robots") ||
      pathname.startsWith("/sitemap") ||
      pathname.startsWith("/api/auth")
    ) {
      const response = NextResponse.next()
      applySecurityHeaders(response, pathname)
      return response
    }

    // A. Owner Account Subdomain (e.g. u8f9c1d2e3b4a5f6.sacms.cloud) — generated
    // as "u" + 14+ lowercase hex chars (see src/actions/auth.ts). Require hex so
    // real tenant slugs starting with "u" (e.g. universitas-papua, umkm-kopi)
    // route as workspaces instead of 404ing on /owner/*.
    const isOwnerFormat = /^u[0-9a-f]{12,}$/.test(dynamicSubdomain)

    // Auth pages: inject ?ws=<tenant> so the white-label branding (logo/
    // favicon/name — see /api/public/[tenant]/brand, read by
    // src/app/login/page.tsx) shows up here too, same as a custom domain
    // already gets below. Without this, visiting a tenant's own
    // {slug}.sacms.cloud/login silently showed the generic, unbranded
    // login — confirmed live.
    const DYNAMIC_SUBDOMAIN_AUTH_PAGES = ["/login", "/register", "/forgot-password", "/reset-password"]
    if (!isOwnerFormat && DYNAMIC_SUBDOMAIN_AUTH_PAGES.includes(pathname)) {
      const authRewriteUrl = request.nextUrl.clone()
      if (!authRewriteUrl.searchParams.has("ws")) {
        authRewriteUrl.searchParams.set("ws", dynamicSubdomain)
      }
      const response = NextResponse.rewrite(authRewriteUrl)
      applySecurityHeaders(response, pathname)
      response.headers.set("X-Subdomain-Portal", "workspace")
      response.headers.set("X-Tenant-Slug", dynamicSubdomain)
      return response
    }

    if (isOwnerFormat) {
      const rewriteUrl = request.nextUrl.clone()
      if (!hasAuthCookie) {
        rewriteUrl.pathname = "/login"
      } else {
        rewriteUrl.pathname = `/owner/${dynamicSubdomain}${pathname === "/" ? "" : pathname}`
      }
      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, rewriteUrl.pathname)
      response.headers.set("X-Subdomain-Portal", "owner")
      response.headers.set("X-Owner-Slug", dynamicSubdomain)
      return response
    }

    // B. Direct Workspace Subdomain (e.g. klinik-intan.sacms.cloud)
    const rewriteUrl = request.nextUrl.clone()

    if (pathname === "/" || pathname === "") {
      rewriteUrl.pathname = `/dashboard/${dynamicSubdomain}/cms`
    } else if (pathname.startsWith("/admin")) {
      // /admin -> Workspace Settings & Schemas
      rewriteUrl.pathname = `/dashboard/${dynamicSubdomain}${pathname.replace(/^\/admin/, "")}`
    } else if (pathname.startsWith("/content")) {
      // /content/posts -> /dashboard/[slug]/cms/content/posts
      rewriteUrl.pathname = `/dashboard/${dynamicSubdomain}/cms${pathname}`
    } else if (pathname.startsWith("/media") || pathname.startsWith("/single-types")) {
      rewriteUrl.pathname = `/dashboard/${dynamicSubdomain}/cms${pathname}`
    } else if (pathname.startsWith("/api/") && isInternalApiPath(pathname)) {
      rewriteUrl.pathname = pathname
    } else if (pathname.startsWith("/api/")) {
      const rest = pathname.replace(/^\/api/, "").replace(/^\/single-types(\/|$)/, "/single$1")
      rewriteUrl.pathname = `/api/public/${dynamicSubdomain}${rest}`
    } else if (pathname === "/graphql") {
      rewriteUrl.pathname = `/api/public/${dynamicSubdomain}/graphql`
    } else if (pathname.startsWith("/cms")) {
      rewriteUrl.pathname = `/dashboard/${dynamicSubdomain}${pathname}`
    } else if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
      // This subdomain is bound to exactly one tenant — the bare
      // multi-workspace picker (and any OTHER tenant's dashboard path)
      // must never render here. Bounce straight back to this subdomain's
      // own tenant, server-side, before any page component runs. Fixes a
      // real bug: deleting the tenant id from the URL briefly flashed the
      // generic workspace list before it client-redirected back to cms.
      const pathTenant = pathname.split("/")[2] || null
      if (pathTenant !== dynamicSubdomain) {
        const target = request.nextUrl.clone()
        target.pathname = `/dashboard/${dynamicSubdomain}/cms`
        const response = NextResponse.redirect(target)
        applySecurityHeaders(response, target.pathname)
        response.headers.set("X-Subdomain-Portal", "workspace")
        response.headers.set("X-Tenant-Slug", dynamicSubdomain)
        return response
      }
      rewriteUrl.pathname = pathname
    } else {
      // Default: CMS route group
      rewriteUrl.pathname = `/dashboard/${dynamicSubdomain}/cms${pathname}`
    }

    if (rewriteUrl.pathname.startsWith("/api/public/") && !publicApiIpRateLimited) {
      const limited = await enforcePublicApiIpRateLimit(ip, request)
      if (limited) return limited
    }

    const response = NextResponse.rewrite(rewriteUrl)
    applySecurityHeaders(response, rewriteUrl.pathname)
    response.headers.set("X-Subdomain-Portal", "workspace")
    response.headers.set("X-Tenant-Slug", dynamicSubdomain)
    if (rewriteUrl.pathname.startsWith("/api/public/") && !isMemberAuthRoute(rewriteUrl.pathname)) {
      const blocked = await applyWorkspaceApiPolicy(response, request, rewriteUrl.pathname, ip)
      if (blocked) return blocked
      if (request.method === "OPTIONS") {
        return new NextResponse(null, { status: 204, headers: response.headers })
      }
    }
    return response
  }

  // ==================== CUSTOM DOMAIN ROUTING ====================
  let tenantSlug: string | null = null
  let tenantId: string | null = null
  let domainTarget: string = "cms"
  let version = "v1"

  if (cleanHost && cleanHost !== APP_HOST && platformSubdomain !== "developer" && !cleanHost.includes("localhost")) {
    if (redis) {
      // The Upstash REST client auto-deserializes a JSON-parseable stored
      // value, so this can come back as the already-parsed
      // {slug, target} object, not the raw string the <string> generic
      // implies. JSON.parse(anObject) doesn't throw — it stringifies the
      // object to "[object Object]" first (JSON.parse calls ToString on
      // its argument) and THEN fails to parse that, so the old code's
      // catch block ran and set tenantSlug to the raw object itself,
      // which later stringified as literally "[object Object]" in every
      // path/URL it was interpolated into (confirmed live via a redirect
      // whose address bar showed /dashboard/[object%20Object]/cms).
      const rawValue = await redis.get<unknown>(`domain:${cleanHost}`)
      if (rawValue && typeof rawValue === "object") {
        const parsed = rawValue as { slug?: string; id?: string; target?: string }
        tenantSlug = parsed.slug || null
        tenantId = parsed.id || null
        domainTarget = parsed.target || "cms"
      } else if (typeof rawValue === "string") {
        try {
          const parsed = JSON.parse(rawValue)
          tenantSlug = parsed.slug || null
          tenantId = parsed.id || null
          domainTarget = parsed.target || "cms"
        } catch {
          // Legacy plain string value
          tenantSlug = rawValue
          domainTarget = "cms"
        }
      }
    }

    if (tenantSlug) {
      // Self-heal a cache entry written before the 2026-11-12 fix (slug
      // only, no id) — resolve the tenant's real id once and persist it
      // back into the cache, instead of requiring every already-registered
      // domain to be manually re-verified just to pick up that fix. Costs
      // one extra DB lookup only on a stale entry's first request after
      // this deploy; every request after that (including this one) has
      // `id` from the cache directly and skips this entirely.
      if (!tenantId) {
        let resolvedTenant: { id: string } | null = null
        try {
          resolvedTenant = await db.tenant.findFirst({ where: { slug: tenantSlug }, select: { id: true } })
        } catch {
          resolvedTenant = null
        }
        if (resolvedTenant?.id) {
          tenantId = resolvedTenant.id
          if (redis) {
            redis
              .set(`domain:${cleanHost}`, JSON.stringify({ slug: tenantSlug, id: tenantId, target: domainTarget }))
              .catch(() => {})
          }
        }
      }

      // ---- Apex custom domain (e.g. bangparjo.shop, no subdomain label) ->
      // the tenant's deployed frontend website (Infrastruktur > Hosting),
      // not the CMS/Workspace portal. A SUBDOMAIN of a registered domain
      // (e.g. admin.bangparjo.shop, portal.bangparjo.shop) keeps the
      // existing cms/workspace behavior below — that distinction is what the
      // user actually asked for: apex = frontend, subdomain = dashboard.
      // Falls through to the normal cms/workspace routing below if the
      // tenant hasn't deployed a frontend yet, so an apex domain registered
      // before any deploy doesn't dead-end.
      if (parseDomainInfo(cleanHost).isApex) {
        const frontendCacheKey = `domain-frontend:${tenantId || tenantSlug}`
        let vercelDeploymentUrl: string | null | undefined = undefined

        if (redis) {
          try {
            const cached = await redis.get<string>(frontendCacheKey)
            if (typeof cached === "string") {
              vercelDeploymentUrl = cached === "__none__" ? null : cached
            }
          } catch {
            // Redis failover — fall through to DB lookup
          }
        }

        if (vercelDeploymentUrl === undefined) {
          try {
            const tenantRecord = await db.tenant.findFirst({
              where: { OR: [{ id: tenantSlug }, { slug: tenantSlug }] },
              select: { vercelDeploymentUrl: true },
            })
            vercelDeploymentUrl = tenantRecord?.vercelDeploymentUrl || null
            if (redis) {
              redis.set(frontendCacheKey, vercelDeploymentUrl || "__none__", { ex: 60 }).catch(() => {})
            }
          } catch {
            vercelDeploymentUrl = null
          }
        }

        if (vercelDeploymentUrl) {
          const frontendOrigin = vercelDeploymentUrl.startsWith("http")
            ? vercelDeploymentUrl
            : `https://${vercelDeploymentUrl}`
          try {
            const proxyUrl = new URL(frontendOrigin)
            const proxyHost = proxyUrl.hostname.toLowerCase()
            const isTrustedVercelHost =
              proxyUrl.protocol === "https:" &&
              (proxyHost.endsWith(".vercel.app") ||
                proxyHost.endsWith(".sacms.app") ||
                proxyHost.endsWith(`.sites.${rootDomain}`))
            if (isTrustedVercelHost) {
              proxyUrl.pathname = pathname
              proxyUrl.search = request.nextUrl.search
              const response = NextResponse.rewrite(proxyUrl)
              applySecurityHeaders(response, pathname)
              response.headers.set("X-Tenant-Domain", cleanHost)
              response.headers.set("X-Domain-Target", "frontend")
              return response
            }
          } catch {
            // Invalid vercelDeploymentUrl — fall through to normal portal routing
          }
        }
      }

      // ---- Legacy auth URLs on custom portal domains (only after apex frontend proxy) ----
      const customLegacyAuthRedirect = redirectLegacyAuthPath(request, pathname)
      if (customLegacyAuthRedirect) return customLegacyAuthRedirect

      // ---- API passthrough: rewrite unrecognized /api/* shortcuts
      // (content/single/brand/users/... — what a tenant's OWN public
      // frontend might call via a relative path) to the public content
      // API. EXCEPT any recognized internal app namespace (/api/auth,
      // /api/tenant, /api/admin, etc. — see isInternalApiPath), which must
      // behave exactly like the main platform domain. ----
      if ((pathname.startsWith("/api/") && !isInternalApiPath(pathname)) || pathname.startsWith("/graphql")) {
        let restPath = pathname.replace(/^\/api/, "")
        const vMatch = restPath.match(/^\/(v[12])\/(.+)$/)
        if (vMatch) {
          version = vMatch[1]
          restPath = `/${vMatch[2]}`
        }
        restPath = restPath.replace(/^\/single-types(\/|$)/, "/single$1")
        if (!publicApiIpRateLimited) {
          const limited = await enforcePublicApiIpRateLimit(ip, request)
          if (limited) return limited
        }
        const rewriteUrl = request.nextUrl.clone()
        rewriteUrl.pathname = `/api/public/${tenantSlug}${restPath}`
        const response = NextResponse.rewrite(rewriteUrl)
        applySecurityHeaders(response, pathname)
        response.headers.set("X-API-Version", version)
        response.headers.set("X-Tenant-Domain", cleanHost)
        if (!isMemberAuthRoute(rewriteUrl.pathname)) {
          const blocked = await applyWorkspaceApiPolicy(response, request, rewriteUrl.pathname, ip)
          if (blocked) return blocked
          if (request.method === "OPTIONS") {
            return new NextResponse(null, { status: 204, headers: response.headers })
          }
        }
        return response
      }

      // ---- Static/Next.js internals & internal app API namespaces: pass
      // through unchanged (see isInternalApiPath above) ----
      if (
        pathname.startsWith("/_next/") ||
        pathname.startsWith("/favicon") ||
        pathname.startsWith("/robots") ||
        pathname.startsWith("/sitemap") ||
        (pathname.startsWith("/api/") && isInternalApiPath(pathname))
      ) {
        const response = NextResponse.next()
        applySecurityHeaders(response, pathname)
        response.headers.set("X-Tenant-Domain", cleanHost)
        if (pathname.startsWith("/api/public/") && !isMemberAuthRoute(pathname)) {
          const blocked = await applyWorkspaceApiPolicy(response, request, pathname, ip)
          if (blocked) return blocked
          if (request.method === "OPTIONS") {
            return new NextResponse(null, { status: 204, headers: response.headers })
          }
        }
        return response
      }

      // ---- Portal routing: redirect root "/" based on domain target ----
      if (pathname === "/" || pathname === "") {
        const rewriteUrl = request.nextUrl.clone()
        switch (domainTarget) {
          case "workspace":
            rewriteUrl.pathname = `/dashboard/${tenantSlug}`
            break
          case "api":
            rewriteUrl.pathname = `/api/public/${tenantSlug}/content`
            break
          case "cms":
          default:
            rewriteUrl.pathname = `/dashboard/${tenantSlug}/cms`
            break
        }
        if (domainTarget === "api" && !publicApiIpRateLimited) {
          const limited = await enforcePublicApiIpRateLimit(ip, request)
          if (limited) return limited
        }
        const response = NextResponse.rewrite(rewriteUrl)
        applySecurityHeaders(response, rewriteUrl.pathname)
        response.headers.set("X-Tenant-Domain", cleanHost)
        response.headers.set("X-Domain-Target", domainTarget)
        if (domainTarget === "api") {
          const blocked = await applyWorkspaceApiPolicy(response, request, rewriteUrl.pathname, ip)
          if (blocked) return blocked
          if (request.method === "OPTIONS") {
            return new NextResponse(null, { status: 204, headers: response.headers })
          }
        }
        return response
      }

      // ---- Auth pages: inject ?ws=<tenant> so the white-label branding
      // (logo/favicon/name — see /api/public/[tenant]/brand, read by
      // src/app/login/page.tsx) shows up automatically on the tenant's own
      // custom domain, without a visitor ever needing to know or type the
      // tenant's raw id/slug themselves. ----
      const AUTH_PAGES = ["/login", "/register", "/forgot-password", "/reset-password"]
      if (AUTH_PAGES.includes(pathname)) {
        const authRewriteUrl = request.nextUrl.clone()
        if (!authRewriteUrl.searchParams.has("ws")) {
          authRewriteUrl.searchParams.set("ws", tenantSlug)
        }
        const response = NextResponse.rewrite(authRewriteUrl)
        applySecurityHeaders(response, pathname)
        response.headers.set("X-Tenant-Domain", cleanHost)
        response.headers.set("X-Domain-Target", domainTarget)
        return response
      }

      // ---- For all other paths under a custom domain, rewrite transparently ----
      const rewriteUrl = request.nextUrl.clone()
      if (pathname.startsWith("/cms")) {
        rewriteUrl.pathname = `/dashboard/${tenantSlug}${pathname}`
      } else if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
        // A custom domain is bound to exactly one tenant — the bare
        // multi-workspace picker (and any OTHER tenant's dashboard path)
        // must never render here. Bounce straight back to this domain's
        // own tenant, server-side, before any page component runs. Fixes
        // a real bug: deleting the tenant id from the URL briefly flashed
        // the generic workspace list before it client-redirected to cms.
        //
        // Must accept EITHER the tenant's slug OR its raw id: the
        // dashboard's own sidebar/CMS navigation always links by id (e.g.
        // /dashboard/<id>/cms/media), never by slug, while this cache entry
        // is keyed by slug (see white-label/domain/route.ts). Comparing
        // against slug alone treated every single in-app navigation click
        // as "wrong tenant" and redirected it straight back to the bare
        // /cms root, dropping whatever sub-page (Media, Content, ...) was
        // actually requested — confirmed live on a verified custom domain.
        const pathTenant = pathname.split("/")[2] || null
        const pathTenantMatches = pathTenant === tenantSlug || (tenantId !== null && pathTenant === tenantId)
        if (!pathTenantMatches) {
          const target = request.nextUrl.clone()
          switch (domainTarget) {
            case "workspace":
              target.pathname = `/dashboard/${tenantSlug}`
              break
            case "api":
              target.pathname = `/api/public/${tenantSlug}/content`
              break
            case "cms":
            default:
              target.pathname = `/dashboard/${tenantSlug}/cms`
              break
          }
          const response = NextResponse.redirect(target)
          applySecurityHeaders(response, target.pathname)
          response.headers.set("X-Tenant-Domain", cleanHost)
          return response
        }
        rewriteUrl.pathname = pathname
      } else {
        const response = NextResponse.next()
        applySecurityHeaders(response, pathname)
        response.headers.set("X-Tenant-Domain", cleanHost)
        response.headers.set("X-Domain-Target", domainTarget)
        return response
      }

      const response = NextResponse.rewrite(rewriteUrl)
      applySecurityHeaders(response, rewriteUrl.pathname)
      response.headers.set("X-API-Version", version)
      response.headers.set("X-Tenant-Domain", cleanHost)
      response.headers.set("X-Domain-Target", domainTarget)
      return response
    }
  }

  // ==================== LEGACY URL REDIRECTS (MAIN PLATFORM / DEVELOPER ALIAS) ====================
  // The /developer + /cms + /auth route split was live only briefly before
  // being reverted back to /dashboard — this catches anyone who bookmarked
  // a link during that window and sends them to the current path instead
  // of a 404.
  const mainLegacyAuthRedirect = redirectLegacyAuthPath(request, pathname)
  if (mainLegacyAuthRedirect) return mainLegacyAuthRedirect

  const legacyDeveloperMatch = pathname.match(/^\/developer\/([^/]+)((?:\/.*)?)$/)
  if (legacyDeveloperMatch) {
    const [, legacyTenant, legacyRest = ""] = legacyDeveloperMatch
    const redirectUrl = request.nextUrl.clone()
    redirectUrl.pathname = legacyRest.startsWith("/tools")
      ? `/dashboard/${legacyTenant}/developer${legacyRest.replace(/^\/tools/, "")}`
      : `/dashboard/${legacyTenant}${legacyRest}`
    return NextResponse.redirect(redirectUrl, 308)
  }

  const legacyCmsMatch = pathname.match(/^\/cms\/([^/]+)((?:\/.*)?)$/)
  if (legacyCmsMatch) {
    const [, legacyTenant, legacyRest = ""] = legacyCmsMatch
    const redirectUrl = request.nextUrl.clone()
    redirectUrl.pathname = `/dashboard/${legacyTenant}/cms${legacyRest}`
    return NextResponse.redirect(redirectUrl, 308)
  }

  // ==================== API VERSIONING (APP_HOST) ====================
  const versionMatch = pathname.match(/^\/api\/(v[12])\/(.+)$/)
  if (versionMatch) {
    version = versionMatch[1]
    const rest = versionMatch[2].replace(/^([^/]+)\/single-types(\/|$)/, "$1/single$2")
    if (!publicApiIpRateLimited) {
      const limited = await enforcePublicApiIpRateLimit(ip, request)
      if (limited) return limited
    }
    const rewriteUrl = request.nextUrl.clone()
    rewriteUrl.pathname = `/api/public/${rest}`

    const response = NextResponse.rewrite(rewriteUrl)
    applySecurityHeaders(response, pathname)
    response.headers.set("X-API-Version", version)
    if (!isMemberAuthRoute(rewriteUrl.pathname)) {
      const blocked = await applyWorkspaceApiPolicy(response, request, rewriteUrl.pathname, ip)
      if (blocked) return blocked
      if (request.method === "OPTIONS") {
        return new NextResponse(null, { status: 204, headers: response.headers })
      }
    }
    return response
  }

  const response = NextResponse.next()
  applySecurityHeaders(response, pathname)

  // CORS for public API routes (member auth routes enforce their own allowedAuthOrigins CORS)
  if (pathname.startsWith("/api/public/") && !isMemberAuthRoute(pathname)) {
    const blocked = await applyWorkspaceApiPolicy(response, request, pathname, ip)
    if (blocked) return blocked

    if (request.method === "OPTIONS") {
      return new NextResponse(null, { status: 204, headers: response.headers })
    }
  }

  return response
}

function applySecurityHeaders(response: NextResponse, pathname?: string) {
  response.headers.set("X-Content-Type-Options", "nosniff")

  // Never weaken clickjacking protection for authenticated portal routes
  // (`/dashboard/*`, `/admin/*`, `/owner/*`) or API routes — even if a tenant
  // creates a content type named `preview` or `frontend`. Only allow cross-origin
  // embedding for public frontend sandboxes.
  const isAuthenticatedPortalRoute = Boolean(
    pathname && (
      pathname === "/dashboard" ||
      pathname.startsWith("/dashboard/") ||
      pathname === "/admin" ||
      pathname.startsWith("/admin/") ||
      pathname === "/owner" ||
      pathname.startsWith("/owner/") ||
      pathname.startsWith("/api/")
    ),
  )
  const isStrictNoFrame = Boolean(
    pathname && (
      pathname.startsWith("/oauth/authorize") ||
      pathname.startsWith("/auth/") ||
      pathname === "/login" ||
      pathname === "/register" ||
      pathname === "/forgot-password" ||
      pathname === "/reset-password"
    ),
  )
  const isPreview = Boolean(
    pathname && !isAuthenticatedPortalRoute && !isStrictNoFrame && (pathname.includes("/preview") || pathname.includes("/frontend")),
  )

  if (isPreview) {
    response.headers.delete("X-Frame-Options")
  } else if (isStrictNoFrame) {
    response.headers.set("X-Frame-Options", "DENY")
  } else {
    response.headers.set("X-Frame-Options", "SAMEORIGIN")
  }

  response.headers.set("X-XSS-Protection", "1; mode=block")
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin")
  response.headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains; preload"
  )
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

  const isDev = process.env.NODE_ENV !== "production"

  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self' 'unsafe-inline' https:",
      `script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval' " : ""}https://app.midtrans.com https://app.sandbox.midtrans.com https://cdn.jsdelivr.net https://unpkg.com https://cdn.tailwindcss.com https://esm.sh`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net https://unpkg.com https://cdn.tailwindcss.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "media-src 'self' https:",
      "connect-src 'self' https: wss:",
      "frame-src 'self' data: blob: https:",
      isStrictNoFrame
        ? "frame-ancestors 'none'"
        : isPreview
          ? "frame-ancestors *"
          : "frame-ancestors 'self'",
      "object-src 'none'",
      "base-uri 'self'",
    ].join("; ")
  )
}

// `origin.includes(rootDomain)` used to match the whole origin string as a
// substring, so e.g. "https://sacms.cloud.attacker.com" or
// "https://not-localhost-evil.com".includes("localhost") would both pass
// and get Access-Control-Allow-Credentials:true. Parse the real hostname
// and require an exact match or a proper dot-bounded subdomain instead.
function isMemberAuthRoute(pathname: string): boolean {
  return /^\/api\/public\/[^/]+\/(auth|users)(\/|$)/.test(pathname)
}

function isAllowedCorsOrigin(origin: string, rootDomain: string): boolean {
  let hostname: string
  try {
    hostname = new URL(origin).hostname.toLowerCase()
  } catch {
    return false
  }
  // Never grant credentialed CORS to untrusted preview or tenant-deployed site subdomains
  if (
    hostname === `preview.${rootDomain}` ||
    hostname.endsWith(`.preview.${rootDomain}`) ||
    hostname === `sites.${rootDomain}` ||
    hostname.endsWith(`.sites.${rootDomain}`)
  ) {
    return false
  }
  if (hostname === rootDomain || hostname.endsWith(`.${rootDomain}`)) return true
  if (process.env.NODE_ENV !== "production" && (hostname === "localhost" || hostname === "127.0.0.1")) {
    return true
  }
  return false
}

function applyCorsHeaders(response: NextResponse, request?: NextRequest) {
  const origin = request?.headers.get("origin")
  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "sacms.cloud").toLowerCase()

  if (origin && isAllowedCorsOrigin(origin, rootDomain)) {
    response.headers.set("Access-Control-Allow-Origin", origin)
    response.headers.set("Access-Control-Allow-Credentials", "true")
    response.headers.append("Vary", "Origin")
  } else {
    response.headers.set("Access-Control-Allow-Origin", "*")
  }

  response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS, PATCH")
  response.headers.set(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, x-api-key, X-API-Key, X-Tenant-Domain, X-API-Version"
  )
}

async function applyWorkspaceApiPolicy(
  response: NextResponse,
  request: NextRequest,
  canonicalPath: string,
  ip: string,
) {
  // Member auth endpoints enforce their own per-tenant `allowedAuthOrigins`
  // CORS and rate limits — never override them with wildcard/platform CORS
  // (whether reached via /api/public, /api/v1, or cms./admin. subdomains).
  if (isMemberAuthRoute(canonicalPath)) return null

  let policy: Awaited<ReturnType<typeof resolveWorkspaceApiPolicy>>
  try {
    policy = await resolveWorkspaceApiPolicy(canonicalPath)
  } catch (error) {
    if (error instanceof URIError) return NextResponse.json({ error: "Invalid workspace address" }, { status: 400 })
    console.error("[proxy] Failed to resolve workspace API policy:", error)
    return NextResponse.json({ error: "Workspace API temporarily unavailable" }, { status: 503 })
  }

  applyCorsHeaders(response, request)
  const origin = request.headers.get("origin")
  if (policy && (policy.origins.length > 0 || policy.invalidCors)) {
    response.headers.append("Vary", "Origin")
    response.headers.delete("Access-Control-Allow-Origin")
    response.headers.delete("Access-Control-Allow-Credentials")

    if (origin) {
      const sameOrigin = origin === request.nextUrl.origin
      if (!sameOrigin && !policy.origins.includes(origin)) {
        return NextResponse.json({ error: "Origin is not allowed by this workspace" }, { status: 403 })
      }
      response.headers.set("Access-Control-Allow-Origin", origin)
      const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "sacms.cloud").toLowerCase()
      if (sameOrigin || isAllowedCorsOrigin(origin, rootDomain)) {
        response.headers.set("Access-Control-Allow-Credentials", "true")
      }
    }
  }

  if (!policy?.rateLimiting || request.method === "OPTIONS") return null

  const epochSeconds = Math.floor(Date.now() / 1000)
  const windows = [
    { limit: policy.burstLimit, windowSeconds: 1 },
    { limit: policy.requestsPerMinute, windowSeconds: 60 },
  ]
  for (const window of windows) {
    const slot = Math.floor(epochSeconds / window.windowSeconds)
    const key = `workspace-public:${policy.tenantId}:${ip}:${window.windowSeconds}:${slot}`
    const result = await rateLimit(key, window)
    if (!result.success) {
      const blocked = NextResponse.json({ error: "Workspace API rate limit exceeded" }, {
        status: 429,
        headers: { "Retry-After": String((slot + 1) * window.windowSeconds - epochSeconds) },
      })
      for (const name of ["Access-Control-Allow-Origin", "Access-Control-Allow-Credentials", "Vary"]) {
        const value = response.headers.get(name)
        if (value) blocked.headers.set(name, value)
      }
      return blocked
    }
  }
  return null
}

export const config = {
  matcher: [
    { source: "/:path*", has: [{ type: "host", value: ".*\\.preview\\.sacms\\.cloud" }] },
    // Always run proxy on API routes — even if a path segment ends in a static extension (.js, .png, etc.)
    "/api/:path*",
    // Match all pages; skip Next internals and common static assets
    // (a defence-in-depth match for isSkippablePath()).
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:ico|png|jpg|jpeg|gif|svg|webp|avif|woff2?|ttf|otf|eot|css|js|map|webmanifest)$).*)",
  ],
}
