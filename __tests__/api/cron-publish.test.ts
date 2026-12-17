import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { db, getTenantDbById } from "@/lib/database"
import { triggerWebhooks } from "@/lib/webhooks"
import { GET } from "../../src/app/api/cron/publish/route"



// Mock webhooks
vi.mock("@/lib/webhooks", () => ({
  triggerWebhooks: vi.fn(),
  executeSyncHooks: vi.fn().mockResolvedValue({ allowed: true }),
  WebhookEvents: {
    CONTENT_PUBLISHED: "content.published",
    BEFORE_PUBLISH: "content.beforePublish",
  },
}))

describe("Scheduled Publishing Cron API", () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getTenantDbById).mockResolvedValue(db)
    process.env = { ...originalEnv, CRON_SECRET: "my_cron_secret" }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it("should return 401 if cron secret in authorization header is wrong", async () => {
    const request = new Request("http://localhost:3000/api/cron/publish", {
      headers: {
        authorization: "Bearer wrong_secret",
      },
    })

    const response = await GET(request)
    expect(response.status).toBe(401)
    
    const body = await response.json()
    expect(body.error).toBe("Unauthorized")
  })

  it("should return 401 if authorization header is missing when CRON_SECRET is set", async () => {
    const request = new Request("http://localhost:3000/api/cron/publish")

    const response = await GET(request)
    expect(response.status).toBe(401)
  })

  it("should return published: 0 if no scheduled entries exist", async () => {
    const request = new Request("http://localhost:3000/api/cron/publish", {
      headers: {
        authorization: "Bearer my_cron_secret",
      },
    })

    // Mock db.tenant.findMany to return a mock tenant
    ;(db.tenant.findMany as any).mockResolvedValue([{ id: "tenant-1", slug: "tenant-1", databaseUrl: "" }])

    // Mock db.contentEntry.findMany to return empty array
    ;(db.contentEntry.findMany as any).mockResolvedValue([])

    const response = await GET(request)
    expect(response.status).toBe(200)

    const body = await response.json()
    expect(body.published).toBe(0)
  })

  it("should publish scheduled entries, create version records, and trigger webhooks", async () => {
    const request = new Request("http://localhost:3000/api/cron/publish", {
      headers: {
        authorization: "Bearer my_cron_secret",
      },
    })

    const mockScheduledEntries = [
      {
        id: "entry-scheduled-1",
        tenantId: "tenant-1",
        contentTypeId: "ct-articles",
        data: { title: "Scheduled Post" },
        status: "SCHEDULED",
        scheduledAt: new Date(Date.now() - 60000), // Scheduled in the past
        contentType: { slug: "articles" },
      },
    ]

    ;(db.tenant.findMany as any).mockResolvedValue([{ id: "tenant-1", slug: "tenant-1", databaseUrl: "" }])
    ;(db.contentEntry.findMany as any).mockResolvedValue([])
    const dedicated = {
      contentEntry: { findMany: vi.fn().mockResolvedValue(mockScheduledEntries), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      contentVersion: { findFirst: vi.fn().mockResolvedValue({ version: 2 }), create: vi.fn() },
      $transaction: vi.fn((run) => run(dedicated)),
    }
    vi.mocked(getTenantDbById).mockResolvedValue(dedicated as unknown as typeof db)

    const response = await GET(request)
    expect(response.status).toBe(200)

    const body = await response.json()
    expect(body.published).toBe(1)

    // Verify db updates were called correctly
    expect(db.contentType.findFirst).not.toHaveBeenCalled()
    expect(dedicated.contentEntry.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: "entry-scheduled-1", tenantId: "tenant-1", status: "SCHEDULED" }),
      data: expect.objectContaining({
        status: "PUBLISHED",
        scheduledAt: null,
      }),
    })

    // Verify version creation
    expect(dedicated.contentVersion.findFirst).toHaveBeenCalledWith({
      where: { contentEntryId: "entry-scheduled-1" },
      orderBy: { version: "desc" },
    })

    expect(dedicated.contentVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        contentEntryId: "entry-scheduled-1",
        version: 3,
        changeType: "published",
        changedBy: "system",
      }),
    })

    // Verify webhook triggering
    expect(triggerWebhooks).toHaveBeenCalledWith(
      "tenant-1",
      "content.published",
      expect.objectContaining({
        entry: expect.objectContaining({
          id: "entry-scheduled-1",
          contentType: "articles",
          status: "PUBLISHED",
          scheduledPublish: true,
        }),
      })
    )
  })
})
