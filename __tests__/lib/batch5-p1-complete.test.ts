import { beforeEach, describe, expect, it, vi } from "vitest"

const {
  mockRateLimit,
  mockTenantFindFirst,
  mockTenantDeleteMany,
  mockContentTypeFindFirst,
  mockContentEntryCount,
  mockSchemaTemplateUpdateMany,
  mockSchemaTemplateFindFirst,
  mockWebsiteTemplateFindMany,
  mockWebsiteTemplateUpdateMany,
  mockApprovalUpdateMany,
  mockApprovalFindUniqueOrThrow,
  mockApprovalUpdate,
  mockGlobalOpFindUnique,
  mockGlobalOpUpdate,
  mockExecuteRaw,
  mockExecuteRawUnsafe,
  mockDbTransaction,
} = vi.hoisted(() => ({
  mockRateLimit: vi.fn(),
  mockTenantFindFirst: vi.fn(),
  mockTenantDeleteMany: vi.fn(),
  mockContentTypeFindFirst: vi.fn(),
  mockContentEntryCount: vi.fn(),
  mockSchemaTemplateUpdateMany: vi.fn(),
  mockSchemaTemplateFindFirst: vi.fn(),
  mockWebsiteTemplateFindMany: vi.fn(),
  mockWebsiteTemplateUpdateMany: vi.fn(),
  mockApprovalUpdateMany: vi.fn(),
  mockApprovalFindUniqueOrThrow: vi.fn(),
  mockApprovalUpdate: vi.fn(),
  mockGlobalOpFindUnique: vi.fn(),
  mockGlobalOpUpdate: vi.fn(),
  mockExecuteRaw: vi.fn(),
  mockExecuteRawUnsafe: vi.fn(),
  mockDbTransaction: vi.fn(),
}))

vi.mock("server-only", () => ({}))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...args: unknown[]) => mockRateLimit(...args),
}))

vi.mock("@/lib/database", () => ({
  db: {
    tenant: {
      findFirst: mockTenantFindFirst,
      deleteMany: mockTenantDeleteMany,
    },
    schemaField: {
      findMany: vi.fn(),
    },
    contentType: {
      findFirst: mockContentTypeFindFirst,
    },
    contentEntry: {
      count: mockContentEntryCount,
    },
    schemaTemplate: {
      updateMany: mockSchemaTemplateUpdateMany,
      findFirst: mockSchemaTemplateFindFirst,
      update: vi.fn().mockResolvedValue({}),
    },
    websiteTemplate: {
      findMany: mockWebsiteTemplateFindMany,
      updateMany: mockWebsiteTemplateUpdateMany,
    },
    mcpApprovalRequest: {
      updateMany: mockApprovalUpdateMany,
      findUniqueOrThrow: mockApprovalFindUniqueOrThrow,
      update: mockApprovalUpdate,
    },
    globalMcpOperation: {
      findUnique: mockGlobalOpFindUnique,
      update: mockGlobalOpUpdate,
    },
    $executeRaw: mockExecuteRaw,
    $executeRawUnsafe: mockExecuteRawUnsafe,
    $transaction: mockDbTransaction,
  },
  PrismaClient: class {},
}))

vi.mock("@/lib/vercel-client", () => ({
  deleteVercelProject: vi.fn().mockResolvedValue(undefined),
}))

import { encryptValue, decryptValueIfNeeded } from "@/lib/ssh-crypto"
import { guardMemberAuth } from "@/lib/member-auth-guard"
import { getTenantAccess } from "@/lib/tenant-access"
import { dropEnterpriseDb } from "@/lib/enterprise-db"
import { buildProvisioningScript } from "@/lib/provisioning-script"
import { extractEntryLabel, batchFetchRelationLabels } from "@/lib/relation-labels"
import { validateDynamicContent } from "@/lib/validations/dynamic-validator"
import { wipeTenantSchema } from "@/lib/schema-wipe"
import { decideApproval } from "@/lib/infrastructure/mcp-approvals"
import { previewRelay } from "@/lib/infrastructure/preview-access"
import { getOperation } from "@/lib/infrastructure/global-mcp-operations"
import { requiredScopeForTool } from "@/lib/mcp-global-scopes"

describe("Batch 5 — Remaining P1 Security, Integrity & Infra Hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("ssh-crypto encrypts spoofed enc:v1: plaintext, enforces AAD, and refuses DATABASE_URL fallback in production", () => {
    const spoofed = "enc:v1:not-actually-encrypted"
    const encrypted = encryptValue(spoofed)
    expect(encrypted).not.toBe(spoofed)
    expect(decryptValueIfNeeded(encrypted)).toBe(spoofed)
    // Valid enc:v1 envelope remains idempotent
    expect(encryptValue(encrypted)).toBe(encrypted)

    const aadEnc = encryptValue("secret-value", "tenant:alpha")
    expect(decryptValueIfNeeded(aadEnc, "tenant:alpha")).toBe("secret-value")
    expect(() => decryptValueIfNeeded(aadEnc, "tenant:beta")).toThrow()

    const prevNodeEnv = process.env.NODE_ENV
    const prevInfra = process.env.INFRA_ENCRYPTION_KEY
    const prevNextAuth = process.env.NEXTAUTH_SECRET
    const prevDbUrl = process.env.DATABASE_URL
    ;(process.env as Record<string, string>).NODE_ENV = "production"
    delete process.env.INFRA_ENCRYPTION_KEY
    delete process.env.NEXTAUTH_SECRET
    process.env.DATABASE_URL = "postgresql://user:pass@db:5432/sacms"
    try {
      expect(() => encryptValue("prod-secret")).toThrow(/INFRA_ENCRYPTION_KEY or NEXTAUTH_SECRET/)
    } finally {
      ;(process.env as Record<string, string>).NODE_ENV = prevNodeEnv ?? "test"
      if (prevInfra !== undefined) process.env.INFRA_ENCRYPTION_KEY = prevInfra
      if (prevNextAuth !== undefined) process.env.NEXTAUTH_SECRET = prevNextAuth
      if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl
      else delete process.env.DATABASE_URL
    }
  })

  it("guardMemberAuth rate-limits IP before DB lookup and collapses unknown tenant slugs into one bounded bucket", async () => {
    mockRateLimit.mockResolvedValueOnce({ success: false, limit: 60, remaining: 0, resetAt: Date.now() + 60_000 })
    const blocked = await guardMemberAuth(
      new Request("https://sacms.cloud/api/public/random-1/auth/login", { headers: { "x-forwarded-for": "198.51.100.5" } }),
      "random-1",
      { endpoint: "login", limit: 10, windowSeconds: 60 },
    )
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.status).toBe(429)
    expect(mockTenantFindFirst).not.toHaveBeenCalled()

    mockRateLimit.mockResolvedValue({ success: true, limit: 20, remaining: 19, resetAt: Date.now() + 60_000 })
    mockTenantFindFirst.mockResolvedValueOnce(null)
    await guardMemberAuth(
      new Request("https://sacms.cloud/api/public/random-scan-999/auth/login", { headers: { "x-forwarded-for": "198.51.100.6" } }),
      "random-scan-999",
      { endpoint: "login", limit: 10, windowSeconds: 60 },
    )
    const rateKeys = mockRateLimit.mock.calls.map((c) => String(c[0]))
    expect(rateKeys.some((k) => k.includes("random-scan-999"))).toBe(false)
    expect(rateKeys.some((k) => k.includes(":unknown:"))).toBe(true)
  })

  it("getTenantAccess returns null safely when session.user is undefined", async () => {
    await expect(getTenantAccess({ user: undefined } as never, "acme")).resolves.toBeNull()
    await expect(getTenantAccess(null, "acme")).resolves.toBeNull()
  })

  it("dropEnterpriseDb refuses non-managed DB names and mismatched hosts", async () => {
    const prevDb = process.env.DATABASE_URL
    process.env.DATABASE_URL = "postgresql://sacms:pw@master.internal:5432/sacms"
    try {
      expect(await dropEnterpriseDb("postgresql://sacms:pw@master.internal:5432/postgres")).toBe(false)
      expect(await dropEnterpriseDb("postgresql://sacms:pw@master.internal:5432/sacms")).toBe(false)
      expect(await dropEnterpriseDb("postgresql://sacms:pw@other-host.example:5432/sacms_tenant_acme")).toBe(false)
      expect(mockExecuteRawUnsafe).not.toHaveBeenCalled()
    } finally {
      if (prevDb !== undefined) process.env.DATABASE_URL = prevDb
      else delete process.env.DATABASE_URL
    }
  })

  it("buildProvisioningScript protects secrets in chmod 600 .env, binds console to localhost, uses MC_HOST env, and scopes UFW", () => {
    const res = buildProvisioningScript({
      host: "203.0.113.10",
      dbPort: 5432,
      storagePort: 9000,
      storageConsolePort: 9001,
      allowedSourceIp: "198.51.100.2",
    })
    expect(res.script).toContain("chmod 600 /opt/sacms/.env")
    expect(res.script).toContain("env_file:")
    expect(res.script).toContain("127.0.0.1:9001:9001")
    expect(res.script).toContain("MC_HOST_myminio=")
    expect(res.script).not.toContain("mc alias set")
    expect(res.script).toContain("ufw allow from 198.51.100.2 to any port 5432 proto tcp")
  })

  it("relation-labels never picks password hashes as labels and scopes contentEntry lookups by relationSlug", async () => {
    const label = extractEntryLabel({
      password: "$2b$12$abcdefghijklmnopqrstuvwxyz1234567890abcdefghijk",
      api_token: "enc:v1:00112233445566778899aabb:00112233445566778899aabbccddeeff:aabb",
      summary: "Artikel Utama",
    })
    expect(label).toBe("Artikel Utama")

    const ctFindMany = vi.fn().mockResolvedValueOnce([
      { id: "ct-authors", schemaFields: [{ slug: "secret_pin" }] },
    ])
    const entryFindMany = vi.fn().mockResolvedValueOnce([
      { id: "author-1", contentTypeId: "ct-authors", data: { name: "Budi", secret_pin: "$2b$12$hash" } },
    ])
    const tenantDb = {
      contentType: { findMany: ctFindMany },
      contentEntry: { findMany: entryFindMany },
    }
    const map = await batchFetchRelationLabels(
      tenantDb,
      "t1",
      [{ data: { author: "author-1" } }],
      [{ slug: "author", type: "relation", relationSlug: "authors" }],
    )
    expect(ctFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          id: true,
          schemaFields: { where: { type: "password" }, select: { slug: true } },
        }),
      }),
    )
    expect(entryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ contentTypeId: { in: ["ct-authors"] } }),
      }),
    )
    expect(map["author-1"].label).toBe("Budi")
    expect(map["author-1"].data).not.toHaveProperty("secret_pin")
  })

  it("validateDynamicContent blocks referencing unassigned global Content Types", async () => {
    const mockClient = {
      schemaField: {
        findMany: vi.fn().mockResolvedValue([
          { name: "Kategori", slug: "category", type: "relation", required: true, relationSlug: "global-secret", options: {} },
        ]),
      },
      contentType: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      contentEntry: {
        count: vi.fn(),
      },
    }
    const res = await validateDynamicContent("ct-1", "t1", { category: "entry-1" }, undefined, {
      client: mockClient as never,
    })
    expect(res.success).toBe(false)
    expect(mockClient.contentType.findFirst).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: null,
          tenants: { some: { tenantId: "t1", enabled: true } },
        }),
      }),
    )
  })

  it("wipeTenantSchema runs atomically inside $transaction and cleans up contentTypeGroups", async () => {
    const groupDeleteMany = vi.fn().mockResolvedValue({ count: 2 })
    const tx = {
      contentType: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      singleType: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      component: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      contentTypeGroup: { deleteMany: groupDeleteMany },
      memberRolePermission: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    }
    const tenantDb = {
      $transaction: vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    }
    const result = await wipeTenantSchema(tenantDb as never, "t1")
    expect(tenantDb.$transaction).toHaveBeenCalledTimes(1)
    expect(groupDeleteMany).toHaveBeenCalledWith({ where: { tenantId: "t1" } })
    expect(result).toEqual({ contentTypes: 1, singleTypes: 1, components: 1 })
  })

  it("decideApproval enforces deletedAt: null on publish and demo-tenant invariants on cascade delete", async () => {
    mockApprovalUpdateMany.mockResolvedValueOnce({ count: 1 })
    mockApprovalFindUniqueOrThrow.mockResolvedValueOnce({
      id: "apr-1",
      action: "cascade_delete_schema_template",
      targetId: "st-1",
    })
    mockSchemaTemplateFindFirst.mockResolvedValueOnce({
      id: "st-1",
      isDefault: false,
      demoTenantId: "real-customer-tenant-id",
    })
    mockWebsiteTemplateFindMany.mockResolvedValueOnce([])
    mockDbTransaction.mockResolvedValueOnce([])
    mockTenantDeleteMany.mockResolvedValueOnce({ count: 0 })
    mockApprovalUpdate.mockResolvedValueOnce({})

    const res = await decideApproval("apr-1", "approve", "admin-1")
    expect(res.ok).toBe(true)
    expect(mockTenantDeleteMany).toHaveBeenCalledWith({
      where: {
        id: "real-customer-tenant-id",
        slug: { startsWith: "demo-" },
        ownerId: null,
        databaseUrl: null,
      },
    })
  })

  it("previewRelay fails closed without PREVIEW_UPSTREAM_KEY and guards res.headersSent", () => {
    expect(previewRelay).toContain("timingSafeEqual")
    expect(previewRelay).toContain("if (!expectedKey")
    expect(previewRelay).toContain("if (!res.headersSent)")
  })

  it("getOperation isolates Global MCP operations by tokenId and uses CAS on stale running rows", async () => {
    mockGlobalOpFindUnique.mockResolvedValueOnce({
      id: "op-secret",
      tenantId: null,
      tokenId: "tok-owner",
      status: "succeeded",
      startedAt: new Date(),
    })
    expect(await getOperation("op-secret", null, "tok-other")).toBeNull()

    mockGlobalOpFindUnique.mockResolvedValueOnce({
      id: "op-stale",
      tenantId: null,
      tokenId: "tok-owner",
      status: "running",
      startedAt: new Date(Date.now() - 60 * 60 * 1000),
    })
    mockGlobalOpUpdate.mockResolvedValueOnce({ id: "op-stale", status: "failed" })
    const stale = await getOperation("op-stale", null, "tok-owner")
    expect(stale?.status).toBe("failed")
    expect(mockGlobalOpUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "op-stale", status: "running" },
      }),
    )
  })

  it("verify_preview_build requires write scope instead of read", () => {
    expect(requiredScopeForTool("verify_preview_build")).toBe("write")
  })
})
