import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockQueryRaw,
  mockRedisPing,
  mockRedisScan,
  mockRedisDel,
  mockDlqFindMany,
  mockReplayDeadLetter,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockQueryRaw: vi.fn(),
  mockRedisPing: vi.fn(),
  mockRedisScan: vi.fn(),
  mockRedisDel: vi.fn(),
  mockDlqFindMany: vi.fn(),
  mockReplayDeadLetter: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    CACHE_PURGED: "settings.cache_purged",
    WEBHOOK_DLQ_REPLAYED: "webhook.dlq_replayed",
  },
}))
vi.mock("@/lib/webhooks", () => ({
  replayDeadLetter: mockReplayDeadLetter,
}))
vi.mock("@/lib/redis", () => ({
  getRedis: () => ({
    ping: mockRedisPing,
    scan: mockRedisScan,
    del: mockRedisDel,
  }),
}))
vi.mock("@/lib/database", () => ({
  db: {
    $queryRaw: mockQueryRaw,
    webhookDeadLetter: { findMany: mockDlqFindMany },
  },
}))

import { POST as postQuickAction } from "@/app/api/admin/quick-actions/route"
import { GET as getHealth } from "@/app/api/admin/system/health/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never)
}

describe("Admin Executive Hub Ops (/api/admin/quick-actions & /api/admin/system/health)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "super-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
  })

  it("rejects invalid quick-action payload with 400", async () => {
    const res = await postQuickAction(
      makeReq("http://localhost/api/admin/quick-actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "drop_db" }),
      }),
      CTX
    )
    expect(res.status).toBe(400)
  })

  it("delegates retry_dlq to canonical replayDeadLetter only for pending/retrying enabled webhooks and logs audit", async () => {
    mockDlqFindMany.mockResolvedValue([{ id: "dlq-1" }, { id: "dlq-2" }])
    mockReplayDeadLetter.mockResolvedValueOnce(true).mockResolvedValueOnce(false)

    const res = await postQuickAction(
      makeReq("http://localhost/api/admin/quick-actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_dlq" }),
      }),
      CTX
    )
    expect(res.status).toBe(200)
    expect(mockDlqFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ["pending", "retrying"] },
          webhook: { enabled: true },
        },
      })
    )
    expect(mockReplayDeadLetter).toHaveBeenCalledTimes(2)
    expect(mockReplayDeadLetter).toHaveBeenCalledWith("dlq-1")
    expect(mockReplayDeadLetter).toHaveBeenCalledWith("dlq-2")
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "webhook.dlq_replayed",
        data: expect.objectContaining({ successCount: 1, failedCount: 1 }),
      })
    )
  })

  it("sanitizes raw PostgreSQL driver errors in GET /api/admin/system/health", async () => {
    mockQueryRaw.mockRejectedValueOnce(new Error("postgresql://user:supersecret@db.internal:5432/sacms"))
    mockRedisPing.mockResolvedValueOnce("PONG")

    const res = await getHealth(makeReq("http://localhost/api/admin/system/health"), CTX)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.health.database.status).toBe("down")
    expect(body.health.database.message).toBe("Database connection failed")
    expect(body.health.database.message).not.toContain("supersecret")
  })
})
