/**
 * Route factories + a standard response envelope for the JSON API.
 *
 * Before this module, 132 routes called `getServerSession` inline, 54 then
 * called `getTenantAccess`, and the 401/403/500 bodies had 10+ different shapes.
 * These wrappers collapse the auth boilerplate to one line per route and give
 * every response the same envelope.
 *
 * Envelope
 * --------
 * Success is whatever the handler returns (usually `NextResponse.json(payload)`).
 * Failure is always:  `{ error: <human message>, code: <machine slug> }`
 * `error` stays a plain string for backwards compatibility with ~356 existing
 * client reads of `.error`; `code` is the new machine-readable discriminant.
 *
 * Usage
 * -----
 *   export const POST = withStaffAuth(async (req, ctx, { access, session }) => {
 *     const body = await readJson(req, MySchema)
 *     if (!body.ok) return body.response
 *     …
 *     return NextResponse.json({ data })
 *   }, { minRole: "editor", planResource: "content_entries" })
 */

import { NextRequest, NextResponse } from "next/server"
import type { Session } from "next-auth"
import { getServerSession } from "next-auth"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import { getTenantAccess } from "@/lib/tenant-access"
import type { WorkspaceResource } from "@/lib/plan-enforcement"
import { roleMeets, type StaffRole } from "@/lib/rbac/staff"
import { TenantDatabaseUnavailableError } from "@/lib/tenant-database-error"

/** Best-effort route path for logs, tolerant of a plain Request in tests. */
function routePath(request: NextRequest): string {
  try {
    return request.nextUrl?.pathname ?? new URL(request.url).pathname
  } catch {
    return "unknown"
  }
}

// ── Error envelope ───────────────────────────────────────────────────────

export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "validation"
  | "conflict"
  | "rate_limited"
  | "plan_limit"
  | "workspace_database_unavailable"
  | "internal"

const DEFAULT_STATUS: Record<ApiErrorCode, number> = {
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  validation: 400,
  conflict: 409,
  rate_limited: 429,
  // Historically plan-limit denials returned 403; keep that so existing clients
  // that branch on the status don't regress.
  plan_limit: 403,
  workspace_database_unavailable: 503,
  internal: 500,
}

const DEFAULT_MESSAGE: Record<ApiErrorCode, string> = {
  unauthorized: "You must be signed in to do that",
  forbidden: "You do not have permission to do that",
  not_found: "Not found",
  validation: "The request was invalid",
  conflict: "That conflicts with something that already exists",
  rate_limited: "Too many requests — slow down",
  plan_limit: "Your plan's limit for this has been reached",
  workspace_database_unavailable: "Workspace database is temporarily unavailable. Try again shortly.",
  internal: "Something went wrong on our end",
}

interface ApiErrorOptions {
  message?: string
  status?: number
  /** Extra machine-readable context (field errors, limits). Never a stack. */
  details?: Record<string, unknown>
  headers?: HeadersInit
}

/** Build a standard error response. */
export function apiError(code: ApiErrorCode, opts: ApiErrorOptions = {}): NextResponse {
  const body: Record<string, unknown> = {
    error: opts.message ?? DEFAULT_MESSAGE[code],
    code,
  }
  if (opts.details) body.details = opts.details
  return NextResponse.json(body, { status: opts.status ?? DEFAULT_STATUS[code], headers: opts.headers })
}

/**
 * Log the real error and return a generic 500. Never leaks `error.message`,
 * Prisma constraint text, or a stack to the client — except for the one
 * known, deliberate exception below.
 */
export function handleRouteError(error: unknown, context?: { route?: string; method?: string }): NextResponse {
  if (error instanceof TenantDatabaseUnavailableError) {
    return apiError("workspace_database_unavailable", { headers: { "Retry-After": "30", "Cache-Control": "no-store" } })
  }
  const tag = context?.route ? `[${context.method ?? "?"} ${context.route}]` : "[api]"
  console.error(`${tag} unhandled error:`, error)
  // Sentry (configured in sentry.*.config.ts) auto-captures uncaught errors;
  // report explicitly here so a caught-and-swallowed 500 is still visible.
  import("@sentry/nextjs")
    .then((Sentry) => Sentry.captureException(error, { tags: { route: context?.route ?? "unknown" } }))
    .catch(() => {})

  // `enforceAiQuota` (src/lib/ai.ts) throws a plain Error with `.status = 429`
  // and an already user-safe, pre-written message ("AI credits depleted...",
  // "AI Quota Exceeded...") when a user/tenant is out of AI quota — an
  // expected, actionable 429, not a crash. It's called from deep inside
  // shared AI helpers (the AI Schema Generator), not from a route handler,
  // so it can't call apiError() itself. Surface it here instead of masking
  // "you're out of credits" as a generic 500.
  if (error instanceof Error && (error as { status?: unknown }).status === 429) {
    return apiError("rate_limited", { message: error.message })
  }

  // ai-schema-generator.ts throws a plain Error with `.status = 503` and an
  // already user-safe message when the real AI call fails for a reason
  // that ISN'T the user's own depleted credits (Gateway not configured, a
  // provider/Gateway outage, the platform's own upstream AI subscription
  // exhausted, …) — by deliberate product decision this must surface as a
  // clear, distinct notice rather than a 429 ("top up your credits", wrong)
  // or a silently-swapped fallback schema (confusing, looked AI-generated
  // but wasn't).
  if (error instanceof Error && (error as { status?: unknown }).status === 503) {
    return apiError("internal", { message: error.message, status: 503 })
  }

  return apiError("internal")
}

// ── Body parsing ─────────────────────────────────────────────────────────

export type ParsedBody<T> = { ok: true; data: T } | { ok: false; response: NextResponse }

/** Parse + validate a JSON body against a Zod schema, or return a 400 response. */
export async function readJson<S extends z.ZodTypeAny>(
  request: NextRequest,
  schema: S,
): Promise<ParsedBody<z.infer<S>>> {
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return { ok: false, response: apiError("validation", { message: "Request body must be valid JSON" }) }
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      response: apiError("validation", {
        message: "One or more fields are invalid",
        details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
      }),
    }
  }
  return { ok: true, data: parsed.data }
}

// ── Auth context ─────────────────────────────────────────────────────────

export interface StaffContext {
  session: Session
  access: NonNullable<Awaited<ReturnType<typeof getTenantAccess>>>
}

export interface AdminContext {
  session: Session
}

type RouteContext = { params: Promise<Record<string, string>> }

interface StaffAuthOptions {
  /** Minimum staff role required (owner > admin > editor > author > contributor > subscriber > viewer). */
  minRole?: StaffRole
  /** Enforce this plan resource's limit on POST/PUT/PATCH. */
  planResource?: WorkspaceResource
}

/**
 * Wrap a route handler for `/api/tenant/[tenant]/…`. Resolves the session and
 * the caller's tenant access, optionally checks a minimum role and a plan limit,
 * and routes any thrown error through `handleRouteError`.
 *
 * The `[tenant]` param is read from `context.params`.
 */
export function isCrossOriginSubdomainCsrf(request: NextRequest): boolean {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return false

  // Modern browsers send Sec-Fetch-Site on state-changing requests even when Origin is omitted
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase()
  if (secFetchSite === "cross-site") return true

  const origin = request.headers.get("origin")
  if (!origin) return false
  if (origin.trim().toLowerCase() === "null") return true

  try {
    const originUrl = new URL(origin)
    const originHost = originUrl.host.toLowerCase()
    const rawForwardedHost = request.headers.get("x-forwarded-host")
    // Read right-most x-forwarded-host hop appended by the trusted reverse proxy
    const forwardedHost = rawForwardedHost ? rawForwardedHost.split(",").pop()?.trim() : ""
    const requestHost = (
      forwardedHost ||
      request.headers.get("host") ||
      request.nextUrl?.host ||
      ""
    )
      .split(",")[0]
      .trim()
      .toLowerCase()
    if (!requestHost) return false

    // In production, reject HTTP->HTTPS downgrade origins even on the same host
    if (process.env.NODE_ENV === "production") {
      const rawFwdProto = request.headers.get("x-forwarded-proto")
      const reqProto = (
        (rawFwdProto ? rawFwdProto.split(",").pop()?.trim() : "") ||
        request.nextUrl?.protocol?.replace(/:$/, "") ||
        ""
      ).toLowerCase()
      if (reqProto === "https" && originUrl.protocol !== "https:") {
        return true
      }
    }

    if (originHost === requestHost) return false
    const appUrl = process.env.NEXT_PUBLIC_APP_URL
    if (appUrl) {
      try {
        const parsedAppUrl = new URL(appUrl)
        if (
          originHost === parsedAppUrl.host.toLowerCase() &&
          (process.env.NODE_ENV !== "production" || originUrl.protocol === parsedAppUrl.protocol)
        ) {
          return false
        }
      } catch {
        // ignore invalid env
      }
    }
    return true
  } catch {
    return true
  }
}

const SUSPENDED_ALLOWED_PATH_RE = /\/api\/tenant\/[^/]+\/(subscriptions?|billing|invoices|transactions|support)(\/|$)/

export function withStaffAuth(
  handler: (request: NextRequest, context: RouteContext, ctx: StaffContext) => Promise<Response> | Response,
  options: StaffAuthOptions = {},
) {
  return async (request: NextRequest, context: RouteContext): Promise<Response> => {
    const routeInfo = { route: routePath(request), method: request.method }
    try {
      if (isCrossOriginSubdomainCsrf(request)) {
        return apiError("forbidden", { message: "Cross-origin state-changing request rejected" })
      }

      const session = await getServerSession(authOptions)
      if (!session?.user) return apiError("unauthorized")

      const params = await context.params
      const tenantParam = params.tenant
      if (!tenantParam) return apiError("validation", { message: "Missing tenant in the route" })

      const access = await getTenantAccess(session, tenantParam)
      if (!access) return apiError("forbidden", { message: "You are not a member of this workspace" })

      // Block suspended workspaces from all tenant management APIs (except billing renewal & support)
      const tenantStatus = access.tenant?.status
      if (
        tenantStatus &&
        tenantStatus !== "active" &&
        !["super_admin", "developer"].includes(session.user.role) &&
        !SUSPENDED_ALLOWED_PATH_RE.test(routeInfo.route)
      ) {
        return apiError("forbidden", {
          message: "Workspace ini sedang ditangguhkan. Hubungi tim support atau selesaikan langganan terlebih dahulu.",
        })
      }

      if (options.minRole && !roleMeets(access.role, options.minRole)) {
        return apiError("forbidden", { message: `This action requires the ${options.minRole} role or higher` })
      }

      if (options.planResource && ["POST", "PUT", "PATCH"].includes(request.method)) {
        const { enforcePlanLimit } = await import("@/lib/plan-enforcement")
        const enforcement = await enforcePlanLimit(access.tenantId, options.planResource, access.userId)
        if (!enforcement.allowed) {
          return apiError("plan_limit", {
            message: enforcement.message ?? DEFAULT_MESSAGE.plan_limit,
            details: { current: enforcement.current, max: enforcement.max, plan: enforcement.planSlug },
          })
        }
      }

      return await handler(request, context, { session, access })
    } catch (error) {
      return handleRouteError(error, routeInfo)
    }
  }
}

interface AdminAuthOptions {
  /**
   * Platform roles allowed in addition to `super_admin`. A few admin-portal
   * routes (billing reports, user management) also admit a plain `admin`.
   */
  allowRoles?: readonly string[]
}

/**
 * Wrap a route handler for `/api/admin/…`. Requires a `super_admin` session
 * (plus any role in `options.allowRoles`).
 */
export function withAdminAuth(
  handler: (request: NextRequest, context: RouteContext, ctx: AdminContext) => Promise<Response> | Response,
  options: AdminAuthOptions = {},
) {
  const allowed = new Set<string>(["super_admin", ...(options.allowRoles ?? [])])
  return async (request: NextRequest, context: RouteContext): Promise<Response> => {
    const routeInfo = { route: routePath(request), method: request.method }
    try {
      if (isCrossOriginSubdomainCsrf(request)) {
        return apiError("forbidden", { message: "Cross-origin state-changing request rejected" })
      }

      const session = await getServerSession(authOptions)
      if (!session?.user) return apiError("unauthorized")
      if (!allowed.has(session.user.role)) {
        return apiError("forbidden", {
          message: allowed.size > 1 ? "Admin access required" : "Super admin access required",
        })
      }
      return await handler(request, context, { session })
    } catch (error) {
      return handleRouteError(error, routeInfo)
    }
  }
}
