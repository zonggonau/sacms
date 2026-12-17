import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockQueryRaw,
  mockSystemMetricFindMany,
  mockApiRequestFindMany,
  mockApiRequestCount,
  mockTenantFindMany,
  mockCollectSystemMetrics,
  mockGetResolvedMidtransConfig,
  mockRedisPing,
  mockRunContaboAction,
  mockEnableContaboBackup,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockQueryRaw: vi.fn(),
  mockSystemMetricFindMany: vi.fn(),
  mockApiRequestFindMany: vi.fn(),
  mockApiRequestCount: vi.fn(),
  mockTenantFindMany: vi.fn(),
  mockCollectSystemMetrics: vi.fn(),
  mockGetResolvedMidtransConfig: vi.fn(),
  mockRedisPing: vi.fn(),
  mockRunContaboAction: vi.fn(),
  mockEnableContaboBackup: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    VPS_ACTION_EXECUTED: "vps.action_executed",
  },
}))
vi.mock("@/lib/redis", () => ({
  getRedis: () => ({ ping: mockRedisPing }),
}))
vi.mock("@/lib/settings", () => ({
  getResolvedMidtransConfig: mockGetResolvedMidtransConfig,
}))
vi.mock("@/lib/monitoring", () => ({
  collectSystemMetrics: mockCollectSystemMetrics,
}))
vi.mock("@/lib/contabo", () => ({
  runContaboInstanceAction: mockRunContaboAction,
  enableContaboBackupAddon: mockEnableContaboBackup,
}))
vi.mock("@/lib/database", () => ({
  db: {
    $queryRaw: mockQueryRaw,
    systemMetric: { findMany: mockSystemMetricFindMany },
    apiRequest: {
      findMany: mockApiRequestFindMany,
      count: mockApiRequestCount,
    },
    tenant: { findMany: mockTenantFindMany },
  },
}))

import { GET as getRequests } from "@/app/api/admin/monitoring/requests/route"
import { GET as getMetrics } from "@/app/api/admin/monitoring/metrics/route"
import { POST as postVpsAction } from "@/app/api/admin/infrastructure/vps/[instanceId]/actions/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never)
}

describe("Admin Monitoring & VPS Control APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "super-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
  })

  it("clamps pagination, whitelists HTTP method, and resolves tenant names in monitoring requests", async () => {
    mockTenantFindMany
      .mockResolvedValueOnce([{ id: "t-1" }]) // search tenant resolution
      .mockResolvedValueOnce([{ id: "t-1", name: "Acme", slug: "acme" }]) // row enrichment
    mockApiRequestFindMany.mockResolvedValue([
      {
        id: "req-1",
        tenantId: "t-1",
        endpoint: "/api/public/acme/content/posts",
        method: "PUT",
        statusCode: 200,
        duration: 42,
        apiKeyId: null,
        createdAt: new Date("2026-12-01T00:00:00Z"),
      },
    ])
    mockApiRequestCount.mockResolvedValue(1)

    const res = await getRequests(
      makeReq("http://localhost/api/admin/monitoring/requests?page=abc&limit=999999&method=PUT&search=acme"),
      CTX
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.page).toBe(1)
    expect(body.limit).toBe(100)
    expect(body.totalPages).toBe(1)
    expect(body.requests[0].tenant).toEqual({ id: "t-1", name: "Acme", slug: "acme" })
  })

  it("bounds systemMetric.findMany with take: 50 and throttles rapid metric collection", async () => {
    mockQueryRaw.mockResolvedValue([1])
    mockRedisPing.mockResolvedValue("PONG")
    mockGetResolvedMidtransConfig.mockResolvedValue({ serverKey: "k", isProduction: false })
    mockCollectSystemMetrics.mockResolvedValue({
      cpu: 10,
      memory: 40,
      memoryMetadata: {},
      disk: 50,
      diskMetadata: {},
      requests: 5,
      errors: 0,
      timestamp: new Date(),
    })
    mockSystemMetricFindMany.mockResolvedValue([
      { type: "cpu", value: 10, metadata: null, timestamp: new Date() },
    ])

    await getMetrics(makeReq("http://localhost/api/admin/monitoring/metrics"), CTX)
    await getMetrics(makeReq("http://localhost/api/admin/monitoring/metrics"), CTX)

    expect(mockCollectSystemMetrics).toHaveBeenCalledTimes(1)
    expect(mockSystemMetricFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 50 })
    )
  })

  it("rejects non-super_admin and invalid instanceId on VPS actions, and logs VPS_ACTION_EXECUTED", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: { id: "adm-1", role: "admin", email: "admin@sacms.cloud" },
    } as never)

    const forbiddenRes = await postVpsAction(
      makeReq("http://localhost/api/admin/infrastructure/vps/12345/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "shutdown" }),
      }),
      { params: Promise.resolve({ instanceId: "12345" }) }
    )
    expect(forbiddenRes.status).toBe(403)

    const badIdRes = await postVpsAction(
      makeReq("http://localhost/api/admin/infrastructure/vps/-5/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restart" }),
      }),
      { params: Promise.resolve({ instanceId: "-5" }) }
    )
    expect(badIdRes.status).toBe(400)

    mockRunContaboAction.mockResolvedValueOnce({ success: true, data: { status: "ok" } })
    const okRes = await postVpsAction(
      makeReq("http://localhost/api/admin/infrastructure/vps/12345/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restart" }),
      }),
      { params: Promise.resolve({ instanceId: "12345" }) }
    )
    expect(okRes.status).toBe(200)
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "vps.action_executed",
        entityId: "12345",
      })
    )
  })
})
