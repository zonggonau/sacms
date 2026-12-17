"use server"

import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { randomBytes, createHash } from "crypto"
import { getTenantAccess } from "@/lib/tenant-access"
import { revalidatePath } from "next/cache"
import { z } from "zod/v4"
import { sanitizePermissions, updateApiTokenPermissions, userApiKeyWhere } from "@/lib/api-token-registry"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"

const MAX_API_KEYS_PER_TENANT = 50
const DEFAULT_TOKEN_EXPIRY_DAYS = 90
const MAX_TOKEN_EXPIRY_DAYS = 365

function generateToken(): string {
  return `cf_${randomBytes(32).toString("hex")}`
}

function isWorkspaceAdmin(role: string): boolean {
  return role === "admin" || role === "owner"
}

const createApiTokenSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  description: z.string().trim().max(500).optional(),
  type: z.enum(["read-only", "full-access"]).default("read-only"),
  permissions: z.array(z.enum(["read", "write", "delete"])).max(10).default([]),
  expiresAt: z.string().datetime().optional(),
})

export async function getApiTokensAction(tenantSlug: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role)) {
      return { error: "Only tenant admins and owners can view API tokens" }
    }

    const tokens = await db.apiToken.findMany({
      where: userApiKeyWhere(access.tenantId),
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        tenantId: true,
        name: true,
        description: true,
        type: true,
        permissions: true,
        lastUsedAt: true,
        expiresAt: true,
        createdAt: true,
      },
    })

    const safeTokens = tokens.map((t) => {
      let perms = t.permissions
      if (typeof t.permissions === "string") {
        try { perms = JSON.parse(t.permissions) } catch { perms = [] }
      }
      return {
        ...t,
        permissions: Array.isArray(perms) ? perms : [],
        isExpired: t.expiresAt ? t.expiresAt < new Date() : false,
      }
    })

    return { tokens: safeTokens }
  } catch (error) {
    console.error("Error fetching API tokens:", error)
    return { error: "Internal server error" }
  }
}

export async function createApiTokenAction(tenantSlug: string, data: z.infer<typeof createApiTokenSchema>) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role)) {
      return { error: "Only tenant admins and owners can create API tokens" }
    }

    const rl = await rateLimit(`api_token_mutate:${access.tenantId}`, { limit: 20, windowSeconds: 60 })
    if (!rl.success) {
      return { error: "Terlalu banyak permintaan pembuatan API key. Coba lagi sebentar." }
    }

    const existingCount = await db.apiToken.count({ where: userApiKeyWhere(access.tenantId) })
    if (existingCount >= MAX_API_KEYS_PER_TENANT) {
      return { error: `Maksimal ${MAX_API_KEYS_PER_TENANT} API key per workspace.` }
    }

    const parsed = createApiTokenSchema.safeParse(data)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Validation failed" }
    }
    const { name, description, type: requestedType, permissions, expiresAt } = parsed.data

    const sanitizedPerms = sanitizePermissions(permissions)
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
    let tokenExpiresAt = expiresAt ? new Date(expiresAt) : new Date(now + DEFAULT_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000)
    if (tokenExpiresAt.getTime() <= now) {
      return { error: "Token expiry must be in the future" }
    }
    if (tokenExpiresAt.getTime() > maxExpiryMs) {
      return { error: `Token expiry cannot exceed ${MAX_TOKEN_EXPIRY_DAYS} days` }
    }

    const token = generateToken()
    const hashedToken = createHash("sha256").update(token).digest("hex")

    const apiToken = await db.apiToken.create({
      data: {
        tenantId: access.tenantId,
        name,
        description: description || null,
        token: hashedToken,
        type: derivedType,
        permissions: [...effectivePerms],
        expiresAt: tokenExpiresAt,
        createdBy: session.user.id,
      },
    })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.TOKEN_CREATED,
      entity: "ApiToken",
      entityId: apiToken.id,
      data: { name: apiToken.name, type: apiToken.type, permissions: apiToken.permissions },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/api-keys`)

    const { token: _storedHash, ...safeApiToken } = apiToken

    return {
      token: {
        ...safeApiToken,
        permissions: Array.isArray(apiToken.permissions) ? apiToken.permissions : [],
        isExpired: false,
      },
      plainToken: token,
    }
  } catch (error) {
    console.error("Error creating API token:", error)
    return { error: "Internal server error" }
  }
}

export async function updateApiTokenPermissionsAction(tenantSlug: string, tokenId: string, permissions: string[]) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role)) {
      return { error: "Only tenant admins and owners can edit API token permissions" }
    }

    const result = await updateApiTokenPermissions(access.tenantId, tokenId, permissions)
    if ("error" in result) return { error: result.error }

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.TOKEN_UPDATED,
      entity: "ApiToken",
      entityId: tokenId,
      data: { name: result.apiToken.name, type: result.apiToken.type, permissions: result.apiToken.permissions },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/api-keys`)

    return {
      token: {
        ...result.apiToken,
        permissions: Array.isArray(result.apiToken.permissions) ? result.apiToken.permissions : [],
        isExpired: result.apiToken.expiresAt ? result.apiToken.expiresAt < new Date() : false,
      },
    }
  } catch (error) {
    console.error("Error updating API token permissions:", error)
    return { error: "Internal server error" }
  }
}

export async function rotateApiTokenAction(tenantSlug: string, tokenId: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role)) {
      return { error: "Only tenant admins and owners can rotate API tokens" }
    }

    const rl = await rateLimit(`api_token_mutate:${access.tenantId}`, { limit: 20, windowSeconds: 60 })
    if (!rl.success) {
      return { error: "Terlalu banyak permintaan rotasi API key. Coba lagi sebentar." }
    }

    const existing = await db.apiToken.findFirst({
      where: { id: tokenId, ...userApiKeyWhere(access.tenantId) },
    })
    if (!existing) return { error: "API token not found" }

    const plainToken = generateToken()
    const hashedToken = createHash("sha256").update(plainToken).digest("hex")
    const expiresAt = new Date(Date.now() + DEFAULT_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000)

    const updated = await db.apiToken.update({
      where: { id: tokenId },
      data: {
        token: hashedToken,
        expiresAt,
        lastUsedAt: null,
      },
      select: {
        id: true,
        tenantId: true,
        name: true,
        description: true,
        type: true,
        permissions: true,
        lastUsedAt: true,
        expiresAt: true,
        createdAt: true,
      },
    })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.TOKEN_ROTATED,
      entity: "ApiToken",
      entityId: tokenId,
      data: { name: updated.name, type: updated.type },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/api-keys`)

    return {
      token: {
        ...updated,
        permissions: Array.isArray(updated.permissions) ? updated.permissions : [],
        isExpired: false,
      },
      plainToken,
    }
  } catch (error) {
    console.error("Error rotating API token:", error)
    return { error: "Internal server error" }
  }
}

export async function deleteApiTokenAction(tenantSlug: string, tokenId: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role)) {
      return { error: "Only tenant admins and owners can delete API tokens" }
    }

    const token = await db.apiToken.findFirst({
      where: { id: tokenId, ...userApiKeyWhere(access.tenantId) },
    })
    if (!token) return { error: "API token not found" }

    await db.apiToken.delete({ where: { id: tokenId } })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.TOKEN_DELETED,
      entity: "ApiToken",
      entityId: tokenId,
      data: { name: token.name, type: token.type },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/api-keys`)

    return { success: true }
  } catch (error) {
    console.error("Error deleting API token:", error)
    return { error: "Internal server error" }
  }
}
