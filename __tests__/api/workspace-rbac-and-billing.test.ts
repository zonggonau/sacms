import { describe, it, expect, beforeEach, vi } from "vitest"
import { NextRequest } from "next/server"

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}))

vi.mock("@/lib/tenant-access", () => ({
  getTenantAccess: vi.fn(),
}))

vi.mock("@/lib/audit-log", () => ({
  logAudit: vi.fn(),
}))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true, limit: 60, remaining: 59, resetAt: Date.now() + 60_000 }),
}))

vi.mock("@/lib/database", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    Prisma: { DbNull: null },
  }
})

vi.mock("@/lib/permissions-engine", () => ({
  ensureSystemRoles: vi.fn().mockResolvedValue(undefined),
  invalidatePermissionCache: vi.fn().mockResolvedValue(undefined),
}))

import { getServerSession } from "next-auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { db, getTenantDbById } from "@/lib/database"
import { checkoutSchema } from "@/lib/validations/routes"
import { PUT as putRolePermissions } from "@/app/api/tenant/[tenant]/member-roles/[roleId]/permissions/route"
import { PATCH as patchAppMembersPolicy, POST as postAppMember, GET as getAppMembers } from "@/app/api/tenant/[tenant]/app-members/route"
import { GET as getAuditLogs } from "@/app/api/tenant/[tenant]/audit-logs/route"
import { GET as getSubscriptionsPlans } from "@/app/api/tenant/[tenant]/subscriptions/plans/route"
import { GET as getMembers } from "@/app/api/tenant/[tenant]/members/route"

const mockDb = db as any
const mockGetSession = getServerSession as unknown as ReturnType<typeof vi.fn>
const mockGetAccess = getTenantAccess as unknown as ReturnType<typeof vi.fn>

describe("workspace users, roles, audit-logs & subscriptions security regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetSession.mockResolvedValue({
      user: { id: "admin-1", email: "admin@acme.com", role: "user" },
    })
    mockGetAccess.mockResolvedValue({
      tenantId: "t-1",
      role: "admin",
      tenant: { id: "t-1", slug: "acme", status: "active", plan: "pro" },
    })
  })

  it("checkoutSchema accepts nullish tenantId for AI credits & account checkouts", () => {
    expect(checkoutSchema.safeParse({ planId: "ai_pack_pro", tenantId: null, type: "ai_credits", interval: "year" }).success).toBe(true)
    expect(checkoutSchema.safeParse({ planId: "starter", type: "account", interval: "year" }).success).toBe(true)
  })

  it("persists explicit deny-all rows when saving an empty permission matrix (prevents default fallback bypass)", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 2 })
    const createMany = vi.fn().mockResolvedValue({ count: 5 })
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ slug: "public" }]),
      memberRolePermission: { deleteMany, createMany },
    }
    const tenantDb = await getTenantDbById("t-1")
    ;(tenantDb as any).$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(tx))

    const req = new NextRequest("http://localhost:3000/api/tenant/acme/member-roles/r-1/permissions", {
      method: "PUT",
      body: JSON.stringify({ permissions: [] }),
    })
    const res = await putRolePermissions(req, { params: Promise.resolve({ tenant: "acme", roleId: "r-1" }) })
    expect(res.status).toBe(200)
    expect(createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ memberRoleId: "r-1", contentTypeSlug: "*", action: "find", granted: false }),
        expect.objectContaining({ memberRoleId: "r-1", contentTypeSlug: "*", action: "findOne", granted: false }),
      ]),
    })
  })

  it("rejects viewer on GET /api/tenant/[tenant]/members (enforces minRole: admin)", async () => {
    mockGetAccess.mockResolvedValueOnce({
      tenantId: "t-1",
      role: "viewer",
      tenant: { id: "t-1", slug: "acme", status: "active", plan: "pro" },
    })
    const req = new NextRequest("http://localhost:3000/api/tenant/acme/members")
    const res = await getMembers(req, { params: Promise.resolve({ tenant: "acme" }) })
    expect(res.status).toBe(403)
  })

  it("blocks javascript: redirect URLs in app-members policy, rejects public role, and guards NaN pagination", async () => {
    const badPolicyReq = new NextRequest("http://localhost:3000/api/tenant/acme/app-members", {
      method: "PATCH",
      body: JSON.stringify({ memberEmailConfirmationRedirect: "javascript:alert(1)" }),
    })
    expect((await patchAppMembersPolicy(badPolicyReq, { params: Promise.resolve({ tenant: "acme" }) })).status).toBe(400)

    const publicRoleReq = new NextRequest("http://localhost:3000/api/tenant/acme/app-members", {
      method: "POST",
      body: JSON.stringify({ email: "x@example.com", password: "password123", role: "public" }),
    })
    expect((await postAppMember(publicRoleReq, { params: Promise.resolve({ tenant: "acme" }) })).status).toBe(400)

    const tenantDb = await getTenantDbById("t-1")
    ;(tenantDb as any).member = {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    }
    const nanPageReq = new NextRequest("http://localhost:3000/api/tenant/acme/app-members?page=abc&pageSize=-5")
    const res = await getAppMembers(nanPageReq, { params: Promise.resolve({ tenant: "acme" }) })
    expect(res.status).toBe(200)
    expect((tenantDb as any).member.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 1 }))
  })

  it("scopes audit-logs actor search strictly to current tenant members and sets no-store", async () => {
    mockDb.user = { findMany: vi.fn().mockResolvedValue([]) }
    mockDb.auditLog = {
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    }

    const req = new NextRequest("http://localhost:3000/api/tenant/acme/audit-logs?page=abc&limit=0&search=alice")
    const res = await getAuditLogs(req, { params: Promise.resolve({ tenant: "acme" }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("private, no-store")
    expect(mockDb.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenants: { some: { tenantId: "t-1" } },
        }),
        take: 100,
      }),
    )
  })

  it("requires authentication on GET /api/tenant/[tenant]/subscriptions/plans for non-account tenants", async () => {
    mockGetSession.mockResolvedValueOnce(null)
    const req = new NextRequest("http://localhost:3000/api/tenant/acme/subscriptions/plans")
    const res = await getSubscriptionsPlans(req, { params: Promise.resolve({ tenant: "acme" }) })
    expect(res.status).toBe(401)
  })
})
