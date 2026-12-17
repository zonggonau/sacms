import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockAuditCount,
  mockAuditFindMany,
  mockUserFindMany,
  mockTenantFindMany,
} = vi.hoisted(() => ({
  mockAuditCount: vi.fn(),
  mockAuditFindMany: vi.fn(),
  mockUserFindMany: vi.fn(),
  mockTenantFindMany: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/database", () => ({
  db: {
    auditLog: {
      count: mockAuditCount,
      findMany: mockAuditFindMany,
    },
    user: { findMany: mockUserFindMany },
    tenant: { findMany: mockTenantFindMany },
  },
}))

import { GET } from "@/app/api/admin/audit-logs/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string) {
  return new NextRequest(url)
}

describe("Admin Audit Logs API (/api/admin/audit-logs)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "super-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
  })

  it("clamps pagination, applies date range filters, and resolves actor & tenant identities", async () => {
    mockUserFindMany
      .mockResolvedValueOnce([{ id: "u-1" }]) // search lookup
      .mockResolvedValueOnce([{ id: "u-1", name: "Root", email: "root@sacms.cloud", role: "super_admin" }])
    mockTenantFindMany
      .mockResolvedValueOnce([{ id: "t-1" }]) // search lookup
      .mockResolvedValueOnce([{ id: "t-1", name: "Acme Corp", slug: "acme" }])
    mockAuditCount.mockResolvedValue(1)
    mockAuditFindMany.mockResolvedValue([
      {
        id: "log-1",
        tenantId: "t-1",
        userId: "u-1",
        action: "settings.secret_revealed",
        entity: "PlatformSettingsSecretRevealed",
        entityId: null,
        data: null,
        ipAddress: "203.0.113.10",
        userAgent: "Mozilla/5.0",
        createdAt: new Date("2026-12-03T10:00:00Z"),
      },
    ])

    const res = await GET(
      makeReq("http://localhost/api/admin/audit-logs?page=0&limit=999999&from=2026-12-01&to=2026-12-04&search=root"),
      CTX
    )
    expect(res.status).toBe(200)
    const body = await res.json()

    expect(body.pagination).toEqual({
      total: 1,
      page: 1,
      limit: 100,
      totalPages: 1,
    })
    expect(body.logs[0].actor).toEqual({
      id: "u-1",
      name: "Root",
      email: "root@sacms.cloud",
      role: "super_admin",
    })
    expect(body.logs[0].tenant).toEqual({
      id: "t-1",
      name: "Acme Corp",
      slug: "acme",
    })

    const whereArg = mockAuditFindMany.mock.calls[0][0].where
    expect(whereArg.createdAt.gte).toEqual(new Date("2026-12-01T00:00:00.000Z"))
    expect(whereArg.createdAt.lte).toEqual(new Date("2026-12-04T23:59:59.999Z"))
  })
})
