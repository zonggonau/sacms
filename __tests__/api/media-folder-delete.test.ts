import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/tenant-access", () => ({ getTenantAccess: vi.fn() }))
vi.mock("@/lib/audit-log", () => ({ logAudit: vi.fn(), AuditAction: { MEDIA_DELETED: "MEDIA_DELETED", MEDIA_UPLOADED: "MEDIA_UPLOADED" } }))

// No $transaction on purpose: the route must not use the array form
// (it throws for dedicated-DB tenants). If it does, these tests fail.
const { fakeTenantDb } = vi.hoisted(() => ({
  fakeTenantDb: {
    mediaFolder: { findFirst: vi.fn(), delete: vi.fn() },
    media: { updateMany: vi.fn() },
  },
}))

vi.mock("@/lib/database", () => ({
  getTenantDb: vi.fn().mockResolvedValue(fakeTenantDb),
}))

import { getServerSession } from "next-auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { DELETE } from "@/app/api/tenant/[tenant]/media/folders/route"

const mockSession = vi.mocked(getServerSession)
const mockAccess = vi.mocked(getTenantAccess)

const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) })
const req = (body: unknown) =>
  new Request("https://api.test/x", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as any

const ownerAccess = { role: "owner", tenantId: "tenant1", userId: "user1", tenant: { id: "tenant1", slug: "acme" } }

describe("DELETE /api/tenant/[tenant]/media/folders", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSession.mockResolvedValue({ user: { id: "user1", role: "owner" } } as any)
    mockAccess.mockResolvedValue(ownerAccess as any)
    fakeTenantDb.mediaFolder.findFirst.mockResolvedValue({ id: "f1", name: "Foto" })
    fakeTenantDb.mediaFolder.delete.mockResolvedValue({ id: "f1" })
    fakeTenantDb.media.updateMany.mockResolvedValue({ count: 2 })
  })

  it("moves the folder's media to root, then deletes the folder", async () => {
    const res = await DELETE(req({ folderId: "f1" }), ctx({ tenant: "acme" }))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(fakeTenantDb.media.updateMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant1", folderId: "f1" },
      data: { folderId: null },
    })
    expect(fakeTenantDb.mediaFolder.delete).toHaveBeenCalledWith({ where: { id: "f1" } })
    // Media is moved first so nothing is orphaned if the delete step fails.
    expect(fakeTenantDb.media.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      fakeTenantDb.mediaFolder.delete.mock.invocationCallOrder[0],
    )
  })

  it("returns 404 and changes nothing when the folder is not in this workspace", async () => {
    fakeTenantDb.mediaFolder.findFirst.mockResolvedValue(null)

    const res = await DELETE(req({ folderId: "other" }), ctx({ tenant: "acme" }))

    expect(res.status).toBe(404)
    expect(fakeTenantDb.media.updateMany).not.toHaveBeenCalled()
    expect(fakeTenantDb.mediaFolder.delete).not.toHaveBeenCalled()
  })

  it("rejects a body without folderId", async () => {
    const res = await DELETE(req({}), ctx({ tenant: "acme" }))
    expect(res.status).toBe(400)
    expect(fakeTenantDb.mediaFolder.delete).not.toHaveBeenCalled()
  })
})
