import { beforeEach, describe, expect, it, vi } from "vitest"

const { db, tenantDb } = vi.hoisted(() => {
  const tenantDb: any = {
    memberRole: { findMany: vi.fn(), create: vi.fn() },
    memberRolePermission: { createMany: vi.fn(), upsert: vi.fn() },
    contentType: { findMany: vi.fn() },
  }
  tenantDb.$transaction = vi.fn(async (fn: any) => fn(tenantDb))
  const db: any = {
    tenant: { findUnique: vi.fn(), update: vi.fn() },
    memberChangeRequest: { findMany: vi.fn(), findFirstOrThrow: vi.fn(), updateMany: vi.fn(), update: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  }
  return { db, tenantDb }
})
vi.mock("@/lib/database", () => ({ db, getTenantDbById: vi.fn(async () => tenantDb) }))
vi.mock("@/lib/audit-log", () => ({ logAudit: vi.fn() }))
vi.mock("@/lib/permissions-engine", async (original) => ({
  ...(await original<typeof import("@/lib/permissions-engine")>()),
  ensureSystemRoles: vi.fn(),
  invalidatePermissionCache: vi.fn(),
}))

import { decideMemberChanges, memberChangesSchema, requestMemberChanges } from "@/lib/member-change-requests"
import { invalidatePermissionCache } from "@/lib/permissions-engine"

const tier = { slug: "tier", name: "Tier", type: "text" as const, required: false, editableBy: "admin" as const }
const telepon = { slug: "telepon", name: "Telepon", type: "phone" as const, required: true, editableBy: "member" as const }
const ask = (changes: unknown) => requestMemberChanges({ tenantId: "t1", reason: "butuh", changes: memberChangesSchema.parse(changes) })
const approve = (changes: unknown) => {
  db.memberChangeRequest.findFirstOrThrow.mockResolvedValue({ id: "r1", changes })
  return decideMemberChanges({ tenantId: "t1", id: "r1", decision: "approve", userId: "u1" })
}
const rule = (over = {}) => ({ role: "authenticated", contentTypeSlug: "pendaftaran", actions: ["find", "findOne"], access: "own", ...over })

describe("member changes proposed by an agent", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    db.tenant.findUnique.mockResolvedValue({ slug: "acme", memberFields: [tier], memberDefaultRole: "authenticated" })
    db.memberChangeRequest.updateMany.mockResolvedValue({ count: 1 })
    db.memberChangeRequest.create.mockResolvedValue({ id: "r1" })
    tenantDb.memberRole.findMany.mockResolvedValue([
      { id: "pub", slug: "public", permissions: [] },
      { id: "auth", slug: "authenticated", permissions: [] },
    ])
    tenantDb.memberRole.create.mockResolvedValue({ id: "new" })
    tenantDb.contentType.findMany.mockResolvedValue([{ slug: "pendaftaran", name: "Pendaftaran" }])
  })

  it("only queues the proposal and replaces one still waiting", async () => {
    const result = await ask({ upsertFields: [telepon], permissions: [rule()] })
    expect(result).toMatchObject({ ok: true, id: "r1" })
    expect(db.memberChangeRequest.updateMany).toHaveBeenCalledWith({ where: { tenantId: "t1", status: "pending" }, data: { status: "superseded" } })
    expect(db.tenant.update).not.toHaveBeenCalled()
    expect(tenantDb.memberRolePermission.upsert).not.toHaveBeenCalled()
    expect(result.ok && result.lines.map((l) => l.text)).toContain("Peran authenticated, Pendaftaran, Daftar: semua entri → milik sendiri")
  })

  it("flags changes that widen access, and only those", async () => {
    const result = await ask({ createRoles: [{ slug: "staf", name: "Staf" }], defaultRole: "staf", permissions: [rule(), rule({ role: "staf", actions: ["find", "update"], access: "all" })] })
    const risky = result.ok ? result.lines.filter((l) => l.risky).map((l) => l.text) : []
    expect(risky).toEqual([
      "Peran bawaan pendaftar baru: authenticated → staf",
      "Peran staf, Pendaftaran, Daftar: ditolak → semua entri",
      "Peran staf, Pendaftaran, Ubah: ditolak → semua entri",
    ])
  })

  it("refuses proposals that cannot or must not be applied", async () => {
    for (const [changes, error] of [
      [{}, /No changes/],
      [{ defaultRole: "public" }, /cannot be/],
      [{ defaultRole: "hilang" }, /Unknown member role/],
      [{ createRoles: [{ slug: "public", name: "P" }] }, /system roles/],
      [{ permissions: [rule({ contentTypeSlug: "hilang" })] }, /Unknown Content Type/],
      [{ permissions: [rule(), rule({ access: "all" })] }, /Two rules/],
      [{ permissions: [rule({ role: "public", actions: ["create"], access: "all" })] }, /only be given read/],
      [{ permissions: [rule({ role: "public" })] }, /own no entries/],
    ] as const) {
      const result = await ask(changes)
      expect(result.ok, JSON.stringify(changes)).toBe(false)
      expect(!result.ok && result.error).toMatch(error)
    }
    expect(memberChangesSchema.safeParse({ members: [] }).success).toBe(false)
  })

  it("applies on approval, keeping other fields and a system role's defaults", async () => {
    expect(await approve({ upsertFields: [telepon], permissions: [rule()] })).toEqual({ ok: true })
    expect(db.tenant.update.mock.calls[0][0].data.memberFields).toEqual([tier, telepon])
    const defaults = tenantDb.memberRolePermission.createMany.mock.calls[0][0].data
    expect(defaults).toHaveLength(5)
    expect(defaults).toContainEqual({ memberRoleId: "auth", contentTypeSlug: "*", action: "create", granted: true })
    expect(tenantDb.memberRolePermission.upsert).toHaveBeenCalledTimes(2)
    expect(tenantDb.memberRolePermission.upsert.mock.calls[0][0].update).toEqual({ granted: true, conditions: { owner: true } })
    expect(invalidatePermissionCache).toHaveBeenCalledWith("t1", "authenticated")
    expect(db.memberChangeRequest.update.mock.calls[0][0].data).toMatchObject({ status: "approved" })
  })

  it("creates a new role denied by default", async () => {
    await approve({ createRoles: [{ slug: "staf", name: "Staf" }] })
    const rows = tenantDb.memberRolePermission.createMany.mock.calls[0][0].data
    expect(rows).toHaveLength(5)
    expect(rows.every((r: any) => r.memberRoleId === "new" && r.granted === false)).toBe(true)
  })

  it("checks again at approval, and reports a failure instead of a half-applied change", async () => {
    tenantDb.contentType.findMany.mockResolvedValue([])
    expect(await approve({ upsertFields: [telepon], permissions: [rule()] })).toMatchObject({ ok: false, status: 422 })
    expect(db.tenant.update).not.toHaveBeenCalled()
    expect(db.memberChangeRequest.update.mock.calls[0][0].data).toMatchObject({ status: "failed" })
  })

  it("decides once, only inside the admin's own workspace", async () => {
    db.memberChangeRequest.updateMany.mockResolvedValue({ count: 0 })
    expect(await approve({ upsertFields: [telepon] })).toMatchObject({ ok: false, status: 409 })
    expect(db.memberChangeRequest.updateMany.mock.calls[0][0].where).toEqual({ id: "r1", tenantId: "t1", status: "pending" })
    expect(db.tenant.update).not.toHaveBeenCalled()
  })

  it("rejecting applies nothing", async () => {
    expect(await decideMemberChanges({ tenantId: "t1", id: "r1", decision: "reject", userId: "u1" })).toEqual({ ok: true })
    expect(db.memberChangeRequest.findFirstOrThrow).not.toHaveBeenCalled()
  })
})
