import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    tenant: { findFirst: vi.fn() },
    apiKey: { findUnique: vi.fn() },
    apiToken: { findFirst: vi.fn() },
    contentType: { findFirst: vi.fn() },
    contentEntry: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    member: { findFirst: vi.fn(), findUnique: vi.fn() },
    memberRole: { findFirst: vi.fn(), findMany: vi.fn() },
    $queryRawUnsafe: vi.fn(),
  },
}))
vi.mock("@/lib/monitoring", () => ({ logApiRequest: vi.fn().mockResolvedValue(undefined) }))
vi.mock("@/lib/database", () => ({ db: mockDb, getTenantDb: vi.fn(async () => mockDb) }))

import { GET as list } from "@/app/api/public/[tenant]/content/[contentType]/route"
import { GET as one } from "@/app/api/public/[tenant]/content/[contentType]/[id]/route"
import { getCache, setCache } from "@/lib/cache"
import { rateLimit } from "@/lib/rate-limit"
import { signMemberAccessToken } from "@/lib/member-auth"
import { canPerform, resolveGrant } from "@/lib/permissions-engine"

const bearer = (id: string) => signMemberAccessToken({ sub: id, email: `${id}@a.id`, tenantId: "t1", tenantSlug: "rsud", role: "authenticated" }).token
const request = (path: string, memberId?: string) =>
  new NextRequest(`http://localhost/api/public/rsud/content/${path}`, { headers: memberId ? { authorization: `Bearer ${bearer(memberId)}` } : {} })
const listAs = (memberId: string | undefined, slug: string, query = "") => list(request(slug + query, memberId), { params: Promise.resolve({ tenant: "rsud", contentType: slug }) })
const oneAs = (memberId: string, slug: string) => one(request(`${slug}/e1`, memberId), { params: Promise.resolve({ tenant: "rsud", contentType: slug, id: "e1" }) })

describe("members reading only their own entries", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("NEXTAUTH_SECRET", "test-member-secret")
    mockDb.tenant.findFirst.mockResolvedValue({ id: "t1", slug: "rsud", status: "active" })
    mockDb.member.findFirst.mockImplementation(async ({ where }) => ({ id: where.id, status: "active", role: "authenticated" }))
    mockDb.member.findUnique.mockImplementation(async ({ where }) => ({ id: where.id, tenantId: "t1", status: "active", role: "authenticated" }))
    mockDb.contentType.findFirst.mockImplementation(async ({ where }) => ({ id: "ct", name: where.slug, slug: where.slug, schemaFields: [{ slug: "nama", type: "text" }], tenants: [] }))
    mockDb.contentEntry.findMany.mockResolvedValue([])
    mockDb.contentEntry.findFirst.mockResolvedValue(null)
    mockDb.contentEntry.count.mockResolvedValue(0)
    mockDb.$queryRawUnsafe.mockImplementation(async (sql: string) => (sql.includes("COUNT") ? [{ count: BigInt(0) }] : []))
    mockDb.memberRole.findFirst.mockImplementation(async ({ where }) => ({ id: where.slug, slug: where.slug, isSystem: true, permissions: [
      { contentTypeSlug: "*", action: "find", granted: true, conditions: null },
      { contentTypeSlug: "*", action: "findOne", granted: true, conditions: null },
      ...["find", "findOne"].map((action) => where.slug === "public"
        ? { contentTypeSlug: "pendaftaran", action, granted: false, conditions: null }
        : { contentTypeSlug: "pendaftaran", action, granted: true, conditions: { owner: true } }),
    ] }))
    vi.mocked(getCache).mockResolvedValue(null)
    vi.mocked(rateLimit).mockResolvedValue({ success: true, remaining: 9, limit: 10, resetAt: Date.now() + 1000 })
  })

  it("filters the plain list and its total by the member", async () => {
    expect((await listAs("m1", "pendaftaran", "?status=DRAFT")).status).toBe(200)
    for (const fn of [mockDb.contentEntry.findMany, mockDb.contentEntry.count]) {
      expect(fn.mock.calls[0][0].where).toMatchObject({ createdBy: "m1", status: "DRAFT" })
    }
  })

  it("filters the raw SQL path (search, filters, sorting) by the member too", async () => {
    for (const query of ["?search=budi", "?filters[nama][$eq]=budi", "?sort=nama:asc"]) {
      mockDb.$queryRawUnsafe.mockClear()
      expect((await listAs("m1", "pendaftaran", query)).status, query).toBe(200)
      expect(mockDb.$queryRawUnsafe).toHaveBeenCalledTimes(2)
      for (const [sql, ...params] of mockDb.$queryRawUnsafe.mock.calls) {
        expect(sql).toContain('"createdBy" = $4')
        expect(params[3]).toBe("m1")
        // Every placeholder has a value: the added one did not shift the rest.
        expect(Math.max(...[...sql.matchAll(/\$(\d+)/g)].map((m: RegExpMatchArray) => Number(m[1])))).toBe(params.length)
      }
    }
  })

  it("never shares a cached response between two members", async () => {
    await listAs("m1", "pendaftaran")
    await listAs("m2", "pendaftaran")
    const keys = vi.mocked(getCache).mock.calls.map(([key]) => key).filter((key) => key.startsWith("public_api:"))
    expect(keys).toHaveLength(2)
    expect(keys[0]).toContain("own:m1")
    expect(keys[1]).toContain("own:m2")
    expect(vi.mocked(setCache).mock.calls.filter(([key]) => key.startsWith("public_api:") && !key.includes(":own:"))).toEqual([])
  })

  it("looks a single entry up by owner, whatever its status", async () => {
    expect((await oneAs("m2", "pendaftaran")).status).toBe(404)
    const where = mockDb.contentEntry.findFirst.mock.calls[0][0].where
    expect(where.createdBy).toBe("m2")
    expect(where.status).toBeUndefined()
    await oneAs("m2", "berita")
    expect(mockDb.contentEntry.findFirst.mock.calls[1][0].where).toMatchObject({ status: "PUBLISHED" })
  })

  it("keeps visitors out, and members out of drafts of other types", async () => {
    expect((await listAs(undefined, "pendaftaran")).status).toBeGreaterThanOrEqual(401)
    expect((await listAs("m1", "berita", "?status=DRAFT")).status).toBe(403)
    expect((await listAs("m1", "berita")).status).toBe(200)
  })

  it("denies callers that do not filter by owner (populate, single types)", async () => {
    expect(await resolveGrant("t1", "authenticated", "pendaftaran", "find", mockDb as never)).toBe("own")
    expect(await canPerform("t1", "authenticated", "pendaftaran", "find", mockDb as never)).toBe(false)
  })
})
