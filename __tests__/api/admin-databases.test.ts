import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockQueryRaw,
  mockTenantCount,
  mockTenantFindMany,
  mockTenantFindUnique,
  mockUserCount,
  mockContentCount,
  mockMediaCount,
  mockAuditCount,
  mockRedisPing,
  mockGetTenantDatabaseUrl,
  mockGetTenantDbById,
  mockClearCooldown,
  mockEvictOwnerCache,
  mockGetPoolDiagnostics,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockQueryRaw: vi.fn(),
  mockTenantCount: vi.fn(),
  mockTenantFindMany: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockUserCount: vi.fn(),
  mockContentCount: vi.fn(),
  mockMediaCount: vi.fn(),
  mockAuditCount: vi.fn(),
  mockRedisPing: vi.fn(),
  mockGetTenantDatabaseUrl: vi.fn(),
  mockGetTenantDbById: vi.fn(),
  mockClearCooldown: vi.fn(),
  mockEvictOwnerCache: vi.fn(),
  mockGetPoolDiagnostics: vi.fn(() => ({
    activeClients: 2,
    maxClients: 25,
    connectionLimitPerClient: 3,
    idleTimeoutMs: 600000,
    cooldownCount: 1,
    cooldownRetryMs: 30000,
    ownerInfraCacheSize: 4,
  })),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    DATABASE_TESTED: "database.tested",
    DATABASE_COOLDOWN_CLEARED: "database.cooldown_cleared",
  },
}))
vi.mock("@/lib/redis", () => ({
  getRedis: () => ({ ping: mockRedisPing }),
}))
vi.mock("@/lib/rate-limit", async () => {
  return vi.importActual<typeof import("@/lib/rate-limit")>("@/lib/rate-limit")
})
vi.mock("@/lib/database", () => ({
  db: {
    $queryRaw: mockQueryRaw,
    tenant: {
      count: mockTenantCount,
      findMany: mockTenantFindMany,
      findUnique: mockTenantFindUnique,
    },
    user: { count: mockUserCount },
    contentEntry: { count: mockContentCount },
    media: { count: mockMediaCount },
    auditLog: { count: mockAuditCount },
  },
  getTenantDatabaseUrl: mockGetTenantDatabaseUrl,
  getTenantDbById: mockGetTenantDbById,
  clearTenantDatabaseCooldown: mockClearCooldown,
  evictOwnerMasterInfraCache: mockEvictOwnerCache,
  getTenantPoolDiagnostics: mockGetPoolDiagnostics,
}))

import { GET, POST } from "@/app/api/admin/databases/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never)
}

describe("Admin Databases API (/api/admin/databases)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "admin-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
  })

  it("classifies workspace dedicated, owner master DB, and shared routing without leaking database URLs", async () => {
    mockQueryRaw.mockResolvedValue([{ "?column?": 1 }])
    mockRedisPing.mockResolvedValue("PONG")
    mockTenantCount
      .mockResolvedValueOnce(20) // totalTenants
      .mockResolvedValueOnce(3) // filteredRoutingTotal
      .mockResolvedValueOnce(1) // workspaceDedicatedCount
      .mockResolvedValueOnce(1) // ownerDedicatedCount
      .mockResolvedValueOnce(3) // totalTrackedCount
    mockUserCount.mockResolvedValue(15)
    mockContentCount.mockResolvedValue(500)
    mockMediaCount.mockResolvedValue(80)
    mockAuditCount.mockResolvedValue(1200)
    mockTenantFindMany.mockResolvedValue([
      {
        id: "t-ws",
        name: "WS Override",
        slug: "ws-override",
        plan: "enterprise",
        databaseUrl: "postgresql://secret:pass@db.internal:5432/ws",
        useOwnerInfra: true,
        status: "active",
        createdAt: new Date("2026-12-01T00:00:00Z"),
        owner: null,
        members: [],
      },
      {
        id: "t-owner",
        name: "Owner Master",
        slug: "owner-master",
        plan: "pro",
        databaseUrl: null,
        useOwnerInfra: true,
        status: "active",
        createdAt: new Date("2026-12-01T00:00:00Z"),
        owner: { id: "u-1", masterDatabaseUrl: "postgresql://owner:supersecret@10.0.0.5:5432/master" },
        members: [],
      },
      {
        id: "t-shared",
        name: "Enterprise Shared",
        slug: "ent-shared",
        plan: "enterprise",
        databaseUrl: null,
        useOwnerInfra: false,
        status: "active",
        createdAt: new Date("2026-12-01T00:00:00Z"),
        owner: { id: "u-1", masterDatabaseUrl: "postgresql://owner:supersecret@10.0.0.5:5432/master" },
        members: [],
      },
    ])

    const res = await GET(makeReq("http://localhost/api/admin/databases?mode=all&page=1&limit=20"), CTX)
    expect(res.status).toBe(200)
    const rawText = await res.text()
    expect(rawText).not.toContain("postgresql://")
    expect(rawText).not.toContain("supersecret")

    const body = JSON.parse(rawText)
    expect(body.primaryDb.isolation).toContain("App-Scoped")
    expect(body.primaryDb.isolation).not.toContain("RLS")
    expect(body.poolDiagnostics.activeClients).toBe(2)
    expect(body.poolDiagnostics.cooldownCount).toBe(1)
    expect(body.cache.rateLimits.publicApi.limit).toBe(1000)
    expect(body.enterpriseRouting.dedicatedInstances).toBe(2)
    expect(body.enterpriseRouting.tenants.map((t: { routingMode: string }) => t.routingMode)).toEqual([
      "workspace_dedicated",
      "owner_dedicated",
      "shared",
    ])
  })

  it("tests a dedicated tenant DB and sanitizes driver errors without leaking credentials", async () => {
    mockTenantFindUnique.mockResolvedValue({
      id: "t-ws",
      slug: "ws-override",
      name: "WS Override",
      databaseUrl: "enc:v1:abc",
    })
    mockGetTenantDatabaseUrl.mockResolvedValue("postgresql://user:rawpassword@host.internal:5432/db")
    mockGetTenantDbById.mockResolvedValue({
      $queryRaw: vi.fn().mockRejectedValue(new Error("Can't reach postgresql://user:rawpassword@host.internal:5432/db")),
    })

    const res = await POST(
      makeReq("http://localhost/api/admin/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_tenant_db", tenantId: "t-ws" }),
      }),
      CTX
    )
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.success).toBe(false)
    expect(body.error).not.toContain("rawpassword")
    expect(body.error).not.toContain("host.internal")
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "database.tested", entityId: "t-ws" })
    )
  })

  it("rejects test_tenant_db for shared-pool workspaces and supports clearing cooldowns", async () => {
    mockTenantFindUnique.mockResolvedValueOnce({
      id: "t-shared",
      slug: "ent-shared",
      name: "Shared",
      databaseUrl: null,
    })
    mockGetTenantDatabaseUrl.mockResolvedValueOnce(null)

    const sharedRes = await POST(
      makeReq("http://localhost/api/admin/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_tenant_db", tenantId: "t-shared" }),
      }),
      CTX
    )
    expect(sharedRes.status).toBe(400)

    const clearRes = await POST(
      makeReq("http://localhost/api/admin/databases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear_cooldown" }),
      }),
      CTX
    )
    expect(clearRes.status).toBe(200)
    expect(mockClearCooldown).toHaveBeenCalledWith()
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "database.cooldown_cleared" })
    )
  })
})
