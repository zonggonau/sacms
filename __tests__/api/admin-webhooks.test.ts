import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockWebhookFindMany,
  mockWebhookFindUnique,
  mockWebhookUpdate,
  mockWebhookCount,
  mockLogFindMany,
  mockLogCount,
  mockDlqFindMany,
  mockDlqFindUnique,
  mockDlqDelete,
  mockDlqDeleteMany,
  mockDlqCount,
  mockReplayDeadLetter,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockWebhookFindMany: vi.fn(),
  mockWebhookFindUnique: vi.fn(),
  mockWebhookUpdate: vi.fn(),
  mockWebhookCount: vi.fn(),
  mockLogFindMany: vi.fn(),
  mockLogCount: vi.fn(),
  mockDlqFindMany: vi.fn(),
  mockDlqFindUnique: vi.fn(),
  mockDlqDelete: vi.fn(),
  mockDlqDeleteMany: vi.fn(),
  mockDlqCount: vi.fn(),
  mockReplayDeadLetter: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    WEBHOOK_UPDATED: "webhook.updated",
    WEBHOOK_DLQ_REPLAYED: "webhook.dlq_replayed",
    WEBHOOK_DLQ_DELETED: "webhook.dlq_deleted",
    WEBHOOK_DLQ_PURGED: "webhook.dlq_purged",
  },
}))
vi.mock("@/lib/webhooks", () => ({
  replayDeadLetter: mockReplayDeadLetter,
}))
vi.mock("@/lib/database", () => ({
  db: {
    webhook: {
      findMany: mockWebhookFindMany,
      findUnique: mockWebhookFindUnique,
      update: mockWebhookUpdate,
      count: mockWebhookCount,
    },
    webhookLog: {
      findMany: mockLogFindMany,
      count: mockLogCount,
    },
    webhookDeadLetter: {
      findMany: mockDlqFindMany,
      findUnique: mockDlqFindUnique,
      delete: mockDlqDelete,
      deleteMany: mockDlqDeleteMany,
      count: mockDlqCount,
    },
  },
}))

import { GET, POST } from "@/app/api/admin/webhooks/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never)
}

describe("Admin Webhooks API (/api/admin/webhooks)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "admin-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
  })

  it("applies search & status filters, returns totalPages >= 1, and truncates oversized log responses", async () => {
    mockWebhookFindMany.mockResolvedValue([])
    mockWebhookCount
      .mockResolvedValueOnce(0) // filtered webhooks
      .mockResolvedValueOnce(4) // global webhooks
      .mockResolvedValueOnce(3) // active webhooks
      .mockResolvedValueOnce(1) // failing webhooks
    mockLogFindMany.mockResolvedValue([
      {
        id: "log-1",
        event: "content.published",
        payload: { id: "1" },
        response: "x".repeat(12000),
        statusCode: 500,
        success: false,
        duration: 120,
        error: "HTTP 500",
        createdAt: new Date("2026-12-01T00:00:00Z"),
        webhook: {
          id: "wh-1",
          name: "Hook",
          url: "https://example.com/hook",
          tenantId: "t-1",
          tenant: { id: "t-1", name: "Acme", slug: "acme" },
        },
      },
    ])
    mockLogCount
      .mockResolvedValueOnce(1) // filtered logs
      .mockResolvedValueOnce(10) // success logs
      .mockResolvedValueOnce(2) // failed logs
    mockDlqFindMany.mockResolvedValue([])
    mockDlqCount
      .mockResolvedValueOnce(0) // filtered dlq
      .mockResolvedValueOnce(3) // global dlq
      .mockResolvedValueOnce(2) // exhausted/replayed

    const res = await GET(
      makeReq("http://localhost/api/admin/webhooks?search=acme&logStatus=failed&dlqStatus=exhausted&webhookStatus=failing"),
      CTX
    )
    expect(res.status).toBe(200)
    const body = await res.json()

    expect(body.webhooksTotalPages).toBe(1)
    expect(body.dlqTotalPages).toBe(1)
    expect(body.recentLogs[0].responseTruncated).toBe(true)
    expect(body.recentLogs[0].response.length).toBe(8192)
    expect(body.recentLogs[0].webhook.tenant.slug).toBe("acme")
    expect(body.stats.failingWebhooks).toBe(1)
    expect(body.stats.exhaustedOrReplayedDlqCount).toBe(2)
  })

  it("refuses to retry a DLQ entry whose webhook endpoint is disabled", async () => {
    mockDlqFindUnique.mockResolvedValue({
      id: "dlq-1",
      webhookId: "wh-1",
      event: "content.created",
      status: "exhausted",
      webhook: { tenantId: "t-1", enabled: false },
    })

    const res = await POST(
      makeReq("http://localhost/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", deadLetterId: "dlq-1" }),
      }),
      CTX
    )
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain("nonaktif")
    expect(mockReplayDeadLetter).not.toHaveBeenCalled()
  })

  it("purges only exhausted and replayed DLQ entries by default so pending retries stay safe", async () => {
    mockDlqDeleteMany.mockResolvedValue({ count: 5 })

    const res = await POST(
      makeReq("http://localhost/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "purge_dlq" }),
      }),
      CTX
    )
    expect(res.status).toBe(200)
    expect(mockDlqDeleteMany).toHaveBeenCalledWith({
      where: { status: { in: ["exhausted", "replayed"] } },
    })
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "webhook.dlq_purged",
        data: { mode: "exhausted_and_replayed", count: 5 },
      })
    )
  })

  it("supports single DLQ item deletion with audit log", async () => {
    mockDlqFindUnique.mockResolvedValue({
      id: "dlq-9",
      event: "media.uploaded",
      status: "exhausted",
      webhook: { tenantId: "t-1" },
    })
    mockDlqDelete.mockResolvedValue({ id: "dlq-9" })

    const res = await POST(
      makeReq("http://localhost/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_dlq", deadLetterId: "dlq-9" }),
      }),
      CTX
    )
    expect(res.status).toBe(200)
    expect(mockDlqDelete).toHaveBeenCalledWith({ where: { id: "dlq-9" } })
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "webhook.dlq_deleted", entityId: "dlq-9" })
    )
  })

  it("supports admin kill-switch toggle_webhook and circuit-breaker reset_failures", async () => {
    mockWebhookFindUnique.mockResolvedValueOnce({
      id: "wh-2",
      tenantId: "t-2",
      name: "Abusive Hook",
      url: "https://slow.example.com",
      enabled: true,
    })
    mockWebhookUpdate.mockResolvedValueOnce({ id: "wh-2", enabled: false, failureCount: 5 })

    const toggleRes = await POST(
      makeReq("http://localhost/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_webhook", webhookId: "wh-2", enabled: false }),
      }),
      CTX
    )
    expect(toggleRes.status).toBe(200)
    expect(mockWebhookUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "wh-2" }, data: { enabled: false } })
    )

    mockWebhookFindUnique.mockResolvedValueOnce({
      id: "wh-2",
      tenantId: "t-2",
      name: "Abusive Hook",
      failureCount: 5,
    })
    mockWebhookUpdate.mockResolvedValueOnce({ id: "wh-2", enabled: false, failureCount: 0 })

    const resetRes = await POST(
      makeReq("http://localhost/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_failures", webhookId: "wh-2" }),
      }),
      CTX
    )
    expect(resetRes.status).toBe(200)
    expect(mockWebhookUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "wh-2" }, data: { failureCount: 0 } })
    )
  })
})
