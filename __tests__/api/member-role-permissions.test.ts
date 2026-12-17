import { beforeEach, describe, expect, it, vi } from "vitest"
import { getServerSession } from "next-auth"
import { db } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"
import { invalidatePermissionCache } from "@/lib/permissions-engine"
import { GET, PUT } from "@/app/api/tenant/[tenant]/member-roles/[roleId]/permissions/route"
import { POST as createRole } from "@/app/api/tenant/[tenant]/member-roles/route"

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/tenant-access", () => ({ getTenantAccess: vi.fn() }))
vi.mock("@/lib/permissions-engine", () => ({ invalidatePermissionCache: vi.fn() }))
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }))

const context = { params: Promise.resolve({ tenant: "workspace", roleId: "r-1" }) }
const permissions = [{ contentTypeSlug: "news", action: "find", conditions: { owner: true } }]

function request(body?: unknown) {
  return new Request("https://test.local/api/tenant/workspace/member-roles/r-1/permissions", body === undefined ? {} : {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

describe("Workspace end-user role permissions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "a-1", role: "user" } })
    vi.mocked(getTenantAccess).mockResolvedValue({ tenantId: "w-1", role: "admin" } as never)
  })

  it("reads assignments only for a role belonging to the current workspace", async () => {
    vi.mocked(db.memberRole.findFirst).mockResolvedValueOnce(null)
    expect((await GET(request(), context)).status).toBe(404)
    expect(db.memberRole.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "r-1", tenantId: "w-1" } }))
  })

  it("replaces assignments within one transaction and invalidates the cache after commit", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 })
    const createMany = vi.fn().mockResolvedValue({ count: 1 })
    vi.mocked(db.$transaction).mockImplementationOnce(async (callback: any) => {
      const role = await callback({
        $queryRaw: vi.fn().mockResolvedValue([{ slug: "guest" }]),
        memberRolePermission: { deleteMany, createMany },
      })
      expect(invalidatePermissionCache).not.toHaveBeenCalled()
      return role
    })

    expect((await PUT(request({ permissions }), context)).status).toBe(200)
    expect(deleteMany).toHaveBeenCalledWith({ where: { memberRoleId: "r-1" } })
    expect(createMany).toHaveBeenCalledWith({ data: [{ ...permissions[0], memberRoleId: "r-1", granted: true }] })
    expect(invalidatePermissionCache).toHaveBeenCalledWith("w-1", "guest")
  })

  it("does not invalidate permissions when a transactional replacement fails", async () => {
    vi.mocked(db.$transaction).mockImplementationOnce(async (callback: any) => callback({
      $queryRaw: vi.fn().mockResolvedValue([{ slug: "guest" }]),
      memberRolePermission: { deleteMany: vi.fn(), createMany: vi.fn().mockRejectedValue(new Error("insert failed")) },
    }))
    expect((await PUT(request({ permissions }), context)).status).toBe(500)
    expect(invalidatePermissionCache).not.toHaveBeenCalled()
  })

  it("persists wildcard grants together with explicit granted:false overrides and owner conditions", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 })
    const createMany = vi.fn().mockResolvedValue({ count: 3 })
    vi.mocked(db.$transaction).mockImplementationOnce(async (callback: any) =>
      callback({
        $queryRaw: vi.fn().mockResolvedValue([{ slug: "vip" }]),
        memberRolePermission: { deleteMany, createMany },
      }),
    )

    const mixed = [
      { contentTypeSlug: "*", action: "find", granted: true },
      { contentTypeSlug: "orders", action: "find", granted: false },
      { contentTypeSlug: "posts", action: "update", granted: true, conditions: { owner: true } },
    ]
    const res = await PUT(request({ permissions: mixed }), context)
    expect(res.status).toBe(200)
    expect(createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ contentTypeSlug: "*", action: "find", granted: true }),
        expect.objectContaining({ contentTypeSlug: "orders", action: "find", granted: false }),
        expect.objectContaining({ contentTypeSlug: "posts", action: "update", granted: true, conditions: { owner: true } }),
      ]),
    })
  })

  it("POST /member-roles seeds explicit deny-all permissions for new custom roles and maps P2002 to 409", async () => {
    vi.mocked(db.memberRole.findFirst).mockResolvedValue(null)
    ;(db.memberRole as unknown as { count: ReturnType<typeof vi.fn> }).count = vi.fn().mockResolvedValue(2)
    const create = vi.fn().mockResolvedValue({ id: "role-new", name: "VIP", slug: "vip" })
    const createMany = vi.fn().mockResolvedValue({ count: 5 })
    vi.mocked(db.$transaction).mockImplementationOnce(async (callback: any) =>
      callback({
        memberRole: { create },
        memberRolePermission: { createMany },
      }),
    )

    const res = await createRole(
      new Request("https://test.local/api/tenant/workspace/member-roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "VIP", slug: "vip" }),
      }) as never,
      { params: Promise.resolve({ tenant: "workspace" }) } as never,
    )
    expect(res.status).toBe(201)
    expect(createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        { memberRoleId: "role-new", contentTypeSlug: "*", action: "find", granted: false },
        { memberRoleId: "role-new", contentTypeSlug: "*", action: "create", granted: false },
        { memberRoleId: "role-new", contentTypeSlug: "*", action: "delete", granted: false },
      ]),
    })

    // Duplicate race P2002 → 409
    vi.mocked(db.$transaction).mockRejectedValueOnce(Object.assign(new Error("Unique failed"), { code: "P2002" }))
    const conflictRes = await createRole(
      new Request("https://test.local/api/tenant/workspace/member-roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "VIP", slug: "vip" }),
      }) as never,
      { params: Promise.resolve({ tenant: "workspace" }) } as never,
    )
    expect(conflictRes.status).toBe(409)
  })
})
