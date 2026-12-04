import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"
import {
  revokeUserSessions,
  isSessionRevoked,
  clearMemorySessionRevocationsForTest,
} from "@/lib/auth-revocation"

const {
  mockUserFindMany,
  mockUserFindUnique,
  mockUserFindFirst,
  mockUserCount,
  mockUserCreate,
  mockUserUpdate,
  mockUserDelete,
  mockTenantMemberFindMany,
  mockOverrideFindUnique,
  mockOverrideFindMany,
  mockOverrideUpsert,
  mockSessionDeleteMany,
  mockVerificationTokenDeleteMany,
  mockPermissionFindUnique,
  mockPermissionDelete,
  mockTransaction,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockUserFindMany: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockUserFindFirst: vi.fn(),
  mockUserCount: vi.fn(),
  mockUserCreate: vi.fn(),
  mockUserUpdate: vi.fn(),
  mockUserDelete: vi.fn(),
  mockTenantMemberFindMany: vi.fn(),
  mockOverrideFindUnique: vi.fn(),
  mockOverrideFindMany: vi.fn(),
  mockOverrideUpsert: vi.fn(),
  mockSessionDeleteMany: vi.fn(),
  mockVerificationTokenDeleteMany: vi.fn(),
  mockPermissionFindUnique: vi.fn(),
  mockPermissionDelete: vi.fn(),
  mockTransaction: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({
  authOptions: {},
  hashPassword: vi.fn().mockResolvedValue("$2b$12$hashed"),
}))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    USER_CREATED: "user.created",
    USER_UPDATED: "user.updated",
    USER_ROLE_CHANGED: "user.role_changed",
    USER_PASSWORD_RESET: "user.password_reset",
    USER_DELETED: "user.deleted",
    USER_SESSIONS_REVOKED: "user.sessions_revoked",
    USER_OVERRIDE_UPDATED: "user.override_updated",
    RBAC_UPDATED: "rbac.updated",
  },
}))
vi.mock("@/lib/settings", () => ({ isMailConfigured: vi.fn().mockResolvedValue(true) }))
vi.mock("@/lib/mail", () => ({ sendVerificationEmail: vi.fn().mockResolvedValue(undefined) }))
vi.mock("@/lib/redis", () => ({ getRedis: () => null }))
vi.mock("@/lib/database", () => ({
  db: {
    user: {
      findMany: mockUserFindMany,
      findUnique: mockUserFindUnique,
      findFirst: mockUserFindFirst,
      count: mockUserCount,
      create: mockUserCreate,
      update: mockUserUpdate,
      delete: mockUserDelete,
    },
    tenantMember: {
      findMany: mockTenantMemberFindMany,
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    customPlanOverride: {
      findUnique: mockOverrideFindUnique,
      findMany: mockOverrideFindMany,
      upsert: mockOverrideUpsert,
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    session: {
      deleteMany: mockSessionDeleteMany,
    },
    verificationToken: {
      deleteMany: mockVerificationTokenDeleteMany,
      create: vi.fn(),
    },
    permission: {
      findUnique: mockPermissionFindUnique,
      delete: mockPermissionDelete,
    },
    $transaction: mockTransaction,
  },
  evictOwnerMasterInfraCache: vi.fn(),
}))

import { GET as listUsers, POST as createUser } from "@/app/api/admin/users/route"
import { GET as getUserDetail, PATCH as patchUser, DELETE as deleteUser } from "@/app/api/admin/users/[userId]/route"
import { POST as upsertUserOverride } from "@/app/api/admin/users/[userId]/override/route"
import { POST as verifyUser } from "@/app/api/admin/users/[userId]/verify/route"
import { POST as revokeSessionsRoute } from "@/app/api/admin/users/[userId]/revoke-sessions/route"
import { DELETE as deletePermission } from "@/app/api/admin/rbac/permissions/[id]/route"

describe("JWT session revocation helper", () => {
  beforeEach(() => {
    clearMemorySessionRevocationsForTest()
  })

  it("revokes tokens issued before revocation timestamp and allows newer tokens", async () => {
    const t0 = Date.now() - 10_000
    expect(await isSessionRevoked("u-1", t0)).toBe(false)

    await revokeUserSessions("u-1", t0 + 5_000)
    expect(await isSessionRevoked("u-1", t0)).toBe(true)
    expect(await isSessionRevoked("u-1", undefined)).toBe(true)
    expect(await isSessionRevoked("u-1", t0 + 10_000)).toBe(false)
  })
})

describe("Admin Users API hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearMemorySessionRevocationsForTest()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "sa-1", email: "sa@sacms.cloud", role: "super_admin" },
    })
    mockSessionDeleteMany.mockResolvedValue({ count: 1 })
    mockVerificationTokenDeleteMany.mockResolvedValue({ count: 0 })
    mockOverrideFindMany.mockResolvedValue([])
  })

  it("clamps limit to 100 and recovers safely from invalid page parameter", async () => {
    mockUserCount.mockResolvedValue(1)
    mockUserFindMany.mockResolvedValueOnce([
      {
        id: "u-1",
        email: "owner@test.com",
        name: "Owner",
        role: "owner",
        plan: "pro",
        image: null,
        emailVerified: null,
        createdAt: new Date().toISOString(),
        tenants: [{ role: "owner", tenant: { id: "t-1", name: "Acme", slug: "acme", plan: "pro", status: "active" } }],
      },
    ])

    const res = await listUsers(
      new NextRequest("http://localhost/api/admin/users?page=abc&limit=9999&role=legacy&verified=unverified"),
      { params: Promise.resolve({}) },
    )
    expect(res.status).toBe(200)
    expect(mockUserFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 100,
      }),
    )
    const body = await res.json()
    expect(body.pagination.page).toBe(1)
    expect(body.pagination.limit).toBe(100)
    expect(body.users[0].ownedWorkspaceCount).toBe(1)
  })

  it("GET /api/admin/users/[userId] uses restricted tenant select and never exposes tenant secrets", async () => {
    mockUserFindUnique.mockResolvedValueOnce({
      id: "u-1",
      email: "owner@test.com",
      name: "Owner",
      role: "owner",
      plan: "pro",
      tenants: [{ id: "m-1", role: "owner", tenant: { id: "t-1", name: "Acme", slug: "acme", plan: "pro", status: "active" } }],
    })
    mockOverrideFindUnique.mockResolvedValueOnce(null)

    const res = await getUserDetail(new NextRequest("http://localhost/api/admin/users/u-1"), {
      params: Promise.resolve({ userId: "u-1" }),
    })
    expect(res.status).toBe(200)
    expect(mockUserFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          tenants: expect.objectContaining({
            select: expect.objectContaining({
              tenant: { select: { id: true, name: true, slug: true, plan: true, status: true } },
            }),
          }),
        }),
      }),
    )
  })

  it("normalizes email on POST and blocks case-insensitive duplicate email (409)", async () => {
    mockUserFindFirst.mockResolvedValueOnce({ id: "existing-u" })

    const req = new NextRequest("http://localhost/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Budi",
        email: "  Budi@Example.COM ",
        password: "StrongPassword123",
        role: "owner",
      }),
    })
    const res = await createUser(req, { params: Promise.resolve({}) })
    expect(res.status).toBe(409)
    expect(mockUserCreate).not.toHaveBeenCalled()
  })

  it("rejects password < 8 chars on PATCH and revokes active sessions on password reset", async () => {
    mockUserFindUnique.mockResolvedValueOnce({ id: "u-2", email: "u2@test.com", role: "owner" })
    const shortReq = new NextRequest("http://localhost/api/admin/users/u-2", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "short" }),
    })
    const shortRes = await patchUser(shortReq, { params: Promise.resolve({ userId: "u-2" }) })
    expect(shortRes.status).toBe(400)

    mockUserFindUnique.mockResolvedValueOnce({ id: "u-2", email: "u2@test.com", role: "owner" })
    mockUserUpdate.mockResolvedValueOnce({ id: "u-2", email: "u2@test.com", name: "User 2", role: "owner" })
    const okReq = new NextRequest("http://localhost/api/admin/users/u-2", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "NewStrongPassword123!" }),
    })
    const okRes = await patchUser(okReq, { params: Promise.resolve({ userId: "u-2" }) })
    expect(okRes.status).toBe(200)
    const body = await okRes.json()
    expect(body.sessionsRevoked).toBe(true)
    expect(mockSessionDeleteMany).toHaveBeenCalledWith({ where: { userId: "u-2" } })
    expect(await isSessionRevoked("u-2", Date.now() - 10_000)).toBe(true)
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "user.password_reset" }))
  })

  it("blocks deleting sole-owner user with 409 Conflict unless force=true", async () => {
    mockUserFindUnique.mockResolvedValueOnce({ id: "u-sole", email: "sole@test.com", name: "Sole", role: "owner" })
    mockTenantMemberFindMany
      .mockResolvedValueOnce([
        { tenantId: "t-1", tenant: { id: "t-1", name: "Acme Corp", slug: "acme", status: "active" } },
      ])
      .mockResolvedValueOnce([]) // no other owners

    const req = new NextRequest("http://localhost/api/admin/users/u-sole", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmEmail: "sole@test.com" }),
    })
    const res = await deleteUser(req, { params: Promise.resolve({ userId: "u-sole" }) })
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.details.soleOwnedWorkspaces).toHaveLength(1)
    expect(mockTransaction).not.toHaveBeenCalled()
  })

  it("validates user existence, INT4 bounds, and persists maxAiCredits on POST /override", async () => {
    mockUserFindUnique.mockResolvedValueOnce(null)
    const missingRes = await upsertUserOverride(
      new NextRequest("http://localhost/api/admin/users/missing/override", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxWorkspaces: 5 }),
      }),
      { params: Promise.resolve({ userId: "missing" }) },
    )
    expect(missingRes.status).toBe(404)

    mockUserFindUnique.mockResolvedValueOnce({ id: "u-1", email: "u1@test.com" })
    const overflowRes = await upsertUserOverride(
      new NextRequest("http://localhost/api/admin/users/u-1/override", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxAiCredits: 2_147_483_648 }),
      }),
      { params: Promise.resolve({ userId: "u-1" }) },
    )
    expect(overflowRes.status).toBe(400)

    mockUserFindUnique.mockResolvedValueOnce({ id: "u-1", email: "u1@test.com" })
    mockOverrideUpsert.mockResolvedValueOnce({ userId: "u-1", maxWorkspaces: 10, maxAiCredits: 500, note: "VIP" })
    const okRes = await upsertUserOverride(
      new NextRequest("http://localhost/api/admin/users/u-1/override", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxWorkspaces: 10, maxAiCredits: 500, note: "VIP" }),
      }),
      { params: Promise.resolve({ userId: "u-1" }) },
    )
    expect(okRes.status).toBe(200)
    expect(mockOverrideUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ maxWorkspaces: 10, maxAiCredits: 500 }),
      }),
    )
  })

  it("rejects unknown verify actions, blocks self-revoke, and revokes sessions via revoke-sessions", async () => {
    const badRes = await verifyUser(
      new NextRequest("http://localhost/api/admin/users/u-1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "typo_action" }),
      }),
      { params: Promise.resolve({ userId: "u-1" }) },
    )
    expect(badRes.status).toBe(400)

    mockUserFindUnique.mockResolvedValueOnce({
      id: "sa-1",
      email: "sa@sacms.cloud",
      name: "SA",
      role: "super_admin",
      emailVerified: new Date(),
    })
    const selfRevokeRes = await verifyUser(
      new NextRequest("http://localhost/api/admin/users/sa-1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke_verify" }),
      }),
      { params: Promise.resolve({ userId: "sa-1" }) },
    )
    expect(selfRevokeRes.status).toBe(400)

    mockUserFindUnique.mockResolvedValueOnce({ id: "u-9", email: "u9@test.com", role: "owner" })
    const forceLogoutRes = await revokeSessionsRoute(
      new NextRequest("http://localhost/api/admin/users/u-9/revoke-sessions", { method: "POST" }),
      { params: Promise.resolve({ userId: "u-9" }) },
    )
    expect(forceLogoutRes.status).toBe(200)
    expect(await isSessionRevoked("u-9", Date.now() - 5_000)).toBe(true)
  })

  it("protects built-in system RBAC permissions from deletion and returns 404 when missing", async () => {
    mockPermissionFindUnique.mockResolvedValueOnce(null)
    const missingRes = await deletePermission(
      new NextRequest("http://localhost/api/admin/rbac/permissions/missing", { method: "DELETE" }),
      { params: Promise.resolve({ id: "missing" }) },
    )
    expect(missingRes.status).toBe(404)

    mockPermissionFindUnique.mockResolvedValueOnce({ id: "p-1", name: "workspaces.create" })
    const sysRes = await deletePermission(
      new NextRequest("http://localhost/api/admin/rbac/permissions/p-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "p-1" }) },
    )
    expect(sysRes.status).toBe(400)
    expect(mockPermissionDelete).not.toHaveBeenCalled()
  })
})
