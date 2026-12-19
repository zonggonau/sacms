import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const { findUnique, findMany, update, lock, companyProfile } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
  lock: vi.fn(),
  companyProfile: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/audit-log", () => ({ logAudit: vi.fn(), AuditAction: { LICENSE_UPDATED: "license.updated" } }))
vi.mock("@/lib/proposal-company-profile", () => ({ getCompanyProfile: companyProfile }))
vi.mock("@/lib/database", () => {
  const tx = { enterpriseLicense: { findUnique, findMany, update }, $executeRaw: lock }
  return { db: { ...tx, $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } }
})

import { POST, PUT } from "@/app/api/admin/license/[id]/contract/route"

const details = {
  clientType: "UMKM",
  address: "Jalan Contoh 2",
  npwp: "",
  signerName: "Pemilik",
  signerTitle: "Pemilik",
  taxMode: "none",
  paymentTerms: "Lunas di muka.",
  court: "Pengadilan Negeri Nabire",
}
const row = (metadata: unknown = { features: ["x"], contract: { details, number: null, issuedAt: null, revision: 0 } }) => ({
  id: "lic1",
  customerName: "Toko Contoh",
  customerEmail: null,
  organization: null,
  type: "enterprise",
  storageGb: 100,
  aiCredits: 100,
  maxWorkspaces: 10,
  maxInstances: 1,
  priceIdr: 1_000_000,
  status: "active",
  issuedAt: new Date("2026-12-01"),
  expiresAt: new Date("2027-12-01"),
  metadata,
})
const call = (handler: typeof POST, method: string, body: unknown) =>
  handler(
    new NextRequest("http://localhost/api/admin/license/lic1/contract", { method, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "lic1" }) } as never,
  )
const signIn = (role: string) => vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1", role } } as never)
const saved = () => update.mock.calls[0][0].data.metadata

beforeEach(() => {
  vi.clearAllMocks()
  signIn("super_admin")
  findUnique.mockResolvedValue(row())
  findMany.mockResolvedValue([])
  companyProfile.mockResolvedValue({
    legalName: "PT Contoh",
    address: "Jalan 1",
    city: "Nabire",
    signerName: "A",
    signerTitle: "Direktur",
  })
})

describe("license agreement route", () => {
  it.each(["finance", "employee", "user"])("refuses role %s", async (role) => {
    signIn(role)
    expect((await call(POST, "POST", { action: "issue" })).status).toBe(403)
    expect(update).not.toHaveBeenCalled()
  })

  it("issues with the next number, a snapshot, and leaves other metadata alone", async () => {
    const year = new Date().getFullYear()
    findMany.mockResolvedValue([{ metadata: { contract: { number: `007/PL-SACMS/I/${year}` } } }, { metadata: null }])
    expect((await call(POST, "POST", { action: "issue" })).status).toBe(200)
    expect(lock).toHaveBeenCalled()
    expect(saved().features).toEqual(["x"])
    expect(saved().contract.number).toMatch(new RegExp(`^008/PL-SACMS/[IVX]+/${year}$`))
    expect(saved().contract.license.maxWorkspaces).toBe(10)
    expect(saved().contract.issuer.legalName).toBe("PT Contoh")
  })

  it("refuses to issue when facts are missing or the license is revoked", async () => {
    companyProfile.mockResolvedValue({})
    const res = await call(POST, "POST", { action: "issue" })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain("Nama resmi perusahaan")
    findUnique.mockResolvedValue({ ...row(), status: "revoked" })
    expect((await call(POST, "POST", { action: "issue" })).status).toBe(400)
    expect(update).not.toHaveBeenCalled()
  })

  it("locks an issued agreement and reopens it under the same number", async () => {
    const contract = { details, number: "001/PL-SACMS/XII/2026", issuedAt: "2026-12-19T00:00:00Z", revision: 0 }
    findUnique.mockResolvedValue(row({ contract }))
    expect((await call(PUT, "PUT", details)).status).toBe(400)
    expect(update).not.toHaveBeenCalled()
    expect((await call(POST, "POST", { action: "revise" })).status).toBe(200)
    expect(saved().contract).toMatchObject({ number: contract.number, issuedAt: null, revision: 1 })
  })

  it("answers 404 for an unknown license", async () => {
    findUnique.mockResolvedValue(null)
    expect((await call(PUT, "PUT", details)).status).toBe(404)
  })
})
