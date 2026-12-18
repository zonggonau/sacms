import { describe, expect, it, vi } from "vitest"
import { checkMemberMetadata, memberFieldsSchema, readMemberFields, resolveDefaultMemberRole } from "@/lib/member-fields"

const fields = memberFieldsSchema.parse([
  { slug: "telepon", name: "Telepon", type: "phone", required: true },
  { slug: "umur", name: "Umur", type: "number" },
  { slug: "tier", name: "Tier", type: "select", options: ["silver", "gold"], editableBy: "admin" },
])
const member = { actor: "member" as const }

describe("member fields", () => {
  it("refuses duplicate slugs and a choice without options", () => {
    const text = { slug: "a", name: "A", type: "text" }
    expect(memberFieldsSchema.safeParse([text, text]).success).toBe(false)
    expect(memberFieldsSchema.safeParse([{ ...text, type: "select" }]).success).toBe(false)
    expect(readMemberFields("rusak")).toEqual([])
    expect(readMemberFields(null)).toEqual([])
  })

  it("never lets a member set an admin field or an unknown one", () => {
    expect(checkMemberMetadata(fields, { tier: "gold" }, member)).toMatch(/hanya bisa diubah admin/)
    expect(checkMemberMetadata(fields, { tier: null }, member)).toMatch(/hanya bisa diubah admin/)
    expect(checkMemberMetadata(fields, { role: "admin" }, member)).toMatch(/bukan field/)
    expect(checkMemberMetadata(fields, { tier: "gold", catatan: 1 }, { actor: "admin" })).toBeNull()
    expect(checkMemberMetadata(fields, { tier: "diamond" }, { actor: "admin" })).toMatch(/salah satu dari/)
  })

  it("requires required fields on sign-up, but not on a partial update", () => {
    expect(checkMemberMetadata(fields, {}, { actor: "member", complete: true })).toMatch(/telepon wajib/)
    expect(checkMemberMetadata(fields, { umur: 20 }, member)).toBeNull()
    expect(checkMemberMetadata(fields, { telepon: "" }, member)).toMatch(/wajib/)
    expect(checkMemberMetadata(fields, { telepon: "+62 812-3456-7890", umur: 20 }, { actor: "member", complete: true })).toBeNull()
  })

  it("checks types", () => {
    const check = (type: string, value: unknown) =>
      checkMemberMetadata(memberFieldsSchema.parse([{ slug: "x", name: "X", type }]), { x: value }, member)
    for (const [type, good, bad] of [
      ["number", 1, "1"], ["boolean", false, "false"], ["date", "2026-12-18", "besok"], ["email", "a@b.id", "a"],
      ["url", "https://a.id", "javascript:alert(1)"], ["text", "a", 1], ["phone", "081234567", "abc"],
    ] as const) {
      expect(check(type, good), type).toBeNull()
      expect(check(type, bad), type).not.toBeNull()
    }
  })

  it("keeps accepting free-form metadata when no fields are defined", () => {
    expect(checkMemberMetadata([], { apa: "saja" }, { actor: "member", complete: true })).toBeNull()
  })

  it("falls back to authenticated when the default role is gone or is public", async () => {
    const findFirst = vi.fn(async ({ where }: any) => (where.slug === "pasien" ? { slug: "pasien" } : null))
    const role = (slug: string) => resolveDefaultMemberRole({ memberRole: { findFirst } }, "t1", slug)
    expect(await role("pasien")).toBe("pasien")
    expect(await role("hilang")).toBe("authenticated")
    expect(await role("public")).toBe("authenticated")
  })
})
