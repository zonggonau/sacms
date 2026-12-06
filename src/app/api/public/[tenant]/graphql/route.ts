import { NextRequest, NextResponse } from "next/server"
import { sanitizePermissions, type ApiKeyPermission } from "@/lib/api-token-registry"
import {
  buildSchema, execute, getOperationAST, parse, validate, specifiedRules,
  NoSchemaIntrospectionCustomRule, GraphQLError,
  type ValidationRule, type ASTNode, type DocumentNode, type SelectionSetNode,
} from "graphql"
import { isCrossOriginSubdomainCsrf } from "@/lib/api/route-helpers"
import { getClientIp } from "@/lib/client-ip"

const MAX_QUERY_DEPTH = 10
const MAX_QUERY_NODES = 300
const MAX_ROOT_FIELDS = 25

/** Reject documents nested deeper than MAX_QUERY_DEPTH, including across named fragments (DoS guard). */
const depthLimitRule: ValidationRule = (context) => ({
  OperationDefinition(node) {
    let reported = false
    const depthOf = (n: ASTNode, current: number, visitedFragments: Set<string>): number => {
      if (current > MAX_QUERY_DEPTH) {
        if (!reported) {
          context.reportError(new GraphQLError(`Query exceeds maximum depth of ${MAX_QUERY_DEPTH}`))
          reported = true
        }
        return current
      }
      let max = current
      const sels = (n as { selectionSet?: { selections: readonly ASTNode[] } }).selectionSet?.selections ?? []
      for (const sel of sels) {
        if (sel.kind === "Field") {
          max = Math.max(max, depthOf(sel, current + 1, visitedFragments))
        } else if (sel.kind === "FragmentSpread") {
          const fragName = sel.name.value
          if (!visitedFragments.has(fragName)) {
            const frag = context.getFragment(fragName)
            if (frag) {
              const nextVisited = new Set(visitedFragments)
              nextVisited.add(fragName)
              max = Math.max(max, depthOf(frag, current, nextVisited))
            }
          }
        } else if ((sel as { selectionSet?: unknown }).selectionSet) {
          max = Math.max(max, depthOf(sel, current, visitedFragments))
        }
      }
      return max
    }
    depthOf(node, 0, new Set())
  },
})

/** Reject documents with excessive field selections or root aliases, including named fragments (DoS guard). */
const breadthLimitRule: ValidationRule = (context) => ({
  OperationDefinition(node) {
    let count = 0
    let rootFields = 0
    let reported = false
    const walk = (n: ASTNode, isRoot: boolean, visitedFragments: Set<string>) => {
      const sels = (n as { selectionSet?: { selections: readonly ASTNode[] } }).selectionSet?.selections ?? []
      for (const sel of sels) {
        if (sel.kind === "Field") {
          count++
          if (isRoot) rootFields++
          if (rootFields > MAX_ROOT_FIELDS) {
            if (!reported) {
              context.reportError(new GraphQLError(`Query exceeds maximum of ${MAX_ROOT_FIELDS} root field selections`))
              reported = true
            }
            return
          }
          if (count > MAX_QUERY_NODES) {
            if (!reported) {
              context.reportError(new GraphQLError(`Query exceeds maximum of ${MAX_QUERY_NODES} field selections`))
              reported = true
            }
            return
          }
          walk(sel, false, visitedFragments)
        } else if (sel.kind === "FragmentSpread") {
          const fragName = sel.name.value
          if (!visitedFragments.has(fragName)) {
            const frag = context.getFragment(fragName)
            if (frag) {
              const nextVisited = new Set(visitedFragments)
              nextVisited.add(fragName)
              walk(frag, isRoot, nextVisited)
            }
          }
        } else if ((sel as { selectionSet?: unknown }).selectionSet) {
          walk(sel, isRoot, visitedFragments)
        }
      }
    }
    walk(node, true, new Set())
  },
})
import { db } from "@/lib/database"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { buildTenantGraphQL } from "@/lib/graphql-schema"
import { validateBody } from "@/lib/validate"
import { graphqlRequestSchema } from "@/lib/validations"
import { logApiRequest } from "@/lib/monitoring"
import { getCache, invalidatePattern, setCache } from "@/lib/cache"
import { createHash } from "crypto"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"

function collectRootMutationFieldNames(
  selectionSet: SelectionSetNode,
  document: DocumentNode,
  visitedFragments: Set<string>,
): string[] {
  const names: string[] = []
  for (const sel of selectionSet.selections) {
    if (sel.kind === "Field") {
      names.push(sel.name.value)
    } else if (sel.kind === "InlineFragment") {
      names.push(...collectRootMutationFieldNames(sel.selectionSet, document, visitedFragments))
    } else if (sel.kind === "FragmentSpread") {
      const fragName = sel.name.value
      if (visitedFragments.has(fragName)) continue
      visitedFragments.add(fragName)
      const frag = document.definitions.find(
        (d) => d.kind === "FragmentDefinition" && d.name.value === fragName,
      )
      if (frag && frag.kind === "FragmentDefinition") {
        names.push(...collectRootMutationFieldNames(frag.selectionSet, document, visitedFragments))
      }
    }
  }
  return names
}

// POST /api/public/[tenant]/graphql - GraphQL endpoint
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ tenant: string }> }
) {
  const startTime = Date.now()
  let resolvedTenantId: string | null = null

  const logResponse = (res: NextResponse) => {
    const duration = Date.now() - startTime
    logApiRequest({
      tenantId: resolvedTenantId,
      endpoint: request.nextUrl.pathname,
      method: request.method,
      statusCode: res.status,
      duration,
    }).catch(() => {})
    return res
  }

  try {
    const { tenant: tenantSlug } = await params
    resolvedTenantId = tenantSlug
    let resolvedTenantSlug = tenantSlug

    let allowMutations = false
    let tokenPermissions: ApiKeyPermission[] | null = null
    let staff: { role: string; userId: string } | undefined
    let rateLimitResult = { success: true, limit: 100, remaining: 99 }
    let apiTokenId: string | null = null
    let isApiKey = false

    // Validate API token
    const authHeader = request.headers.get("authorization")
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.replace("Bearer ", "")

      // First try to find in ApiKey — key stores a SHA-256 hash, same as
      // ApiToken.token below, never the raw value.
      let tenantId: string | null = null
      let tenantSlugFromDb: string | null = null
      let expiresAt: Date | null = null
      let apiTokenType = "read-only"

      const hashedToken = createHash("sha256").update(token).digest("hex")
      const apiKey = await db.apiKey.findUnique({
        where: { key: hashedToken },
        include: { tenant: true },
      })

      if (apiKey) {
        if (apiKey.tenant.status && apiKey.tenant.status !== "active") {
          return logResponse(NextResponse.json(
            { errors: [{ message: "Workspace is suspended or unavailable" }] },
            { status: 403 }
          ))
        }
        tenantId = apiKey.tenantId
        tenantSlugFromDb = apiKey.tenant.slug
        expiresAt = apiKey.expiresAt
        apiTokenType = "full-access"
        tokenPermissions = ["read", "write", "delete"]
        apiTokenId = apiKey.id
        isApiKey = true
      } else {
        // Fallback to ApiToken (hashed)
        const apiToken = await db.apiToken.findUnique({
          where: { token: hashedToken },
          include: { tenant: true },
        })

        // Reject null-tenant tokens and MCP tokens on public GraphQL endpoint
        if (!apiToken || !apiToken.tenantId || !apiToken.tenant) {
          return logResponse(NextResponse.json(
            { errors: [{ message: "Invalid API token" }] },
            { status: 401 }
          ))
        }
        if (apiToken.type === "mcp" || apiToken.type === "mcp-global-schema") {
          return logResponse(NextResponse.json(
            { errors: [{ message: "MCP tokens cannot be used on the public GraphQL endpoint" }] },
            { status: 403 }
          ))
        }
        if (apiToken.tenant.status && apiToken.tenant.status !== "active") {
          return logResponse(NextResponse.json(
            { errors: [{ message: "Workspace is suspended or unavailable" }] },
            { status: 403 }
          ))
        }

        tenantId = apiToken.tenantId
        tenantSlugFromDb = apiToken.tenant.slug
        expiresAt = apiToken.expiresAt
        apiTokenType = apiToken.type
        apiTokenId = apiToken.id
        let rawPerms: unknown = apiToken.permissions
        if (typeof rawPerms === "string") {
          try { rawPerms = JSON.parse(rawPerms) } catch { rawPerms = [] }
        }
        const sanitized = sanitizePermissions(rawPerms)
        tokenPermissions =
          sanitized.length > 0
            ? sanitized
            : apiToken.type === "full-access"
              ? ["read", "write", "delete"]
              : ["read"]
      }

      // Rate limit by hash
      const hashedTokenForRateLimit = createHash("sha256").update(token).digest("hex")
      const limitRes = await rateLimit(`public:${hashedTokenForRateLimit}`, RATE_LIMITS.publicApi)
      if (!limitRes.success) {
        return logResponse(NextResponse.json(
          { errors: [{ message: "Rate limit exceeded" }] },
          { status: 429 }
        ))
      }
      rateLimitResult = { success: limitRes.success, limit: limitRes.limit ?? 100, remaining: limitRes.remaining ?? 99 }

      resolvedTenantId = tenantId
      resolvedTenantSlug = tenantSlugFromDb ?? tenantSlug

      // Verify tenant matches (check both ID and Slug)
      const isMatchingTenant = tenantId === tenantSlug || tenantSlugFromDb === tenantSlug
      
      if (!isMatchingTenant) {
        return logResponse(NextResponse.json(
          { errors: [{ message: "Token does not match tenant" }] },
          { status: 403 }
        ))
      }

      if (expiresAt && expiresAt < new Date()) {
        return logResponse(NextResponse.json(
          { errors: [{ message: "API token expired" }] },
          { status: 401 }
        ))
      }

      allowMutations = tokenPermissions
        ? tokenPermissions.includes("write") || tokenPermissions.includes("delete")
        : apiTokenType === "full-access"
    } else {
      if (isCrossOriginSubdomainCsrf(request)) {
        return logResponse(NextResponse.json(
          { errors: [{ message: "Forbidden: cross-origin session requests are not allowed" }] },
          { status: 403 }
        ))
      }
      const contentType = request.headers.get("content-type")?.toLowerCase() ?? ""
      if (!contentType.includes("application/json")) {
        return logResponse(NextResponse.json(
          { errors: [{ message: "Session-authenticated GraphQL requires Content-Type: application/json" }] },
          { status: 415 }
        ))
      }

      // Fallback: Check if session exists (e.g. for Apollo Sandbox/GraphiQL)
      const session = await getServerSession(authOptions)
      if (!session?.user) {
        return logResponse(NextResponse.json(
          { errors: [{ message: "Missing or invalid authorization header" }] },
          { status: 401 }
        ))
      }

      const access = await getTenantAccess(session, tenantSlug)
      if (!access) {
        return logResponse(NextResponse.json(
          { errors: [{ message: "Forbidden or Tenant not found" }] },
          { status: 403 }
        ))
      }

      resolvedTenantId = access.tenantId
      resolvedTenantSlug = access.tenant.slug
      staff = { role: access.role, userId: access.userId }
      // Mirrors the REST/server-action write gate (checkPermission against
      // content.update) instead of hardcoding role names — editor already
      // holds unrestricted CONTENT_UPDATE there, so it shouldn't be the only
      // write path where editor is silently blocked. author/contributor are
      // deliberately NOT included: they only ever hold the *_OWN variant,
      // and this resolver has no per-entry ownership check to fall back on.
      allowMutations = roleHasPermission(access.role, PERMISSIONS.CONTENT_UPDATE) || session.user.role === "super_admin"

      // Apply a rate limit based on the session user ID
      const limitRes = await rateLimit(`session:${session.user.id}`, RATE_LIMITS.publicApi)
      if (!limitRes.success) {
        return logResponse(NextResponse.json(
          { errors: [{ message: "Rate limit exceeded" }] },
          { status: 429 }
        ))
      }
      rateLimitResult = { success: limitRes.success, limit: limitRes.limit ?? 100, remaining: limitRes.remaining ?? 99 }
    }

    const validationResult = await validateBody(request, graphqlRequestSchema)
    if ("error" in validationResult) {
      return logResponse(NextResponse.json(
        { errors: [{ message: "Invalid request body" }] },
        { status: 400 }
      ))
    }
    const { query, variables, operationName } = validationResult.data

    if (!resolvedTenantId) {
      return logResponse(NextResponse.json({ errors: [{ message: "Tenant ID is missing" }] }, { status: 400 }))
    }

    const { checkApiCallQuota } = await import("@/lib/plan-enforcement")
    const quota = await checkApiCallQuota(resolvedTenantId)
    if (!quota.allowed) {
      return logResponse(NextResponse.json(
        { errors: [{ message: quota.message }] },
        { status: 429, headers: { "Retry-After": "3600" } },
      ))
    }

    let document
    try {
      document = parse(query)
    } catch (e) {
      return logResponse(NextResponse.json(
        { errors: [{ message: e instanceof Error ? e.message : "Invalid query" }] },
        { status: 400 },
      ))
    }

    const operation = getOperationAST(document, operationName)
    if (!operation) {
      return logResponse(NextResponse.json(
        { errors: [{ message: "Select a valid GraphQL operation with operationName" }] },
        { status: 400 }
      ))
    }

    const isMutation = operation.operation === "mutation"
    if (isMutation && !allowMutations) {
      return logResponse(NextResponse.json(
        { errors: [{ message: "Mutations require a full-access API token or an authorized workspace role" }] },
        { status: 403 }
      ))
    }

    if (tokenPermissions) {
      if (!isMutation && !tokenPermissions.includes("read")) {
        return logResponse(NextResponse.json(
          { errors: [{ message: 'API token lacks "read" permission' }] },
          { status: 403 }
        ))
      }
      if (isMutation) {
        const rootFields = collectRootMutationFieldNames(operation.selectionSet, document, new Set())
        const wantsDelete = rootFields.some((name) => name.startsWith("delete"))
        const wantsWrite = rootFields.some((name) => !name.startsWith("delete"))
        if (wantsDelete && !tokenPermissions.includes("delete")) {
          return logResponse(NextResponse.json(
            { errors: [{ message: 'API token lacks "delete" permission' }] },
            { status: 403 }
          ))
        }
        if (wantsWrite && !tokenPermissions.includes("write")) {
          return logResponse(NextResponse.json(
            { errors: [{ message: 'API token lacks "write" permission' }] },
            { status: 403 }
          ))
        }
      }
    }

    // Build the schema and its root functions from the same workspace assignments.
    const { getTenantDb } = await import("@/lib/database")
    const tenantDb = await getTenantDb(resolvedTenantId)
    const { typeDefs, rootValue } = await buildTenantGraphQL(resolvedTenantId, { includeMutations: allowMutations, staff }, tenantDb)
    const schema = buildSchema(typeDefs)

    const rules: ValidationRule[] = [...specifiedRules, depthLimitRule, breadthLimitRule]
    if (!allowMutations && !staff) rules.push(NoSchemaIntrospectionCustomRule)
    const validationErrors = validate(schema, document, rules)
    if (validationErrors.length > 0) {
      return logResponse(NextResponse.json(
        { errors: validationErrors.map((err) => ({ message: err.message })) },
        { status: 400 },
      ))
    }

    // Full-access queries may explicitly load drafts and always read fresh data.
    const queryHash = createHash("sha256").update(JSON.stringify([query, variables, operationName])).digest("hex")
    const cacheKey = `graphql:${resolvedTenantId}:v2:ro:${queryHash}`

    if (!allowMutations) {
      const cached = await getCache(cacheKey)
      if (cached) {
        return logResponse(NextResponse.json(cached, {
          headers: {
            "X-RateLimit-Limit": String(rateLimitResult.limit),
            "X-RateLimit-Remaining": String(rateLimitResult.remaining),
            "X-Cache": "HIT",
            "Cache-Control": "private, no-store",
          }
        }))
      }
    }

    const gqlResult = await execute({
      schema,
      document,
      rootValue,
      operationName,
      variableValues: variables,
    })

    if (isMutation) {
      // One field may have committed even when another field reports an error.
      await Promise.all([
        invalidatePattern(`graphql:${resolvedTenantId}:*`),
        invalidatePattern(`public_api*:${resolvedTenantSlug}:*`),
      ])
    } else if (!allowMutations && !gqlResult.errors) {
      await setCache(cacheKey, gqlResult, 300)
    }

    // Update last used (only for API keys)
    if (apiTokenId) {
      if (isApiKey) {
        await db.apiKey.update({
          where: { id: apiTokenId },
          data: { lastUsed: new Date() },
        })
      } else {
        await db.apiToken.update({
          where: { id: apiTokenId },
          data: { lastUsedAt: new Date() },
        })
      }
    }

    return logResponse(NextResponse.json(gqlResult, {
      headers: {
        "X-RateLimit-Limit": String(rateLimitResult.limit),
        "X-RateLimit-Remaining": String(rateLimitResult.remaining),
        "X-Cache": "MISS",
        "Cache-Control": "private, no-store",
      },
    }))
  } catch (error) {
    console.error("GraphQL error:", error)
    return logResponse(NextResponse.json(
      { errors: [{ message: "Internal server error" }] },
      { status: 500 }
    ))
  }
}

// GET for GraphQL introspection / playground info
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ tenant: string }> }
) {
  const ip = getClientIp(request)
  const limitRes = await rateLimit(`graphql:get:${ip}`, RATE_LIMITS.publicApi)
  if (limitRes && !limitRes.success) {
    return NextResponse.json(
      { error: "Rate limit exceeded" },
      { status: 429, headers: { "Cache-Control": "private, no-store" } }
    )
  }

  const startTime = Date.now()
  const { tenant: tenantSlug } = await params

  const tenant = await db.tenant.findFirst({
    where: { OR: [{ id: tenantSlug }, { slug: tenantSlug }] },
    select: { id: true, slug: true },
  })
  if (!tenant) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 })
  }

  const logResponse = (res: NextResponse) => {
    const duration = Date.now() - startTime
    logApiRequest({
      tenantId: tenant.id,
      endpoint: request.nextUrl.pathname,
      method: request.method,
      statusCode: res.status,
      duration,
    }).catch(() => {})
    return res
  }

  return logResponse(NextResponse.json({
    message: `GraphQL endpoint for tenant: ${tenant.slug}`,
    usage: "POST with { query, variables } and Authorization: Bearer <token> header",
    example: {
      query: '{ articles(page: 1, limit: 10) { data { id } meta { total page limit totalPages } } }',
    },
  }, {
    headers: { "Cache-Control": "private, no-store" },
  }))
}
