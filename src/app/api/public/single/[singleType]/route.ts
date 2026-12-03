import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/database"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { resolveContentData } from "@/lib/content-resolver"
import { rewritePublicMediaUrls } from "@/lib/public-media-url"
import { getCache, setCache } from "@/lib/cache"
import { SYSTEM_TENANT_SLUG } from "@/lib/constants"
import { getGlobalWorkspaceId } from "@/lib/settings"
import { createHash } from "crypto"
import { secureEquals } from "@/lib/secure-compare"
import { redactPasswordFields } from "@/lib/content/password-redaction"

/**
 * Public API for Global Single Types (Landing Page components, FAQ, Hero, etc.)
 * Endpoint: /api/public/single/[singleType]
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ singleType: string }> }
) {
  try {
    const { singleType: singleTypeSlug } = await params
    const authHeader = request.headers.get("authorization")
    const token = authHeader?.replace("Bearer ", "")

    if (!token) {
      return NextResponse.json({ error: "Missing API token" }, { status: 401 })
    }

    // Rate limit
    const hashedToken = createHash("sha256").update(token).digest("hex")
    const rateLimitResult = await rateLimit(`public_single_global:${hashedToken}`, RATE_LIMITS.publicApi)
    if (!rateLimitResult.success) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })
    }

    // Verify token (Check ApiKey first) — ApiKey.key stores a SHA-256 hash,
    // same as ApiToken.token below, never the raw value.
    const apiKey = await db.apiKey.findUnique({
      where: { key: hashedToken },
      include: { tenant: true },
    })

    const apiToken = !apiKey ? await db.apiToken.findUnique({
      where: { token: hashedToken },
      include: { tenant: true },
    }) : null

    if (apiToken?.type === "mcp" || apiToken?.type === "mcp-global-schema") {
      return NextResponse.json({ error: "MCP tokens cannot be used on public REST API" }, { status: 403 })
    }

    if (!apiToken && !apiKey) {
      const systemApiKeySetting = await db.setting.findUnique({ where: { key: "systemApiKey" } })
      if (!secureEquals(systemApiKeySetting?.value, token)) {
        return NextResponse.json({ error: "Invalid API token" }, { status: 401 })
      }
    }

    const expiresAt = apiKey?.expiresAt || apiToken?.expiresAt
    if (expiresAt && expiresAt < new Date()) {
      return NextResponse.json({ error: "API token expired" }, { status: 401 })
    }

    const tenantId = apiKey?.tenantId || apiToken?.tenantId
    const apiTokenType = apiKey ? "full-access" : apiToken?.type

    // Cache check only after authentication.
    const cacheOwner = tenantId ? `${tenantId}:${apiTokenType}` : "system"
    const cacheKey = `public_api_single_global:${cacheOwner}:${singleTypeSlug}`
    const cached = await getCache(cacheKey)
    if (cached) return NextResponse.json(cached, { headers: { "X-Cache": "HIT" } })

    // Get Single Type (Truly Global)
    const singleType = await db.singleType.findFirst({
      where: { slug: singleTypeSlug, tenantId: null },
      include: { schemaFields: { orderBy: { order: "asc" } } }
    })

    if (!singleType) return NextResponse.json({ error: "Single type not found" }, { status: 404 })

    // Find assignment for this single type (Try Truly Global first, then sacms-global fallback)
    const systemTenantId = await getGlobalWorkspaceId();
    let assignment = await db.tenantSingleTypeAssignment.findFirst({
      where: {
        singleTypeId: singleType.id,
        OR: [
          { tenantId: null },
          { tenantId: systemTenantId },
          { tenant: { slug: "system" } }
        ]
      },
      orderBy: {
        tenantId: { sort: 'asc', nulls: 'first' }
      }
    })

    if (!assignment || !assignment.enabled) {
      return NextResponse.json({ error: "Single type data not published" }, { status: 404 })
    }

    if ((apiKey || apiToken) && apiTokenType !== "full-access" && !assignment.publishedAt) {
      return NextResponse.json({ error: "Single type data not published" }, { status: 404 })
    }

    // Resolve data
    let rawData = assignment.data ? (typeof assignment.data === 'string' ? JSON.parse(assignment.data) : assignment.data) : {}
    
    // Resolve dynamic data (Relations and Components) and strip password fields
    const resolvedData = await resolveContentData(null as any, rawData, singleType.schemaFields)
    const sanitizedData = redactPasswordFields(resolvedData, singleType.schemaFields)
    // Only a full-access token can reach this with an unpublished
    // assignment (see the publishedAt check above) — a draft's media must
    // not become publicly fetchable without a login.
    const publicData = assignment.publishedAt ? rewritePublicMediaUrls(sanitizedData) : sanitizedData

    const responsePayload = {
      data: {
        ...publicData,
        publishedAt: assignment.publishedAt,
        updatedAt: assignment.updatedAt,
      },
      meta: {
        singleType: { name: singleType.name, slug: singleType.slug }
      }
    }

    await setCache(cacheKey, responsePayload, 300)
    return NextResponse.json(responsePayload)

  } catch (error) {
    console.error("Global Single Type API Error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
