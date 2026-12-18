import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/permissions-engine", () => ({
  DEFAULT_PUBLIC_PERMISSIONS: { find: true, findOne: true, create: false, update: false, delete: false },
  SYSTEM_ROLES: { PUBLIC: "public", AUTHENTICATED: "authenticated" },
  ensureSystemRoles: vi.fn(async () => {}),
  invalidatePermissionCache: vi.fn(async () => {}),
}))

import { resolvePublicAccess, setPublicReadAccess } from "@/lib/content-type-access"

function client(permissions: { contentTypeSlug: string; action: string; granted: boolean }[]) {
  const upserts: { contentTypeSlug: string; action: string; granted: boolean }[] = []
  return {
    upserts,
    memberRole: { findFirst: vi.fn(async () => ({ id: "r1", permissions })) },
    memberRolePermission: { upsert: vi.fn(async ({ create: { contentTypeSlug, action, granted } }: { create: { contentTypeSlug: string; action: string; granted: boolean } }) => void upserts.push({ contentTypeSlug, action, granted })) },
  }
}

describe("public read access per Content Type", () => {
  it("defaults form inboxes to private and everything else to public", () => {
    expect(resolvePublicAccess({ slug: "pendaftaran-online" })).toBe("private")
    expect(resolvePublicAccess({ slug: "berita" })).toBe("public")
    expect(resolvePublicAccess({ slug: "pengaduan", publicAccess: "public" })).toBe("public")
    expect(resolvePublicAccess({ slug: "dokter", publicAccess: "private" })).toBe("private")
  })

  it("writes the defaults as * first so closing one type does not close the rest", async () => {
    const c = client([])
    await setPublicReadAccess(c as never, "t1", [{ slug: "pengaduan", access: "private" }])
    expect(c.upserts.filter((u) => u.contentTypeSlug === "*")).toHaveLength(5)
    expect(c.upserts).toContainEqual({ contentTypeSlug: "*", action: "find", granted: true })
    expect(c.upserts).toContainEqual({ contentTypeSlug: "pengaduan", action: "find", granted: false })
    expect(c.upserts).toContainEqual({ contentTypeSlug: "pengaduan", action: "findOne", granted: false })
  })

  it("writes nothing when the access already matches", async () => {
    const c = client([{ contentTypeSlug: "*", action: "find", granted: true }])
    await setPublicReadAccess(c as never, "t1", [{ slug: "berita", access: "public" }])
    expect(c.upserts).toEqual([])
  })

  it("reopens a type that was private", async () => {
    const c = client([{ contentTypeSlug: "*", action: "find", granted: true }, { contentTypeSlug: "faq", action: "find", granted: false }])
    await setPublicReadAccess(c as never, "t1", [{ slug: "faq", access: "public" }])
    expect(c.upserts).toEqual([{ contentTypeSlug: "faq", action: "find", granted: true }])
  })
})
