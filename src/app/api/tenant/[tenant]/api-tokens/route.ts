import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { randomBytes, createHash } from "crypto"
import { validateBody } from "@/lib/validate"
import { createApiTokenSchema } from "@/lib/validations"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { sanitizePermissions, userApiKeyWhere } from "@/lib/api-token-registry"
import { rateLimit } from "@/lib/rate-limit"

const MAX_API_KEYS_PER_TENANT = 50
const DEFAULT_TOKEN_EXPIRY_DAYS = 90
const MAX_TOKEN_EXPIRY_DAYS = 365

function generateToken(): string {
  return `cf_${randomBytes(32).toString("hex")}`
}

/** GET — list user-managed REST API tokens (admin/owner only, values never returned). */
export const GET = withStaffAuth(
  async (_request, _context, { access }) => {
    const tokens = await db.apiToken.findMany({
      where: userApiKeyWhere(access.tenantId),
      orderBy: { createdAt: "desc" },
      select: {
        id: true, tenantId: true, name: true, description: true, type: true,
        permissions: true, lastUsedAt: true, expiresAt: true, createdAt: true,
      },
    })

    const safeTokens = tokens.map((t) => {
      let perms = t.permissions
      if (typeof t.permissions === "string") {
        try { perms = JSON.parse(t.permissions) } catch { perms = [] }
      }
      return { ...t, permissions: Array.isArray(perms) ? perms : [] }
    })

    return NextResponse.json({ tokens: safeTokens })
  },
  { minRole: "admin" },
)

/** POST — create an API token (admin/owner only). The plain token is shown once. */
export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const rl = await rateLimit(`api_token_mutate:${access.tenantId}`, { limit: 20, windowSeconds: 60 })
    if (!rl.success) {
      return NextResponse.json(
        { error: "Terlalu banyak permintaan pembuatan API key. Coba lagi sebentar." },
        { status: 429 },
      )
    }

    const existingCount = await db.apiToken.count({ where: userApiKeyWhere(access.tenantId) })
    if (existingCount >= MAX_API_KEYS_PER_TENANT) {
      return apiError("validation", { message: `Maksimal ${MAX_API_KEYS_PER_TENANT} API key per workspace.` })
    }

    const result = await validateBody(request, createApiTokenSchema)
    if ("error" in result) return result.error
    const { name, description, type: requestedType, permissions: rawPermissions, expiresAt } = result.data

    const sanitizedPerms = sanitizePermissions(rawPermissions)
    const effectivePerms: string[] =
      sanitizedPerms.length > 0
        ? sanitizedPerms
        : requestedType === "full-access"
          ? ["read", "write", "delete"]
          : ["read"]
    const derivedType =
      effectivePerms.includes("write") || effectivePerms.includes("delete") ? "full-access" : "read-only"

    const now = Date.now()
    const maxExpiryMs = now + MAX_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000
    if (expiresAt) {
      if (expiresAt.getTime() <= now) {
        return apiError("validation", { message: "Token expiry must be in the future" })
      }
      if (expiresAt.getTime() > maxExpiryMs) {
        return apiError("validation", { message: `Token expiry cannot exceed ${MAX_TOKEN_EXPIRY_DAYS} days` })
      }
    }
    const tokenExpiresAt = expiresAt ?? new Date(now + DEFAULT_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000)

    const token = generateToken()
    const hashedToken = createHash("sha256").update(token).digest("hex")

    const apiToken = await db.apiToken.create({
      data: {
        tenantId: access.tenantId,
        name: name as string,
        description: (description as string) || null,
        token: hashedToken,
        type: derivedType,
        permissions: [...effectivePerms],
        expiresAt: tokenExpiresAt,
        createdBy: session.user.id,
      },
    })

    const { token: _storedHash, ...safeApiToken } = apiToken

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.TOKEN_CREATED,
      entity: "ApiToken",
      entityId: apiToken.id,
      data: { name: apiToken.name, type: apiToken.type, permissions: apiToken.permissions },
    })

    return NextResponse.json({
      token: {
        ...safeApiToken,
        permissions: Array.isArray(apiToken.permissions) ? apiToken.permissions : [],
      },
      plainToken: token,
    })
  },
  { minRole: "admin" },
)
