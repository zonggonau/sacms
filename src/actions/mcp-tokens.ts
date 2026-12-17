"use server"

import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { randomBytes, createHash } from "crypto"
import { getTenantAccess } from "@/lib/tenant-access"
import { revalidatePath } from "next/cache"
import { z } from "zod/v4"
import { GLOBAL_MCP_SCOPES, resolveGlobalMcpScopes } from "@/lib/mcp-global-scopes"
import { dropConnectionsForAccessToken } from "@/lib/mcp/oauth/service"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"

const WORKSPACE_MCP_SCOPES = ["read", "write", "delete", "schema", "webhooks", "env"] as const
const MAX_MCP_TOKENS_PER_TENANT = 25

function generateMcpToken(): string {
  return `mcp_${randomBytes(24).toString("hex")}`
}

function generateGlobalSchemaMcpToken(): string {
  return `mcpglobal_${randomBytes(24).toString("hex")}`
}

function isWorkspaceAdmin(role: string, platformRole?: string): boolean {
  return role === "admin" || role === "owner" || platformRole === "super_admin"
}

function extractScopes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((s): s is string => typeof s === "string" && s !== "mcp")
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed.filter((s): s is string => typeof s === "string" && s !== "mcp")
    } catch {
      return []
    }
  }
  return []
}

const createMcpTokenSchema = z.object({
  name: z.string().trim().min(1, "Nama token wajib diisi").max(100),
  description: z.string().trim().max(500).optional(),
  scopes: z.array(z.enum(WORKSPACE_MCP_SCOPES)).min(1, "Pilih minimal satu scope").optional(),
})

export async function getMcpTokensAction(tenantSlug: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role, session.user.role)) {
      return { error: "Hanya Admin dan Owner yang dapat melihat token MCP" }
    }

    const tokens = await db.apiToken.findMany({
      where: { tenantId: access.tenantId, type: "mcp" },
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

    const tokenIds = tokens.map((t) => t.id)
    const oauthRows = tokenIds.length > 0
      ? await db.oAuthToken.findMany({
          where: { accessTokenId: { in: tokenIds } },
          select: { accessTokenId: true },
        })
      : []
    const oauthSet = new Set(oauthRows.map((r) => r.accessTokenId))

    return {
      tokens: tokens.map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        type: t.type,
        permissions: extractScopes(t.permissions),
        isOAuth: oauthSet.has(t.id),
        createdAt: t.createdAt.toISOString(),
        lastUsedAt: t.lastUsedAt ? t.lastUsedAt.toISOString() : null,
        expiresAt: t.expiresAt ? t.expiresAt.toISOString() : null,
        isExpired: t.expiresAt ? t.expiresAt < new Date() : false,
      })),
    }
  } catch (error) {
    console.error("Error fetching MCP tokens:", error)
    return { error: "Internal server error" }
  }
}

export async function createMcpTokenAction(
  tenantSlug: string,
  data: z.infer<typeof createMcpTokenSchema>
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role, session.user.role)) {
      return { error: "Hanya Admin dan Owner yang dapat membuat token MCP" }
    }

    const rl = await rateLimit(`mcp_token_mutate:${access.tenantId}`, { limit: 20, windowSeconds: 60 })
    if (!rl.success) {
      return { error: "Terlalu banyak permintaan pembuatan token MCP. Coba lagi sebentar." }
    }

    const existingCount = await db.apiToken.count({ where: { tenantId: access.tenantId, type: "mcp" } })
    if (existingCount >= MAX_MCP_TOKENS_PER_TENANT) {
      return { error: `Maksimal ${MAX_MCP_TOKENS_PER_TENANT} token MCP per workspace.` }
    }

    const parsed = createMcpTokenSchema.safeParse(data)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Validasi gagal" }
    }

    const { name, description, scopes } = parsed.data
    const effectiveScopes = scopes && scopes.length > 0 ? Array.from(new Set(scopes)) : [...WORKSPACE_MCP_SCOPES]
    const token = generateMcpToken()
    const hashedToken = createHash("sha256").update(token).digest("hex")
    const expiresAt = new Date()
    expiresAt.setDate(expiresAt.getDate() + 90)

    const mcpToken = await db.apiToken.create({
      data: {
        tenantId: access.tenantId,
        name: name.trim(),
        description: description?.trim() || "MCP Server Integration Token",
        token: hashedToken,
        type: "mcp",
        permissions: [...effectiveScopes, "mcp"],
        createdBy: session.user.id,
        expiresAt,
      },
    })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.TOKEN_CREATED,
      entity: "McpToken",
      entityId: mcpToken.id,
      data: { name: mcpToken.name, scopes: effectiveScopes },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/mcp`)

    return {
      success: true,
      plainToken: token,
      token: {
        id: mcpToken.id,
        name: mcpToken.name,
        description: mcpToken.description,
        type: mcpToken.type,
        permissions: effectiveScopes,
        isOAuth: false,
        createdAt: mcpToken.createdAt.toISOString(),
        lastUsedAt: null,
        expiresAt: mcpToken.expiresAt ? mcpToken.expiresAt.toISOString() : null,
      },
    }
  } catch (error) {
    console.error("Error creating MCP token:", error)
    return { error: "Internal server error" }
  }
}

export async function deleteMcpTokenAction(tenantSlug: string, tokenId: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role, session.user.role)) {
      return { error: "Hanya Admin dan Owner yang dapat menghapus token MCP" }
    }

    const token = await db.apiToken.findFirst({
      where: { id: tokenId, tenantId: access.tenantId, type: "mcp" },
    })

    if (!token) return { error: "Token MCP tidak ditemukan" }

    // An OAuth-connected client must not come back through its refresh token.
    await dropConnectionsForAccessToken(tokenId)
    await db.apiToken.delete({
      where: { id: tokenId },
    })

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.TOKEN_DELETED,
      entity: "McpToken",
      entityId: tokenId,
      data: { name: token.name },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/mcp`)

    return { success: true }
  } catch (error) {
    console.error("Error deleting MCP token:", error)
    return { error: "Internal server error" }
  }
}

/**
 * Rotate a manual workspace MCP token: issue a new secret with the same name,
 * scopes, and description, then revoke the old one in the same transaction.
 * Refuses OAuth-managed tokens (which should be disconnected & re-authorized
 * by the client rather than converted into an orphaned static token).
 */
export async function rotateMcpTokenAction(tenantSlug: string, tokenId: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden or Tenant not found" }

    if (!isWorkspaceAdmin(access.role, session.user.role)) {
      return { error: "Hanya Admin dan Owner yang dapat memutar token MCP" }
    }

    const rl = await rateLimit(`mcp_token_mutate:${access.tenantId}`, { limit: 20, windowSeconds: 60 })
    if (!rl.success) {
      return { error: "Terlalu banyak permintaan rotasi token MCP. Coba lagi sebentar." }
    }

    const old = await db.apiToken.findFirst({
      where: { id: tokenId, tenantId: access.tenantId, type: "mcp" },
    })
    if (!old) return { error: "Token MCP tidak ditemukan" }

    const linkedOAuth = await db.oAuthToken.findFirst({
      where: { accessTokenId: old.id },
      select: { id: true },
    })
    if (linkedOAuth) {
      return { error: "Koneksi OAuth 2.1 tidak bisa diputar manual — gunakan tombol Putuskan lalu hubungkan ulang dari client." }
    }

    const token = generateMcpToken()
    const hashedToken = createHash("sha256").update(token).digest("hex")
    const expiresAt = new Date()
    expiresAt.setDate(expiresAt.getDate() + 90)

    const created = await db.$transaction(async (tx) => {
      const fresh = await tx.apiToken.create({
        data: {
          tenantId: access.tenantId,
          name: old.name,
          description: old.description,
          token: hashedToken,
          type: "mcp",
          permissions: old.permissions as any,
          createdBy: session.user.id,
          expiresAt,
        },
      })
      await tx.apiToken.deleteMany({ where: { id: old.id, tenantId: access.tenantId, type: "mcp" } })
      return fresh
    })

    await dropConnectionsForAccessToken(old.id)

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.TOKEN_ROTATED,
      entity: "McpToken",
      entityId: created.id,
      data: { name: created.name, oldTokenId: old.id },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/mcp`)

    return {
      success: true,
      plainToken: token,
      oldTokenId: old.id,
      token: {
        id: created.id,
        name: created.name,
        description: created.description,
        type: created.type,
        permissions: extractScopes(created.permissions),
        isOAuth: false,
        createdAt: created.createdAt.toISOString(),
        lastUsedAt: null,
        expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
      },
    }
  } catch (error) {
    console.error("Error rotating MCP token:", error)
    return { error: "Internal server error" }
  }
}

// ─── Platform "Schema Template" MCP tokens ─────────────────────────────────

const createGlobalMcpTokenSchema = z.object({
  name: z.string().trim().min(1, "Nama token wajib diisi").max(100),
  description: z.string().trim().max(500).optional(),
  scopes: z.array(z.enum(GLOBAL_MCP_SCOPES)).min(1, "Pilih minimal satu cakupan"),
  // Platform-wide tokens always expire.
  expiresInDays: z.number().int().min(1).max(365).default(90),
})

function serializeGlobalMcpToken(token: { id: string; name: string; description: string | null; createdAt: Date; lastUsedAt: Date | null; expiresAt: Date | null; permissions: unknown }) {
  return {
    id: token.id,
    name: token.name,
    description: token.description,
    scopes: resolveGlobalMcpScopes(token.permissions),
    createdAt: token.createdAt.toISOString(),
    lastUsedAt: token.lastUsedAt ? token.lastUsedAt.toISOString() : null,
    expiresAt: token.expiresAt ? token.expiresAt.toISOString() : null,
  }
}

async function requirePlatformSuperAdmin() {
  const session = await getServerSession(authOptions)
  if (!session?.user) return { session: null, error: "Unauthorized" as const }
  if (session.user.role !== "super_admin") return { session: null, error: "Hanya Super Admin yang dapat mengelola token ini" as const }
  return { session, error: null }
}

export async function getGlobalSchemaMcpTokensAction() {
  const { error } = await requirePlatformSuperAdmin()
  if (error) return { error }

  try {
    const tokens = await db.apiToken.findMany({
      where: { tenantId: null, type: "mcp-global-schema" },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
        permissions: true,
      },
    })
    return { tokens: tokens.map(serializeGlobalMcpToken) }
  } catch (error) {
    console.error("Error fetching Schema Template MCP tokens:", error)
    return { error: "Internal server error" }
  }
}

export async function createGlobalSchemaMcpTokenAction(
  data: z.input<typeof createGlobalMcpTokenSchema>,
) {
  const { session, error } = await requirePlatformSuperAdmin()
  if (error) return { error }

  try {
    const parsed = createGlobalMcpTokenSchema.safeParse(data)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Validasi gagal" }
    }

    const { name, description, scopes, expiresInDays } = parsed.data
    const token = generateGlobalSchemaMcpToken()
    const hashedToken = createHash("sha256").update(token).digest("hex")

    const mcpToken = await db.apiToken.create({
      data: {
        tenantId: null,
        name: name.trim(),
        description: description?.trim() || "SaCMS Schema Template MCP Token",
        token: hashedToken,
        type: "mcp-global-schema",
        permissions: resolveGlobalMcpScopes(scopes),
        expiresAt: new Date(Date.now() + expiresInDays * 86400000),
        createdBy: session!.user.id,
      },
    })

    logAudit({
      userId: session!.user.id,
      action: AuditAction.TOKEN_CREATED,
      entity: "GlobalMcpToken",
      entityId: mcpToken.id,
      data: { name: mcpToken.name, scopes: resolveGlobalMcpScopes(scopes) },
    })

    revalidatePath("/admin/developer/mcp")

    return {
      success: true,
      plainToken: token,
      token: serializeGlobalMcpToken(mcpToken),
    }
  } catch (error) {
    console.error("Error creating Schema Template MCP token:", error)
    return { error: "Internal server error" }
  }
}

export async function regenerateGlobalSchemaMcpTokenAction(tokenId: string) {
  const { session, error } = await requirePlatformSuperAdmin()
  if (error) return { error }

  try {
    const token = await db.apiToken.findFirst({
      where: { id: tokenId, tenantId: null, type: "mcp-global-schema" },
    })
    if (!token) return { error: "Token Schema Template MCP tidak ditemukan" }

    const plainToken = generateGlobalSchemaMcpToken()
    const hashedToken = createHash("sha256").update(plainToken).digest("hex")
    // An expired token, or one created before expiry was required, gets 90 days.
    const refreshedExpiry =
      !token.expiresAt || token.expiresAt.getTime() <= Date.now()
        ? new Date(Date.now() + 90 * 86400000)
        : token.expiresAt

    const updated = await db.apiToken.update({
      where: { id: tokenId },
      data: { token: hashedToken, expiresAt: refreshedExpiry, lastUsedAt: null },
    })

    logAudit({
      userId: session!.user.id,
      action: AuditAction.TOKEN_ROTATED,
      entity: "GlobalMcpToken",
      entityId: tokenId,
      data: { name: updated.name },
    })

    revalidatePath("/admin/developer/mcp")

    return {
      success: true,
      plainToken,
      token: serializeGlobalMcpToken(updated),
    }
  } catch (error) {
    console.error("Error regenerating Schema Template MCP token:", error)
    return { error: "Internal server error" }
  }
}

export async function deleteGlobalSchemaMcpTokenAction(tokenId: string) {
  const { session, error } = await requirePlatformSuperAdmin()
  if (error) return { error }

  try {
    const token = await db.apiToken.findFirst({
      where: { id: tokenId, tenantId: null, type: "mcp-global-schema" },
    })
    if (!token) return { error: "Token Schema Template MCP tidak ditemukan" }

    await db.apiToken.delete({ where: { id: tokenId } })

    logAudit({
      userId: session!.user.id,
      action: AuditAction.TOKEN_DELETED,
      entity: "GlobalMcpToken",
      entityId: tokenId,
      data: { name: token.name },
    })

    revalidatePath("/admin/developer/mcp")

    return { success: true }
  } catch (error) {
    console.error("Error deleting Schema Template MCP token:", error)
    return { error: "Internal server error" }
  }
}
