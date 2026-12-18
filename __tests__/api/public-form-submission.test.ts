import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { mockDb, createContentEntry } = vi.hoisted(() => ({
  mockDb: {
    tenant: { findFirst: vi.fn() },
    apiKey: { findUnique: vi.fn(), update: vi.fn() },
    apiToken: { findFirst: vi.fn(), update: vi.fn() },
    contentType: { findFirst: vi.fn() },
    contentEntry: { findMany: vi.fn(), count: vi.fn() },
    memberRole: { findFirst: vi.fn(), findMany: vi.fn() },
    $queryRawUnsafe: vi.fn(),
  },
  createContentEntry: vi.fn(),
}))
vi.mock("@/lib/monitoring", () => ({ logApiRequest: vi.fn().mockResolvedValue(undefined) }))
vi.mock("@/lib/database", () => ({ db: mockDb, getTenantDb: vi.fn(async () => mockDb) }))
vi.mock("@/lib/content/entry-service", () => ({ createContentEntry }))

import { GET, POST } from "@/app/api/public/[tenant]/content/[contentType]/route"
import { getCache } from "@/lib/cache"
import { rateLimit } from "@/lib/rate-limit"

const token = (type: string, permissions: string[]) =>
  mockDb.apiToken.findFirst.mockResolvedValue({ id: "tok", tenantId: "t1", type, permissions, expiresAt: null })
const call = (method: "GET" | "POST", slug: string, query = "", body?: unknown) =>
  (method === "GET" ? GET : POST)(
    new NextRequest(`http://localhost/api/public/rsud/content/${slug}${query}`, {
      method, headers: { authorization: "Bearer sacms_live_x" }, ...(body ? { body: JSON.stringify(body) } : {}),
    }),
    { params: Promise.resolve({ tenant: "rsud", contentType: slug }) },
  )

describe("form submissions through the public API", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockDb.tenant.findFirst.mockResolvedValue({ id: "t1", slug: "rsud", status: "active" })
    mockDb.apiKey.findUnique.mockResolvedValue(null)
    mockDb.apiToken.update.mockResolvedValue({})
    mockDb.contentType.findFirst.mockImplementation(async ({ where }) => ({ id: "ct", name: where.slug, slug: where.slug, schemaFields: [], tenants: [] }))
    mockDb.contentEntry.findMany.mockResolvedValue([])
    mockDb.contentEntry.count.mockResolvedValue(0)
    // "pengaduan" is private, everything else follows the public default.
    mockDb.memberRole.findFirst.mockResolvedValue({ id: "r", slug: "public", isSystem: true, permissions: [
      { contentTypeSlug: "*", action: "find", granted: true },
      { contentTypeSlug: "pengaduan", action: "find", granted: false },
    ] })
    vi.mocked(getCache).mockResolvedValue(null)
    vi.mocked(rateLimit).mockResolvedValue({ success: true, remaining: 9, limit: 10, resetAt: Date.now() + 1000 })
    createContentEntry.mockResolvedValue({ ok: true, data: { id: "e1", documentId: "d1", data: {}, status: "DRAFT" } })
  })

  it("stores a form-token submission as DRAFT even when the body asks for PUBLISHED", async () => {
    token("service", ["create"])
    const response = await call("POST", "pengaduan", "", { data: { nama: "Budi" }, status: "PUBLISHED" })
    expect(response.status).toBe(201)
    expect(createContentEntry.mock.calls[0][2]).toMatchObject({ contentTypeSlug: "pengaduan", status: "DRAFT" })
  })

  it("lets the site's own key list drafts of a private type", async () => {
    for (const type of ["service", "preview"]) {
      token(type, ["read"])
      expect((await call("GET", "pengaduan", "?status=DRAFT")).status).toBe(200)
    }
    const queried = JSON.stringify([mockDb.contentEntry.findMany.mock.calls, mockDb.contentEntry.count.mock.calls])
    expect(queried).toContain('"status":"DRAFT"')
  })

  it("lists several statuses, or ALL, in one request and names the valid ones otherwise", async () => {
    token("service", ["read"])
    expect((await call("GET", "pengaduan", "?status=draft,PUBLISHED")).status).toBe(200)
    expect(mockDb.contentEntry.findMany.mock.calls[0][0].where.status).toEqual({ in: ["DRAFT", "PUBLISHED"] })
    expect((await call("GET", "pengaduan", "?status=all")).status).toBe(200)
    expect(mockDb.contentEntry.findMany.mock.calls[1][0].where.status.in).toContain("ARCHIVED")
    const invalid = await call("GET", "pengaduan", "?status=DRAFT,nope")
    expect(invalid.status).toBe(400)
    expect((await invalid.json()).error).toContain("ARCHIVED")
  })

  it("does not let a mixed list smuggle drafts past the permission check", async () => {
    token("read-only", ["read"])
    for (const status of ["PUBLISHED,DRAFT", "all", "nope"]) expect((await call("GET", "pengaduan", "?status=" + status)).status).toBe(403)
  })

  it("refuses drafts of a public type, and drafts for a user-created read key", async () => {
    token("service", ["read"])
    expect((await call("GET", "posts", "?status=DRAFT")).status).toBe(403)
    token("read-only", ["read"])
    expect((await call("GET", "pengaduan", "?status=DRAFT")).status).toBe(403)
  })
})
