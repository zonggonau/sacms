import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

vi.mock("server-only", () => ({}))

const {
  mockTenantFindMany,
  mockTenantCount,
  mockTenantFindUnique,
  mockTenantUpdate,
  mockTenantMemberFindFirst,
  mockSubscriptionFindFirst,
  mockOverrideUpsert,
  mockRemoveWorkspace,
  mockLogAudit,
  mockIsEnterpriseTenant,
} = vi.hoisted(() => ({
  mockTenantFindMany: vi.fn(),
  mockTenantCount: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockTenantUpdate: vi.fn(),
  mockTenantMemberFindFirst: vi.fn(),
  mockSubscriptionFindFirst: vi.fn(),
  mockOverrideUpsert: vi.fn(),
  mockRemoveWorkspace: vi.fn(),
  mockLogAudit: vi.fn(),
  mockIsEnterpriseTenant: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/audit-log", () => ({ logAudit: mockLogAudit, AuditAction: { TENANT_UPDATED: "TENANT_UPDATED", TENANT_DELETED: "TENANT_DELETED" } }))
vi.mock("@/lib/workspace-deletion", () => ({ removeWorkspace: mockRemoveWorkspace }))
vi.mock("@/lib/settings", () => ({ getGlobalWorkspaceId: vi.fn().mockResolvedValue("global-id") }))
vi.mock("@/lib/cache", () => ({ invalidatePattern: vi.fn().mockResolvedValue(undefined) }))
vi.mock("@/lib/license", () => ({ isEnterpriseTenant: mockIsEnterpriseTenant }))
vi.mock("@/lib/ssh-crypto", () => ({
  encryptValue: (v: string) => `enc:${v}`,
  decryptValueIfNeeded: (v: string | null) => (v ? v.replace(/^enc:/, "") : null),
}))
vi.mock("@/lib/database", () => ({
  db: {
    tenant: {
      findMany: mockTenantFindMany,
      count: mockTenantCount,
      findUnique: mockTenantFindUnique,
      update: mockTenantUpdate,
    },
    tenantMember: {
      findFirst: mockTenantMemberFindFirst,
    },
    subscription: {
      findFirst: mockSubscriptionFindFirst,
    },
    customPlanOverride: {
      upsert: mockOverrideUpsert,
      findUnique: vi.fn().mockResolvedValue(null),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    contentType: {
      groupBy: vi.fn().mockResolvedValue([]),
    },
    contentEntry: {
      groupBy: vi.fn().mockResolvedValue([]),
    },
  },
  clearTenantDatabaseCooldown: vi.fn(),
  evictOwnerMasterInfraCache: vi.fn(),
}))

import { isTenantLocked } from "@/lib/tenant-lock"
import { GET as listTenants } from "@/app/api/admin/tenants/route"
import { PATCH as patchTenant, DELETE as deleteTenant } from "@/app/api/admin/tenants/[tenantId]/route"
import { POST as upsertOverride } from "@/app/api/admin/tenants/[tenantId]/override/route"

describe("isTenantLocked suspension enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("always locks suspended workspaces even when enterpriseActive is true", async () => {
    mockSubscriptionFindFirst.mockResolvedValueOnce(null)
    mockTenantFindUnique.mockResolvedValueOnce({ status: "suspended" })
    mockTenantMemberFindFirst.mockResolvedValueOnce({ userId: "owner-1" })
    mockIsEnterpriseTenant.mockResolvedValueOnce(true)

    await expect(isTenantLocked("t-suspended")).resolves.toBe(true)
    expect(mockIsEnterpriseTenant).not.toHaveBeenCalled()
  })

  it("allows enterpriseActive to bypass period expiry when status is active", async () => {
    mockSubscriptionFindFirst.mockResolvedValueOnce({ currentPeriodEnd: new Date("2020-01-01T00:00:00Z") })
    mockTenantFindUnique.mockResolvedValueOnce({ status: "active" })
    mockTenantMemberFindFirst.mockResolvedValueOnce({ userId: "owner-1" })
    mockIsEnterpriseTenant.mockResolvedValueOnce(true)

    await expect(isTenantLocked("t-enterprise")).resolves.toBe(false)
  })
})

describe("Admin Tenants API security & pagination hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "sa-1", role: "super_admin", email: "sa@sacms.cloud" },
    })
  })

  it("clamps limit to 100 and never leaks raw databaseUrl, storageConfig, or licenseKey", async () => {
    mockTenantFindMany.mockResolvedValueOnce([
      {
        id: "t-1",
        name: "Acme",
        slug: "acme",
        plan: "pro",
        status: "active",
        databaseUrl: "enc:postgresql://user:supersecret@db.internal:5432/acme",
        createdAt: new Date().toISOString(),
        _count: { members: 2, apiTokens: 1, webhooks: 0 },
        members: [],
        subscriptions: [],
      },
    ])
    mockTenantCount.mockResolvedValueOnce(1)

    const res = await listTenants(
      new NextRequest("http://localhost/api/admin/tenants?limit=9999&status=active&plan=pro"),
      { params: Promise.resolve({}) },
    )
    expect(res.status).toBe(200)
    expect(mockTenantFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 100,
        where: expect.objectContaining({ status: "active", plan: "pro" }),
      }),
    )
    const body = await res.json()
    expect(body.tenants[0].databaseUrl).toBe("••••••••")
    expect(body.tenants[0].storageConfig).toBeUndefined()
    expect(body.tenants[0].licenseKey).toBeUndefined()
  })

  it("rejects deleted status on PATCH and masks databaseUrl in response", async () => {
    mockTenantFindUnique.mockResolvedValueOnce({
      id: "t-1",
      slug: "acme",
      plan: "pro",
      status: "active",
      databaseUrl: null,
    })
    const badReq = new NextRequest("http://localhost/api/admin/tenants/t-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "deleted" }),
    })
    const badRes = await patchTenant(badReq, { params: Promise.resolve({ tenantId: "t-1" }) })
    expect(badRes.status).toBe(400)

    mockTenantFindUnique.mockResolvedValueOnce({
      id: "t-1",
      name: "Acme",
      slug: "acme",
      plan: "pro",
      status: "active",
      databaseUrl: "enc:postgresql://old:pass@host/db",
    })
    mockTenantUpdate.mockResolvedValueOnce({
      id: "t-1",
      name: "Acme Updated",
      slug: "acme",
      plan: "pro",
      status: "suspended",
      databaseUrl: "enc:postgresql://old:pass@host/db",
    })

    const okReq = new NextRequest("http://localhost/api/admin/tenants/t-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "suspended" }),
    })
    const okRes = await patchTenant(okReq, { params: Promise.resolve({ tenantId: "t-1" }) })
    expect(okRes.status).toBe(200)
    const okBody = await okRes.json()
    expect(okBody.tenant.databaseUrl).toBe("••••••••")
    expect(okBody.tenant.storageConfig).toBeUndefined()
    expect(okBody.tenant.licenseKey).toBeUndefined()
  })

  it("returns 404 on override for unknown tenant and rejects INT4 overflow", async () => {
    mockTenantFindUnique.mockResolvedValueOnce({ id: "t-1", slug: "acme" })
    const overflowReq = new NextRequest("http://localhost/api/admin/tenants/t-1/override", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxApiCalls: 2_147_483_648 }),
    })
    const overflowRes = await upsertOverride(overflowReq, { params: Promise.resolve({ tenantId: "t-1" }) })
    expect(overflowRes.status).toBe(400)

    mockTenantFindUnique.mockResolvedValueOnce(null)
    const missingReq = new NextRequest("http://localhost/api/admin/tenants/missing/override", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxApiCalls: 100000 }),
    })
    const missingRes = await upsertOverride(missingReq, { params: Promise.resolve({ tenantId: "missing" }) })
    expect(missingRes.status).toBe(404)
  })

  it("blocks deleting a workspace with active paid subscription unless force=true", async () => {
    mockTenantFindUnique.mockResolvedValueOnce({ id: "t-paid", slug: "paidco", name: "Paid Co" })
    mockSubscriptionFindFirst.mockResolvedValueOnce({
      id: "sub-1",
      plan: "pro",
      status: "active",
      currentPeriodEnd: new Date(Date.now() + 86400_000),
    })

    const res = await deleteTenant(
      new NextRequest("http://localhost/api/admin/tenants/t-paid", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "paidco" }),
      }),
      {
        params: Promise.resolve({ tenantId: "t-paid" }),
      },
    )
    expect(res.status).toBe(409)
    expect(mockRemoveWorkspace).not.toHaveBeenCalled()
  })
})
