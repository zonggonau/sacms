import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/database"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"

/**
 * Custom Domain Proxy — /api/domain/[...path]
 *
 * Intercepts requests arriving on verified custom domains.
 * Resolves the tenant from the domain, then re-routes to the
 * appropriate public API endpoint.
 *
 * Custom domain routing:
 *   /content/{contentType}          → /api/public/{tenant}/content/{contentType}
 *   /single/{singleType}            → /api/public/{tenant}/single/{singleType}
 *   /graphql                        → /api/public/{tenant}/graphql
 *   /brand                          → /api/public/{tenant}/brand
 *   /content/{contentType}/{id}     → /api/public/{tenant}/content/{contentType}/{id}
 */

type Context = { params: Promise<{ path: string[] }> }

const ALLOWED_PUBLIC_PREFIXES = new Set([
  "content",
  "single",
  "graphql",
  "brand",
  "openapi.json",
  "auth",
  "users",
])

async function handler(request: NextRequest, context: Context) {
  const { path: pathSegments } = await context.params
  if (!pathSegments || pathSegments.length === 0) {
    return NextResponse.json({ error: "Path is required" }, { status: 400 })
  }

  // Strictly validate every path segment to prevent path traversal or internal proxy bypass
  for (const seg of pathSegments) {
    let decoded: string
    try {
      decoded = decodeURIComponent(seg)
    } catch {
      return NextResponse.json({ error: "Invalid path encoding" }, { status: 400 })
    }
    if (
      !decoded ||
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("..")
    ) {
      return NextResponse.json({ error: "Invalid path segment" }, { status: 400 })
    }
  }

  if (!ALLOWED_PUBLIC_PREFIXES.has(pathSegments[0])) {
    return NextResponse.json({ error: "Endpoint not exposed on custom domain" }, { status: 404 })
  }

  const path = pathSegments.map((s) => encodeURIComponent(s)).join("/")

  // Read the X-Custom-Domain header injected by proxy
  const customDomain = request.headers.get("x-custom-domain")?.trim().toLowerCase()

  if (!customDomain || !/^[a-z0-9.-]+$/.test(customDomain)) {
    return NextResponse.json({ error: "Custom domain header missing or invalid" }, { status: 400 })
  }

  // Rate-limit by domain
  const rl = await rateLimit(`domain:${customDomain}`, RATE_LIMITS.publicApi)
  if (!rl.success) {
    return NextResponse.json(
      { error: "Rate limit exceeded" },
      {
        status: 429,
        headers: {
          "X-RateLimit-Limit": String(rl.limit),
          "X-RateLimit-Remaining": "0",
          "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)),
        },
      }
    )
  }

  // Resolve tenant from verified custom domain
  const tenant = await db.tenant.findFirst({
    where: {
      customDomain,
      customDomainStatus: "verified",
    },
    select: { slug: true, status: true },
  })

  if (!tenant) {
    return NextResponse.json(
      { error: "Domain not found or not verified" },
      { status: 404 }
    )
  }

  if (tenant.status !== "active") {
    return NextResponse.json(
      { error: "Tenant is not active" },
      { status: 403 }
    )
  }

  // Build the internal URL to rewrite to
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
  const expectedPrefix = `/api/public/${tenant.slug}/`
  const targetPath = `${expectedPrefix}${path}`

  // Reconstruct URL with original search params and verify canonical pathname stays inside public namespace
  const targetUrl = new URL(targetPath, appUrl)
  if (!targetUrl.pathname.startsWith(expectedPrefix)) {
    return NextResponse.json({ error: "Invalid target path" }, { status: 400 })
  }
  targetUrl.search = request.nextUrl.search

  // Forward only safe public API headers (never cookies or internal proxy headers)
  const forwardHeaders: Record<string, string> = {
    host: new URL(appUrl).host,
    "x-custom-domain": customDomain,
    "x-resolved-tenant": tenant.slug,
  }
  for (const h of ["authorization", "x-api-key", "content-type", "accept", "accept-language", "origin"]) {
    const val = request.headers.get(h)
    if (val) forwardHeaders[h] = val
  }

  // Proxy the request to the resolved public API URL
  const proxyResponse = await fetch(targetUrl.toString(), {
    method: request.method,
    headers: forwardHeaders,
    body:
      request.method !== "GET" && request.method !== "HEAD"
        ? await request.blob()
        : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  })

  // Forward response with CORS headers
  const responseHeaders = new Headers(proxyResponse.headers)
  responseHeaders.set("Access-Control-Allow-Origin", "*")
  responseHeaders.set(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, OPTIONS"
  )
  responseHeaders.set(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type"
  )
  responseHeaders.set("X-Served-By", "SaCMS")
  responseHeaders.set("X-Tenant", tenant.slug)

  const body = await proxyResponse.arrayBuffer()

  return new NextResponse(body, {
    status: proxyResponse.status,
    headers: responseHeaders,
  })
}

export const GET = handler
export const POST = handler
export const PUT = handler
export const PATCH = handler
export const DELETE = handler

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    },
  })
}
