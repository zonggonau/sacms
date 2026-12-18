import { beforeEach, describe, expect, it, vi } from "vitest"

const { db, tenantDb, sendMail } = vi.hoisted(() => ({
  db: { tenant: { findFirst: vi.fn(), findUnique: vi.fn() }, schemaTemplate: { findFirst: vi.fn() } },
  tenantDb: {
    member: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    memberRole: { findFirst: vi.fn() },
    memberSession: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
  },
  sendMail: vi.fn(async () => ({})),
}))
vi.mock("@/lib/database", () => ({ db, getTenantDb: vi.fn(async () => tenantDb) }))
vi.mock("@/lib/mail", () => ({ sendMemberVerificationEmail: sendMail }))
vi.mock("@/lib/permissions-engine", () => ({ ensureSystemRoles: vi.fn() }))

import { DELETE, GET } from "@/app/api/public/[tenant]/auth/sessions/route"
import { POST as resend } from "@/app/api/public/[tenant]/auth/send-email-confirmation/route"
import { POST as register } from "@/app/api/public/[tenant]/auth/register/route"
import { POST as refresh } from "@/app/api/public/[tenant]/auth/refresh/route"
import { PATCH as patchMe } from "@/app/api/public/[tenant]/auth/me/route"
import { hashMemberRefreshToken, signMemberAccessToken } from "@/lib/member-auth"
import { rateLimit } from "@/lib/rate-limit"

const ctx = { params: Promise.resolve({ tenant: "acme" }) }
const req = (method: string, body?: unknown, tenantId = "t1") =>
  new Request("https://sacms.test/x", {
    method,
    headers: { authorization: `Bearer ${signMemberAccessToken({ sub: "m1", email: "a@b.id", tenantId, tenantSlug: "acme", role: "authenticated" }).token}` },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  }) as never

const memberFields = [
  { slug: "telepon", name: "Telepon", type: "phone", required: true, editableBy: "member" },
  { slug: "tier", name: "Tier", type: "text", required: false, editableBy: "admin" },
]

describe("member self-service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("NEXTAUTH_SECRET", "test-member-secret")
    vi.mocked(rateLimit).mockResolvedValue({ success: true, remaining: 9, limit: 10, resetAt: Date.now() + 1000 })
    db.tenant.findFirst.mockResolvedValue({ id: "t1", slug: "acme", status: "active", allowedAuthOrigins: [] })
    db.tenant.findUnique.mockResolvedValue({ allowMemberRegistration: true, requireMemberEmailVerification: false, memberFields, memberDefaultRole: "pasien" })
    tenantDb.memberSession.updateMany.mockResolvedValue({ count: 1 })
    tenantDb.memberSession.findMany.mockResolvedValue([])
    tenantDb.memberRole.findFirst.mockResolvedValue({ slug: "pasien" })
    tenantDb.member.create.mockImplementation(async ({ data }) => ({ id: "m9", ...data }))
  })

  it("lists and revokes only the caller's own sessions", async () => {
    expect((await GET(req("GET"), ctx)).status).toBe(200)
    expect(tenantDb.memberSession.findMany.mock.calls[0][0].where).toMatchObject({ memberId: "m1", tenantId: "t1", revokedAt: null })
    expect(tenantDb.memberSession.findMany.mock.calls[0][0].select.refreshToken).toBeUndefined()

    tenantDb.memberSession.updateMany.mockResolvedValueOnce({ count: 0 })
    expect((await DELETE(req("DELETE", { sessionId: "milik-orang" }), ctx)).status).toBe(404)
    expect(tenantDb.memberSession.updateMany.mock.calls[0][0].where).toMatchObject({ id: "milik-orang", memberId: "m1", tenantId: "t1" })

    await DELETE(req("DELETE", { keepRefreshToken: "now" }), ctx)
    expect(tenantDb.memberSession.updateMany.mock.calls[1][0].where.refreshToken).toEqual({ not: hashMemberRefreshToken("now") })
  })

  it("does not revoke everything on a malformed body, and refuses another workspace's token", async () => {
    expect((await DELETE(req("DELETE", "{rusak"), ctx)).status).toBe(400)
    expect((await DELETE(req("DELETE", { sessionId: 5 }), ctx)).status).toBe(400)
    expect((await DELETE(req("DELETE", undefined, "t2"), ctx)).status).toBe(403)
    expect(tenantDb.memberSession.updateMany).not.toHaveBeenCalled()
  })

  it("resends the confirmation only to unverified members, with the same answer for everyone", async () => {
    const bodies: unknown[] = []
    for (const member of [null, { id: "m1", email: "a@b.id", status: "active" }, { id: "m1", email: "a@b.id", status: "suspended" }, { id: "m1", email: "a@b.id", status: "pending_verification" }]) {
      tenantDb.member.findFirst.mockResolvedValueOnce(member)
      const res = await resend(req("POST", { email: "a@b.id" }), ctx)
      expect(res.status).toBe(200)
      bodies.push(await res.json())
    }
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1)
    expect(sendMail).toHaveBeenCalledTimes(1)
  })

  it("registers with the default role and enforces the member fields", async () => {
    const base = { email: "baru@b.id", password: "rahasia-123" }
    expect((await register(req("POST", base), ctx)).status).toBe(400)
    expect((await register(req("POST", { ...base, metadata: { telepon: "081234567", tier: "gold" } }), ctx)).status).toBe(400)
    expect(tenantDb.member.create).not.toHaveBeenCalled()
    expect((await register(req("POST", { ...base, role: "admin", metadata: { telepon: "081234567" } }), ctx)).status).toBe(201)
    expect(tenantDb.member.create.mock.calls[0][0].data).toMatchObject({ role: "pasien", metadata: { telepon: "081234567" } })
  })

  it("refuses an admin field on PATCH /auth/me", async () => {
    tenantDb.member.findFirst.mockResolvedValue({ id: "m1", status: "active", metadata: { tier: "silver" } })
    expect((await patchMe(req("PATCH", { metadata: { tier: "gold" } }), ctx)).status).toBe(400)
    expect(tenantDb.member.update).not.toHaveBeenCalled()
  })

  it("rotate:false leaves the refresh token usable, but still refuses a revoked or suspended one", async () => {
    const session = { id: "s1", memberId: "m1", tenantId: "t1", revokedAt: null, expiresAt: new Date(Date.now() + 60_000), member: { id: "m1", email: "a@b.id", role: "pasien", status: "active", tenantId: "t1" } }
    tenantDb.memberSession.findFirst.mockResolvedValue(session)
    const res = await refresh(req("POST", { refreshToken: "r1", rotate: false }), ctx)
    expect(await res.json()).toMatchObject({ refreshToken: "r1", accessToken: expect.any(String) })
    expect(tenantDb.memberSession.updateMany).not.toHaveBeenCalled()
    expect(tenantDb.memberSession.create).not.toHaveBeenCalled()

    tenantDb.memberSession.findFirst.mockResolvedValue({ ...session, member: { ...session.member, status: "suspended" } })
    expect((await refresh(req("POST", { refreshToken: "r1", rotate: false }), ctx)).status).toBe(403)
    tenantDb.memberSession.findFirst.mockResolvedValue({ ...session, revokedAt: new Date() })
    expect((await refresh(req("POST", { refreshToken: "r1", rotate: false }), ctx)).status).toBe(401)
  })
})
