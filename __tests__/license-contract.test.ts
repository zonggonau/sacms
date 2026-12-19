import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/database", () => ({ db: {} }))

import { LICENSE_GRACE_PERIOD_DAYS } from "@/lib/license"
import {
  buildLicenseContract,
  CONTRACT_GRACE_DAYS,
  contractIsOutdated,
  ContractDetailsSchema,
  EMPTY_CONTRACT,
  findMissingForContract,
  toContractLicense,
  type LicenseContract,
} from "@/lib/license-contract"
import { renderLicenseContractPdf } from "@/lib/license-contract-pdf"
import { EMPTY_COMPANY_PROFILE } from "@/lib/proposal-document"

const company = {
  ...EMPTY_COMPANY_PROFILE,
  legalName: "PT Contoh",
  address: "Jalan Contoh 1",
  city: "Nabire",
  signerName: "Penanda Tangan",
  signerTitle: "Direktur",
}
const license = toContractLicense({
  customerName: "Narahubung",
  customerEmail: null,
  organization: "Dinas Contoh",
  type: "enterprise",
  storageGb: 1000,
  aiCredits: 5000,
  maxWorkspaces: 100,
  maxInstances: 2,
  priceIdr: 50_000_000,
  issuedAt: "2026-12-01T00:00:00Z",
  expiresAt: "2027-12-01T00:00:00Z",
})
const details = ContractDetailsSchema.parse({
  clientType: "Pemerintah Kabupaten/Kota",
  address: "Jalan Merdeka 2",
  signerName: "Pejabat",
  signerTitle: "Kepala Dinas",
  taxMode: "none",
  paymentTerms: "Setelah serah terima.",
  court: "Pengadilan Negeri Nabire",
})
const issued: LicenseContract = {
  details,
  number: "001/PL-SACMS/XII/2026",
  issuedAt: "2026-12-19T03:00:00Z",
  revision: 0,
  license,
  issuer: company,
}
const text = (value: unknown) => JSON.stringify(value)

describe("license agreement", () => {
  it("states the grace period the system really applies", () => {
    expect(CONTRACT_GRACE_DAYS).toBe(LICENSE_GRACE_PERIOD_DAYS)
  })

  it("lists what is missing and nothing once complete", () => {
    expect(findMissingForContract(license, EMPTY_CONTRACT.details, EMPTY_COMPANY_PROFILE)).toEqual(
      expect.arrayContaining(["Jenis klien", "Keterangan PPN", "Pengadilan yang dipilih"]),
    )
    expect(findMissingForContract(license, details, company)).toEqual([])
    expect(findMissingForContract({ ...license, priceIdr: null }, details, company)).toEqual(["Nilai kontrak"])
  })

  it("adds the procurement article for government only", () => {
    const titles = (clientType: string) =>
      buildLicenseContract(license, { ...issued, details: { ...details, clientType } }, company).articles.map((a) => a.title)
    expect(titles("Pemerintah Kabupaten/Kota")).toContain("Ketentuan Pengadaan")
    expect(titles("UMKM")).not.toContain("Ketentuan Pengadaan")
  })

  it("does not ask a free trial for price, tax or payment terms", () => {
    const trial = { ...license, type: "trial", priceIdr: null }
    const free = { ...details, taxMode: null, paymentTerms: "" }
    expect(findMissingForContract(trial, free, company)).toEqual([])
    expect(text(buildLicenseContract(trial, { ...EMPTY_CONTRACT, details: free }, company))).toContain("tanpa biaya")
  })

  it("states the real number of accounts", () => {
    expect(text(buildLicenseContract(license, issued, company))).toContain("2 (dua) akun")
  })

  it("keeps the issued terms when the license or company changes later", () => {
    const changed = { ...license, maxWorkspaces: 500, priceIdr: 1 }
    const document = buildLicenseContract(changed, issued, { ...company, legalName: "PT Lain" })
    expect(document.appendix).toEqual(buildLicenseContract(license, issued, company).appendix)
    expect(document.company.legalName).toBe("PT Contoh")
    expect(contractIsOutdated(issued, changed)).toBe(true)
    expect(contractIsOutdated(issued, license)).toBe(false)
  })

  it("marks a draft in the PDF and an issued agreement not", () => {
    const pdf = (contract: LicenseContract) =>
      renderLicenseContractPdf(buildLicenseContract(license, contract, company)).output()
    expect(pdf({ ...issued, issuedAt: null, number: null })).toContain("KONSEP")
    const final = pdf(issued)
    expect(final).not.toContain("KONSEP")
    expect(final).toContain("001/PL-SACMS/XII/2026")
    expect(final).not.toContain("Inc.")
  })
})
