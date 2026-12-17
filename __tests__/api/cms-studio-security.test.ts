import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { createHash } from "crypto"

vi.mock("server-only", () => ({}))

const mockSession = vi.fn()
vi.mock("next-auth", () => ({
  getServerSession: (...args: any[]) => mockSession(...args),
}))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))

const mockRateLimit = vi.fn()
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...args: any[]) => mockRateLimit(...args),
  RATE_LIMITS: {
    publicApi: { limit: 1000, windowSeconds: 60 },
    auth: { limit: 15, windowSeconds: 60 },
    api: { limit: 300, windowSeconds: 60 },
  },
  getTenantRateLimit: () => ({ limit: 100, windowSeconds: 60 }),
}))

const mockLogAudit = vi.fn()
vi.mock("@/lib/audit-log", () => ({
  logAudit: (...args: any[]) => mockLogAudit(...args),
  AuditAction: {
    CONTENT_CREATED: "content.created",
    CONTENT_UPDATED: "content.updated",
    CONTENT_DELETED: "content.deleted",
    CONTENT_PUBLISHED: "content.published",
    SETTINGS_UPDATED: "settings.updated",
  },
}))

const mockTenantDb = {
  contentType: { findFirst: vi.fn() },
  schemaField: { findMany: vi.fn(async () => []) },
  contentEntry: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  tenantContentTypeAssignment: { findMany: vi.fn() },
  tenantSingleTypeAssignment: { findMany: vi.fn() },
  $transaction: vi.fn(),
}

const mockDb = {
  apiKey: { findUnique: vi.fn() },
  apiToken: { findUnique: vi.fn(), update: vi.fn() },
  tenant: { findFirst: vi.fn(), findUnique: vi.fn() },
  tenantMember: { findFirst: vi.fn() },
  user: { findUnique: vi.fn(), update: vi.fn() },
  ...mockTenantDb,
}

vi.mock("@/lib/database", () => ({
  db: mockDb,
  getTenantDb: vi.fn(async () => mockTenantDb),
  getTenantDbById: vi.fn(async () => mockTenantDb),
}))

const mockCheckPermission = vi.fn()
vi.mock("@/lib/rbac", () => ({
  checkPermission: (...args: any[]) => mockCheckPermission(...args),
  hasPermission: vi.fn(async () => true),
  PERMISSIONS: {
    CONTENT_READ: "content.read",
    CONTENT_UPDATE: "content.update",
    CONTENT_DELETE: "content.delete",
    CONTENT_DELETE_OWN: "content.delete_own",
    CONTENT_PUBLISH: "content.publish",
  },
}))

const mockEnforcePlanLimit = vi.fn()
vi.mock("@/lib/plan-enforcement", () => ({
  enforcePlanLimit: (...args: any[]) => mockEnforcePlanLimit(...args),
  checkApiCallQuota: vi.fn(async () => ({ allowed: true, message: "OK" })),
}))

vi.mock("@/lib/monitoring", () => ({
  logApiRequest: vi.fn(async () => {}),
}))

const mockTriggerWebhooks = vi.fn()
vi.mock("@/lib/webhooks", () => ({
  triggerWebhooks: (...args: any[]) => mockTriggerWebhooks(...args),
  executeSyncHooks: vi.fn(async () => ({ allowed: true })),
  WebhookEvents: {
    BEFORE_CREATE: "beforeCreate",
    BEFORE_UPDATE: "beforeUpdate",
    BEFORE_DELETE: "beforeDelete",
    BEFORE_PUBLISH: "beforePublish",
    CONTENT_CREATED: "content.created",
    CONTENT_UPDATED: "content.updated",
    CONTENT_DELETED: "content.deleted",
    CONTENT_PUBLISHED: "content.published",
  },
}))

vi.mock("@/lib/cache", () => ({
  getCache: vi.fn(async () => null),
  setCache: vi.fn(async () => {}),
  invalidatePattern: vi.fn(async () => {}),
}))

const mockDeleteContentEntry = vi.fn()
const mockTransitionContentEntryStatus = vi.fn()
vi.mock("@/lib/content/entry-service", () => ({
  deleteContentEntry: (...args: any[]) => mockDeleteContentEntry(...args),
  transitionContentEntryStatus: (...args: any[]) => mockTransitionContentEntryStatus(...args),
  snapshotVersion: vi.fn(async () => {}),
  invalidateContentCaches: vi.fn(async () => {}),
}))

vi.mock("@/lib/r2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/r2")>()
  return {
    ...actual,
    deleteFromStorage: vi.fn(async () => {}),
  }
})

function jsonReq(url: string, method: string, body?: unknown, headers?: Record<string, string>) {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}

describe("CMS Studio security & bug-fix regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRateLimit.mockResolvedValue({ success: true, limit: 100, remaining: 99, resetAt: Date.now() + 60_000 })
    mockEnforcePlanLimit.mockResolvedValue({ allowed: true, current: 1, max: 100, planSlug: "pro", message: "OK" })
    mockCheckPermission.mockResolvedValue({ allowed: true })
  })

  describe("SVG upload magic-byte & XSS filter hardening", () => {
    it("allows benign SVGs and blocks obfuscated XSS payloads", async () => {
      const { validateMagicBytes } = await import("@/lib/validations/media")
      expect(
        validateMagicBytes(
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle cx="10" cy="10" r="8" fill="red"/></svg>'),
          "image/svg+xml",
        ),
      ).toBe(true)

      const malicious = [
        '<svg xmlns="http://www.w3.org/2000/svg">\0<script>alert(1)</script></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><![CDATA[<script>alert(1)</script>]]></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript&colon;alert(1)"><rect width="10" height="10"/></a></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><a href="java\tscript:alert(1)"><rect width="10" height="10"/></a></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.example/a.css);</style></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><feImage href="https://evil.example/x.svg"/></svg>',
      ]
      for (const payload of malicious) {
        expect(validateMagicBytes(Buffer.from(payload), "image/svg+xml")).toBe(false)
      }
    })
  })

  describe("Public GraphQL CSRF, fragment permissions & GET rate limit", () => {
    it("rejects write-only API token attempting delete via GraphQL fragment spread", async () => {
      const rawToken = "tok_secret_123"
      const hashed = createHash("sha256").update(rawToken).digest("hex")
      mockDb.apiKey.findUnique.mockResolvedValue(null)
      mockDb.apiToken.findUnique.mockResolvedValue({
        id: "t1",
        tenantId: "ten-1",
        type: "custom",
        permissions: ["read", "write"],
        expiresAt: null,
        tenant: { id: "ten-1", slug: "acme", status: "active" },
      })
      mockTenantDb.tenantContentTypeAssignment.findMany.mockResolvedValue([])
      mockTenantDb.tenantSingleTypeAssignment.findMany.mockResolvedValue([])

      const { POST } = await import("@/app/api/public/[tenant]/graphql/route")
      const res = await POST(
        jsonReq(
          "https://sacms.cloud/api/public/acme/graphql",
          "POST",
          {
            query: `
              mutation DelViaFrag { ...M }
              fragment M on Mutation { deleteArticle(id: "e1") { id } }
            `,
          },
          { authorization: `Bearer ${rawToken}` },
        ),
        { params: Promise.resolve({ tenant: "acme" }) },
      )
      expect(res.status).toBe(403)
      const json = await res.json()
      expect(json.errors[0].message).toContain('"delete"')
      expect(hashed).toHaveLength(64)
    })

    it("rejects cross-origin and non-JSON session-authenticated GraphQL POST requests", async () => {
      mockSession.mockResolvedValue({ user: { id: "u1", role: "user" } })
      const { POST } = await import("@/app/api/public/[tenant]/graphql/route")

      const crossOriginRes = await POST(
        jsonReq(
          "https://sacms.cloud/api/public/acme/graphql",
          "POST",
          { query: "{ __typename }" },
          { origin: "https://evil.example", host: "sacms.cloud" },
        ),
        { params: Promise.resolve({ tenant: "acme" }) },
      )
      expect(crossOriginRes.status).toBe(403)

      const plainTextRes = await POST(
        new NextRequest("https://sacms.cloud/api/public/acme/graphql", {
          method: "POST",
          headers: { "content-type": "text/plain", origin: "https://sacms.cloud", host: "sacms.cloud" },
          body: JSON.stringify({ query: "{ __typename }" }),
        }),
        { params: Promise.resolve({ tenant: "acme" }) },
      )
      expect(plainTextRes.status).toBe(415)
    })

    it("enforces rate limit and Cache-Control: private, no-store on GraphQL GET", async () => {
      mockDb.tenant.findFirst.mockResolvedValue({ id: "ten-1", slug: "acme" })
      const { GET } = await import("@/app/api/public/[tenant]/graphql/route")

      const okRes = await GET(
        new NextRequest("https://sacms.cloud/api/public/acme/graphql"),
        { params: Promise.resolve({ tenant: "acme" }) },
      )
      expect(okRes.status).toBe(200)
      expect(okRes.headers.get("cache-control")).toBe("private, no-store")

      mockRateLimit.mockResolvedValueOnce({ success: false, limit: 1000, remaining: 0, resetAt: Date.now() + 60_000 })
      const rlRes = await GET(
        new NextRequest("https://sacms.cloud/api/public/acme/graphql"),
        { params: Promise.resolve({ tenant: "acme" }) },
      )
      expect(rlRes.status).toBe(429)
    })
  })

  describe("GraphQL resolveMutationCreate password hashing & plan quota", () => {
    it("enforces content_entries limit and hashes & redacts password fields", async () => {
      const schemaFieldDefs = [
        { id: "f1", slug: "title", name: "Title", type: "text", required: true, unique: false, options: null, order: 0 },
        { id: "f2", slug: "secret", name: "Secret", type: "password", required: false, unique: false, options: null, order: 1 },
      ]
      mockTenantDb.contentType.findFirst.mockResolvedValue({
        id: "ct-1",
        slug: "accounts",
        schemaFields: schemaFieldDefs,
      })

      const { resolveMutationCreate } = await import("@/lib/graphql-schema")

      mockEnforcePlanLimit.mockResolvedValueOnce({ allowed: false, message: "Entry quota exceeded" })
      await expect(
        resolveMutationCreate(
          "ten-1",
          "accounts",
          { data: { title: "Alice", secret: "PlainPass123!" } },
          mockTenantDb as any,
          "user-1",
          "editor",
        ),
      ).rejects.toThrow("Entry quota exceeded")

      let persistedData: Record<string, unknown> = {}
      mockTenantDb.$transaction.mockImplementation(async (fn: any) => {
        const tx = {
          contentEntry: {
            create: vi.fn(async ({ data }: any) => {
              persistedData = data.data
              return {
                id: "entry-1",
                data: data.data,
                status: data.status,
                publishedAt: null,
                createdAt: new Date("2026-01-01T00:00:00Z"),
                updatedAt: new Date("2026-01-01T00:00:00Z"),
              }
            }),
            update: vi.fn(async ({ data }: any) => ({
              id: "entry-1",
              data: persistedData,
              status: "DRAFT",
              documentId: data.documentId,
              publishedAt: null,
              createdAt: new Date("2026-01-01T00:00:00Z"),
              updatedAt: new Date("2026-01-01T00:00:00Z"),
            })),
          },
        }
        return fn(tx)
      })

      const created = await resolveMutationCreate(
        "ten-1",
        "accounts",
        { data: { title: "Alice", secret: "PlainPass123!" } },
        mockTenantDb as any,
        "user-1",
        "editor",
      )

      expect(String(persistedData.secret)).toMatch(/^\$2[aby]\$/)
      expect((created as any).secret).toBeUndefined()
      expect(mockTriggerWebhooks).toHaveBeenCalledTimes(1)
      const webhookPayload = mockTriggerWebhooks.mock.calls[0][2]
      expect(webhookPayload.entry.data.secret).toBeUndefined()
    })
  })

  describe("Avatar endpoint CSRF, rate-limit & audit log", () => {
    it("blocks cross-origin DELETE requests and audits authorized deletes", async () => {
      const { DELETE } = await import("@/app/api/user/avatar/route")

      const csrfRes = await DELETE(
        new NextRequest("https://sacms.cloud/api/user/avatar", {
          method: "DELETE",
          headers: { origin: "https://attacker.example", host: "sacms.cloud" },
        }),
      )
      expect(csrfRes.status).toBe(403)
      expect(csrfRes.headers.get("cache-control")).toBe("private, no-store")

      mockSession.mockResolvedValue({ user: { id: "u-1", role: "user" } })
      mockDb.user.findUnique.mockResolvedValue({ image: "/upload/avatars/png/old_1_abc.png" })
      mockDb.user.update.mockResolvedValue({ id: "u-1", name: "User", email: "u@e.com", image: null, role: "user" })

      const okRes = await DELETE(
        new NextRequest("https://sacms.cloud/api/user/avatar", {
          method: "DELETE",
          headers: { origin: "https://sacms.cloud", host: "sacms.cloud" },
        }),
      )
      expect(okRes.status).toBe(200)
      expect(okRes.headers.get("cache-control")).toBe("private, no-store")
      expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({ entity: "UserAvatar", userId: "u-1" }))
    })
  })

  describe("Bulk entries route delegates via entry-service & content purge requires owner", () => {
    it("delegates bulk delete via deleteContentEntry instead of raw updateMany", async () => {
      mockSession.mockResolvedValue({ user: { id: "author-1", role: "user" } })
      mockDb.tenantMember.findFirst.mockResolvedValue({
        tenantId: "ten-1",
        role: "author",
        customPermissions: null,
        tenant: { id: "ten-1", name: "Acme", slug: "acme", plan: "pro", status: "active" },
      })
      mockDeleteContentEntry
        .mockResolvedValueOnce({ ok: true, data: { id: "e1" } })
        .mockResolvedValueOnce({ ok: false, code: "forbidden", message: "Not yours" })

      const { POST } = await import("@/app/api/tenant/[tenant]/content-types/slug/[slug]/entries/bulk/route")
      const res = await POST(
        jsonReq("https://sacms.cloud/api/tenant/acme/content-types/slug/posts/entries/bulk", "POST", {
          ids: ["e1", "e2"],
          action: "delete",
        }),
        { params: Promise.resolve({ tenant: "acme", slug: "posts" }) },
      )
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.count).toBe(1)
      expect(json.failed).toBe(1)
      expect(mockDeleteContentEntry).toHaveBeenCalledTimes(2)
      expect(mockTenantDb.contentEntry.updateMany).not.toHaveBeenCalled()
    })

    it("rejects non-owner purging tenant content", async () => {
      mockSession.mockResolvedValue({ user: { id: "editor-1", role: "user" } })
      mockDb.tenantMember.findFirst.mockResolvedValue({
        tenantId: "ten-1",
        role: "editor",
        customPermissions: null,
        tenant: { id: "ten-1", name: "Acme", slug: "acme", plan: "pro", status: "active" },
      })

      const { DELETE } = await import("@/app/api/tenant/[tenant]/content/route")
      const res = await DELETE(
        jsonReq("https://sacms.cloud/api/tenant/acme/content", "DELETE", { confirm: "PURGE_ALL_CONTENT" }),
        { params: Promise.resolve({ tenant: "acme" }) },
      )
      expect(res.status).toBe(403)
    })
  })

  describe("Suspended workspace actor gate", () => {
    it("blocks tenant members on suspended workspaces while permitting platform staff", async () => {
      const { isWorkspaceActiveForActor } = await import("@/lib/tenant-access")
      expect(
        isWorkspaceActiveForActor(
          { tenant: { id: "t1", name: "T1", slug: "t1", plan: "pro", status: "suspended" } },
          "user",
        ),
      ).toBe(false)
      expect(
        isWorkspaceActiveForActor(
          { tenant: { id: "t1", name: "T1", slug: "t1", plan: "pro", status: "suspended" } },
          "super_admin",
        ),
      ).toBe(true)
    })
  })
})
