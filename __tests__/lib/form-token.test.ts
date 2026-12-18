import { beforeEach, describe, expect, it, vi } from "vitest"

const canPerform = vi.fn()
vi.mock("@/lib/database", () => ({ db: {}, getTenantDb: vi.fn(async () => ({})) }))
vi.mock("@/lib/member-auth", () => ({ verifyMemberAccessToken: vi.fn() }))
vi.mock("@/lib/permissions-engine", () => ({
  canPerform: (...args: unknown[]) => canPerform(...args),
  resolveRoleFromJwt: vi.fn(),
  SYSTEM_ROLES: { PUBLIC: "public", AUTHENTICATED: "authenticated" },
}))

import { authorizeActor, canListPrivateDrafts, type PublicApiActor } from "@/lib/public-api-actor"

const formToken: PublicApiActor = {
  kind: "api-token", tenantId: "t1", tenantSlug: "rsud", accessLevel: "read-only", permissions: ["create"], tokenId: "tok", isApiKey: false,
}

describe("form token (SACMS_FORM_TOKEN)", () => {
  beforeEach(() => canPerform.mockReset())

  it("creates only in a Content Type closed to the Public role", async () => {
    canPerform.mockResolvedValue(false)
    expect(await authorizeActor(formToken, "pengaduan", "create")).toBeNull()
    expect(canPerform).toHaveBeenCalledWith("t1", "public", "pengaduan", "find", {})

    canPerform.mockResolvedValue(true)
    const denied = await authorizeActor(formToken, "posts", "create")
    expect(denied?.status).toBe(403)
    expect(denied?.error).toMatch(/privat/)
  })

  it("cannot read, update or delete anything", async () => {
    canPerform.mockResolvedValue(false)
    for (const action of ["find", "findOne", "update", "delete"] as const) {
      expect((await authorizeActor(formToken, "pengaduan", action))?.status).toBe(403)
    }
  })

  it("lets only the site's own read key list drafts, and only of a private type", async () => {
    const siteKey: PublicApiActor = { ...formToken, permissions: ["read"], managed: true }
    canPerform.mockResolvedValue(false)
    expect(await canListPrivateDrafts(siteKey, "pengaduan")).toBe(true)
    expect(await canListPrivateDrafts({ ...siteKey, managed: false }, "pengaduan")).toBe(false)
    expect(await canListPrivateDrafts({ ...formToken, managed: true }, "pengaduan")).toBe(false)
    expect(await canListPrivateDrafts({ kind: "member", tenantId: "t1", tenantSlug: "rsud", memberId: "m1", roleSlug: "authenticated" }, "pengaduan")).toBe(false)
    expect(await canListPrivateDrafts({ kind: "public", tenantId: "t1", tenantSlug: "rsud", roleSlug: "public" }, "pengaduan")).toBe(false)
    canPerform.mockResolvedValue(true)
    expect(await canListPrivateDrafts(siteKey, "posts")).toBe(false)
  })
})
