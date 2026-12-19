import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/audit-log", () => ({ logAudit: vi.fn(), AuditAction: {} }))
vi.mock("@/lib/database", () => ({
  db: {
    proposal: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    proposalActivity: { create: vi.fn() },
    setting: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}))

import { getServerSession } from "next-auth"
import { db } from "@/lib/database"
import { EMPTY_OFFER } from "@/lib/proposal-document"
import { POST } from "@/app/api/admin/proposals/[id]/letter/route"
import { DELETE } from "@/app/api/admin/proposals/[id]/route"
import { GET as getProfile, PUT as putProfile } from "@/app/api/admin/proposals/company-profile/route"

const as = (role: string) => vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1", role } } as any)
const ctx = { params: Promise.resolve({ id: "p1" }) } as any
const req = (body: unknown, method = "POST") =>
  new Request("https://api.test/x", { method, body: JSON.stringify(body) }) as any
const updateMany = () => vi.mocked(db.proposal.updateMany)

const company = {
  legalName: "PT Contoh",
  address: "Jalan Contoh 1",
  city: "Nabire",
  email: "surat@contoh.test",
  signerName: "Nama Contoh",
  signerTitle: "Direktur",
}
const ready = {
  id: "p1",
  institutionName: "Toko Contoh",
  institutionType: "UMKM",
  letterNumber: null,
  issuedAt: null,
  revision: 0,
  updatedAt: new Date("2026-12-19T00:00:00Z"),
  offer: {
    ...EMPTY_OFFER,
    subject: "Penawaran",
    items: [{ name: "Website", description: "", quantity: 1, unit: "paket", unitPriceIdr: 1_000_000 }],
    taxMode: "none",
    validDays: 14,
    duration: "30 hari",
    paymentTerms: "Lunas",
  },
}

beforeEach(() => {
  vi.resetAllMocks()
  as("employee")
  vi.mocked(db.proposal.findUnique).mockResolvedValue(ready as any)
  vi.mocked(db.proposal.findMany).mockResolvedValue([] as any)
  vi.mocked(db.setting.findUnique).mockResolvedValue({ value: JSON.stringify(company) } as any)
  updateMany().mockResolvedValue({ count: 1 } as any)
})

describe("POST /api/admin/proposals/[id]/letter", () => {
  it("issues with a number, a date and a copy of the company profile", async () => {
    expect((await POST(req({ action: "issue" }), ctx)).status).toBe(200)
    const { data } = updateMany().mock.calls[0][0] as any
    expect(data.letterNumber).toMatch(/^001\/SP-SACMS\//)
    expect(data.issuedAt).toBeInstanceOf(Date)
    expect(data.offer.issuer.legalName).toBe("PT Contoh")
  })

  it("refuses an incomplete letter and says what is missing", async () => {
    vi.mocked(db.setting.findUnique).mockResolvedValue(null)
    const res = await POST(req({ action: "issue" }), ctx)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain("Nama resmi perusahaan")
    expect(updateMany()).not.toHaveBeenCalled()
  })

  it("takes the next number when someone else just took this one", async () => {
    updateMany().mockRejectedValueOnce({ code: "P2002" })
    vi.mocked(db.proposal.findMany)
      .mockResolvedValueOnce([] as any)
      .mockImplementationOnce((async () => [
        { letterNumber: (updateMany().mock.calls[0][0] as any).data.letterNumber },
      ]) as any)
    expect((await POST(req({ action: "issue" }), ctx)).status).toBe(200)
    expect((updateMany().mock.calls[1][0] as any).data.letterNumber).toMatch(/^002\//)
  })

  it("does not issue contents that changed while they were being checked", async () => {
    updateMany().mockResolvedValue({ count: 0 } as any)
    expect((await POST(req({ action: "issue" }), ctx)).status).toBe(400)
    expect(db.proposalActivity.create).not.toHaveBeenCalled()
  })

  it("keeps the number when a revision is issued", async () => {
    vi.mocked(db.proposal.findUnique).mockResolvedValue({ ...ready, letterNumber: "007/SP-SACMS/I/2026", revision: 1 } as any)
    await POST(req({ action: "issue" }), ctx)
    expect((updateMany().mock.calls[0][0] as any).data.letterNumber).toBe("007/SP-SACMS/I/2026")
  })

  it("only revises an issued letter", async () => {
    updateMany().mockResolvedValue({ count: 0 } as any)
    expect((await POST(req({ action: "revise" }), ctx)).status).toBe(400)
  })

  it("is closed to non-staff", async () => {
    as("member")
    expect((await POST(req({ action: "issue" }), ctx)).status).toBe(403)
  })
})

describe("numbered offers and company profile", () => {
  it("a numbered offer cannot be deleted, not even by super_admin", async () => {
    as("super_admin")
    vi.mocked(db.proposal.findUnique).mockResolvedValue({ ...ready, letterNumber: "001/SP-SACMS/I/2026" } as any)
    expect((await DELETE(req({}, "DELETE"), ctx)).status).toBe(400)
    expect(db.proposal.delete).not.toHaveBeenCalled()
  })

  it("employees read the company profile, only super_admin changes it", async () => {
    expect((await getProfile(new Request("https://api.test/x") as any, ctx)).status).toBe(200)
    expect((await putProfile(req(company, "PUT"), ctx)).status).toBe(403)
    expect(db.setting.upsert).not.toHaveBeenCalled()
    as("super_admin")
    expect((await putProfile(req(company, "PUT"), ctx)).status).toBe(200)
    expect(db.setting.upsert).toHaveBeenCalledOnce()
  })
})
