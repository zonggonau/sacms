import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/permissions-engine", () => ({
  DEFAULT_PUBLIC_PERMISSIONS: { find: true, findOne: true, create: false, update: false, delete: false },
  DEFAULT_AUTHENTICATED_PERMISSIONS: { find: true, findOne: true, create: true, update: false, delete: false },
  SYSTEM_ROLES: { PUBLIC: "public", AUTHENTICATED: "authenticated" },
  ensureSystemRoles: vi.fn(async () => {}),
  invalidatePermissionCache: vi.fn(async () => {}),
}))

import { resolvePublicAccess, setPublicReadAccess } from "@/lib/content-type-access"

type Perm = { contentTypeSlug: string; action: string; granted: boolean }

function client(byRole: Record<string, Perm[]>) {
  const upserts: (Perm & { role: string })[] = []
  return {
    upserts,
    memberRole: { findFirst: vi.fn(async ({ where }: { where: { slug: string } }) => ({ id: where.slug, permissions: byRole[where.slug] ?? [] })) },
    memberRolePermission: {
      upsert: vi.fn(async ({ create: { memberRoleId, contentTypeSlug, action, granted } }: { create: Perm & { memberRoleId: string } }) =>
        void upserts.push({ role: memberRoleId, contentTypeSlug, action, granted })),
    },
  }
}

describe("read access per Content Type", () => {
  it("defaults form inboxes to private and everything else to public", () => {
    expect(resolvePublicAccess({ slug: "pendaftaran-online" })).toBe("private")
    expect(resolvePublicAccess({ slug: "berita" })).toBe("public")
    expect(resolvePublicAccess({ slug: "pengaduan", publicAccess: "public" })).toBe("public")
    expect(resolvePublicAccess({ slug: "dokter", publicAccess: "private" })).toBe("private")
  })

  it("closes a private type for visitors AND signed-in members, keeping each role's defaults as *", async () => {
    const c = client({})
    await setPublicReadAccess(c as never, "t1", [{ slug: "pengaduan", access: "private" }])
    for (const role of ["public", "authenticated"]) {
      expect(c.upserts.filter((u) => u.role === role && u.contentTypeSlug === "*")).toHaveLength(5)
      expect(c.upserts).toContainEqual({ role, contentTypeSlug: "*", action: "find", granted: true })
      expect(c.upserts).toContainEqual({ role, contentTypeSlug: "pengaduan", action: "find", granted: false })
      expect(c.upserts).toContainEqual({ role, contentTypeSlug: "pengaduan", action: "findOne", granted: false })
    }
    // a member's default right to submit stays
    expect(c.upserts).toContainEqual({ role: "authenticated", contentTypeSlug: "*", action: "create", granted: true })
  })

  it("writes nothing when the access already matches", async () => {
    const star = [{ contentTypeSlug: "*", action: "find", granted: true }]
    const c = client({ public: star, authenticated: star })
    await setPublicReadAccess(c as never, "t1", [{ slug: "berita", access: "public" }])
    expect(c.upserts).toEqual([])
  })

  it("reopens a type that was private", async () => {
    const perms = [{ contentTypeSlug: "*", action: "find", granted: true }, { contentTypeSlug: "faq", action: "find", granted: false }]
    const c = client({ public: perms, authenticated: perms })
    await setPublicReadAccess(c as never, "t1", [{ slug: "faq", access: "public" }])
    expect(c.upserts).toEqual([
      { role: "public", contentTypeSlug: "faq", action: "find", granted: true },
      { role: "authenticated", contentTypeSlug: "faq", action: "find", granted: true },
    ])
  })
})
