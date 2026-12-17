import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const { db, tenantDb, sendMemberVerificationEmailMock, rateLimitMock } = vi.hoisted(() => ({
  db: {
    tenant: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
  tenantDb: {
    member: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    memberRole: {
      findFirst: vi.fn(),
    },
    memberSession: {
      findMany: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
  sendMemberVerificationEmailMock: vi.fn(async () => ({})),
  rateLimitMock: vi.fn(async () => ({ success: true, remaining: 9, resetAt: Date.now() + 60_000 })),
}))

vi.mock("@/lib/database", () => ({
  db,
  getTenantDb: vi.fn(async () => tenantDb),
  getTenantDbById: vi.fn(async () => tenantDb),
}))
vi.mock("@/lib/audit-log", () => ({ logAudit: vi.fn() }))
vi.mock("@/lib/mail", () => ({ sendMemberVerificationEmail: sendMemberVerificationEmailMock }))
vi.mock("@/lib/rate-limit", () => ({ rateLimit: rateLimitMock }))
vi.mock("@/lib/member-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/member-auth")>()
  return {
    ...actual,
    hashMemberPassword: vi.fn(async (pw: string) => `bcrypt:${pw}`),
    verifyMemberPassword: vi.fn(async (pw: string, hash: string) => hash === `bcrypt:${pw}`),
  }
})
vi.mock("@/lib/member-request", () => ({
  resolveMemberRequest: vi.fn(async () => ({
    ok: true as const,
    cors: { "Access-Control-Allow-Origin": "https://app.acme.test" },
    tenant: { id: "tenant-1", slug: "acme" },
    payload: { sub: "mem-1", email: "user@acme.test", tenantId: "tenant-1", tenantSlug: "acme", role: "authenticated", iat: 1, exp: 9999999999 },
  })),
}))
vi.mock("@/lib/api/route-helpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/route-helpers")>()
  return {
    ...actual,
    withStaffAuth: (
      handler: (
        req: Request,
        ctx: { params: Promise<Record<string, string>> },
        auth: {
          access: { tenantId: string; tenant: { id: string; slug: string } }
          session: { user: { id: string; role: string } }
        },
      ) => Promise<Response>,
    ) => (req: Request, ctx: { params: Promise<Record<string, string>> }) =>
      handler(req, ctx, {
        access: { tenantId: "tenant-1", tenant: { id: "tenant-1", slug: "acme" } },
        session: { user: { id: "admin-1", role: "admin" } },
      }),
  }
})

import { GET as listMembers, POST as createMember, PATCH as patchPolicy } from "@/app/api/tenant/[tenant]/app-members/route"
import { GET as getMember, PATCH as updateMember } from "@/app/api/tenant/[tenant]/app-members/[memberId]/route"
import { DELETE as revokeSessions } from "@/app/api/tenant/[tenant]/app-members/[memberId]/sessions/route"
import { POST as resendVerification } from "@/app/api/tenant/[tenant]/app-members/[memberId]/resend-verification/route"
import { POST as bulkAction } from "@/app/api/tenant/[tenant]/app-members/bulk/route"
import { POST as changePassword } from "@/app/api/public/[tenant]/auth/change-password/route"
import { PATCH as patchAuthMe } from "@/app/api/public/[tenant]/auth/me/route"

function jsonReq(url: string, method: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as never
}

describe("Users & Permissions: app-members API & headless member auth hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("NEXTAUTH_SECRET", "test-member-secret")
    rateLimitMock.mockResolvedValue({ success: true, remaining: 9, resetAt: Date.now() + 60_000 })
  })

  it("POST /app-members allows empty optional name, marks active user emailVerified, and maps P2002 to 409", async () => {
    tenantDb.member.findFirst.mockResolvedValue(null)
    tenantDb.member.create.mockResolvedValueOnce({
      id: "mem-new",
      email: "budi@example.com",
      name: null,
      role: "authenticated",
      status: "active",
      emailVerified: new Date(),
    })

    const res = await createMember(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members", "POST", {
        name: "",
        email: "budi@example.com",
        password: "Password123!",
        role: "authenticated",
      }),
      { params: Promise.resolve({ tenant: "acme" }) } as never,
    )
    expect(res.status).toBe(201)
    expect(tenantDb.member.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: null,
          email: "budi@example.com",
          emailVerified: expect.any(Date),
        }),
      }),
    )

    // Race-condition P2002 maps cleanly to 409
    tenantDb.member.create.mockRejectedValueOnce(Object.assign(new Error("Unique failed"), { code: "P2002" }))
    const conflictRes = await createMember(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members", "POST", {
        email: "budi@example.com",
        password: "Password123!",
      }),
      { params: Promise.resolve({ tenant: "acme" }) } as never,
    )
    expect(conflictRes.status).toBe(409)
  })

  it("GET /app-members returns status stats breakdown alongside paginated members", async () => {
    tenantDb.member.findMany.mockResolvedValue([{ id: "m1", email: "a@b.com", status: "active" }])
    tenantDb.member.count.mockResolvedValue(1)
    tenantDb.member.groupBy.mockResolvedValue([
      { status: "active", _count: 4 },
      { status: "pending_verification", _count: 2 },
      { status: "suspended", _count: 1 },
    ])

    const res = await listMembers(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members?page=1&pageSize=25", "GET"),
      { params: Promise.resolve({ tenant: "acme" }) } as never,
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.stats).toEqual({ total: 7, active: 4, pending_verification: 2, suspended: 1 })
  })

  it("PATCH /app-members normalizes & saves allowedAuthOrigins and redirect URLs", async () => {
    db.tenant.update.mockResolvedValue({
      allowMemberRegistration: true,
      requireMemberEmailVerification: true,
      memberEmailConfirmationRedirect: "https://shop.acme.id/verify",
      memberPasswordResetRedirect: "https://shop.acme.id/reset",
      allowedAuthOrigins: ["https://shop.acme.id"],
    })

    const res = await patchPolicy(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members", "PATCH", {
        memberEmailConfirmationRedirect: "https://shop.acme.id/verify",
        memberPasswordResetRedirect: "https://shop.acme.id/reset",
        allowedAuthOrigins: ["https://shop.acme.id/path-ignored", "https://shop.acme.id"],
      }),
      { params: Promise.resolve({ tenant: "acme" }) } as never,
    )
    expect(res.status).toBe(200)
    expect(db.tenant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          allowedAuthOrigins: ["https://shop.acme.id"],
        }),
      }),
    )
  })

  it("PATCH /app-members/[memberId] revokes all active sessions on suspend or password reset and verifies pending users on activation", async () => {
    // 1. Suspend + password reset revokes active sessions
    tenantDb.member.findFirst.mockResolvedValueOnce({
      id: "mem-1",
      tenantId: "tenant-1",
      email: "user@acme.test",
      role: "authenticated",
      status: "active",
      emailVerified: new Date(),
    })
    tenantDb.member.update.mockResolvedValueOnce({
      id: "mem-1",
      email: "user@acme.test",
      role: "authenticated",
      status: "suspended",
      emailVerified: new Date(),
    })
    tenantDb.memberSession.updateMany.mockResolvedValueOnce({ count: 3 })

    const res = await updateMember(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members/mem-1", "PATCH", {
        status: "suspended",
        password: "NewSecurePassword1!",
      }),
      { params: Promise.resolve({ tenant: "acme", memberId: "mem-1" }) } as never,
    )
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.revokedSessions).toBe(3)
    expect(tenantDb.memberSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { memberId: "mem-1", tenantId: "tenant-1", revokedAt: null },
      }),
    )

    // 2. Activating a pending_verification user automatically marks emailVerified & clears reset token
    tenantDb.member.findFirst.mockResolvedValueOnce({
      id: "mem-2",
      tenantId: "tenant-1",
      email: "pending@acme.test",
      role: "authenticated",
      status: "pending_verification",
      emailVerified: null,
    })
    tenantDb.member.update.mockResolvedValueOnce({
      id: "mem-2",
      email: "pending@acme.test",
      role: "authenticated",
      status: "active",
      emailVerified: new Date(),
    })

    const activateRes = await updateMember(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members/mem-2", "PATCH", { status: "active" }),
      { params: Promise.resolve({ tenant: "acme", memberId: "mem-2" }) } as never,
    )
    expect(activateRes.status).toBe(200)
    expect(tenantDb.member.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "active",
          emailVerified: expect.any(Date),
          passwordResetToken: null,
          passwordResetExpires: null,
        }),
      }),
    )
  })

  it("GET /app-members/[memberId] returns sessions and DELETE /sessions revokes them", async () => {
    tenantDb.member.findFirst.mockResolvedValue({ id: "mem-1", email: "user@acme.test" })
    tenantDb.memberSession.findMany.mockResolvedValue([
      { id: "sess-1", ipAddress: "1.2.3.4", userAgent: "Chrome", createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000), revokedAt: null },
    ])
    const getRes = await getMember(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members/mem-1", "GET"),
      { params: Promise.resolve({ tenant: "acme", memberId: "mem-1" }) } as never,
    )
    expect(getRes.status).toBe(200)
    expect((await getRes.json()).sessions).toHaveLength(1)

    tenantDb.memberSession.updateMany.mockResolvedValueOnce({ count: 1 })
    const delRes = await revokeSessions(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members/mem-1/sessions?sessionId=sess-1", "DELETE"),
      { params: Promise.resolve({ tenant: "acme", memberId: "mem-1" }) } as never,
    )
    expect(delRes.status).toBe(200)
    expect(await delRes.json()).toEqual({ ok: true, revokedCount: 1 })
  })

  it("POST /resend-verification generates hashed token and sends email for pending user", async () => {
    tenantDb.member.findFirst.mockResolvedValueOnce({
      id: "mem-2",
      email: "pending@acme.test",
      name: "Pending",
      status: "pending_verification",
      emailVerified: null,
    })
    db.tenant.findUnique.mockResolvedValueOnce({ slug: "acme", name: "Acme" })
    tenantDb.member.update.mockResolvedValueOnce({})

    const res = await resendVerification(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members/mem-2/resend-verification", "POST"),
      { params: Promise.resolve({ tenant: "acme", memberId: "mem-2" }) } as never,
    )
    expect(res.status).toBe(200)
    expect(tenantDb.member.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          passwordResetToken: expect.stringMatching(/^verify:[0-9a-f]{64}$/),
        }),
      }),
    )
    expect(sendMemberVerificationEmailMock).toHaveBeenCalledTimes(1)
  })

  it("POST /app-members/bulk suspends with session revocation and rejects reserved role public", async () => {
    tenantDb.member.updateMany.mockResolvedValueOnce({ count: 2 })
    tenantDb.memberSession.updateMany.mockResolvedValueOnce({ count: 4 })

    const suspendRes = await bulkAction(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members/bulk", "POST", {
        action: "suspend",
        memberIds: ["m1", "m2"],
      }),
      { params: Promise.resolve({ tenant: "acme" }) } as never,
    )
    expect(suspendRes.status).toBe(200)
    expect(await suspendRes.json()).toEqual({ ok: true, count: 2, revokedSessions: 4 })

    const badRoleRes = await bulkAction(
      jsonReq("https://sacms.cloud/api/tenant/acme/app-members/bulk", "POST", {
        action: "set_role",
        memberIds: ["m1"],
        role: "public",
      }),
      { params: Promise.resolve({ tenant: "acme" }) } as never,
    )
    expect(badRoleRes.status).toBe(400)
  })

  it("public change-password stores SHA-256 hashed refreshToken and auth/me rejects javascript: avatar & oversized metadata", async () => {
    tenantDb.member.findFirst.mockResolvedValueOnce({
      id: "mem-1",
      email: "user@acme.test",
      role: "authenticated",
      status: "active",
      passwordHash: "bcrypt:OldPassword1!",
    })
    tenantDb.member.update.mockResolvedValueOnce({})
    tenantDb.memberSession.deleteMany.mockResolvedValueOnce({ count: 1 })
    tenantDb.memberSession.create.mockResolvedValueOnce({})

    const pwRes = await changePassword(
      jsonReq("https://sacms.cloud/api/public/acme/auth/change-password", "POST", {
        currentPassword: "OldPassword1!",
        password: "NewPassword1!",
        passwordConfirmation: "NewPassword1!",
      }),
      { params: Promise.resolve({ tenant: "acme" }) },
    )
    expect(pwRes.status).toBe(200)
    expect(tenantDb.memberSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          refreshToken: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
        }),
      }),
    )

    const xssAvatarRes = await patchAuthMe(
      jsonReq("https://sacms.cloud/api/public/acme/auth/me", "PATCH", {
        avatar: "javascript:alert(1)",
      }),
      { params: Promise.resolve({ tenant: "acme" }) },
    )
    expect(xssAvatarRes.status).toBe(400)

    const hugeMetadataRes = await patchAuthMe(
      jsonReq("https://sacms.cloud/api/public/acme/auth/me", "PATCH", {
        metadata: { blob: "x".repeat(20_000) },
      }),
      { params: Promise.resolve({ tenant: "acme" }) },
    )
    expect(hugeMetadataRes.status).toBe(400)
  })
})
