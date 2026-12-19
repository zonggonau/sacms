import { describe, it, expect } from "vitest"
import {
  buildProposalLetter,
  CLIENT_TYPES,
  EMPTY_COMPANY_PROFILE,
  EMPTY_OFFER,
  findMissingForIssue,
  getClientSegment,
  nextLetterNumber,
  terbilang,
  type CompanyProfile,
  type ProposalLetterSource,
} from "@/lib/proposal-document"
import { renderProposalPdf } from "@/lib/proposal-pdf"

const company: CompanyProfile = {
  ...EMPTY_COMPANY_PROFILE,
  legalName: "PT Contoh",
  address: "Jalan Contoh 1",
  city: "Nabire",
  email: "surat@contoh.test",
  signerName: "Nama Contoh",
  signerTitle: "Direktur",
}

const source = (patch: Partial<ProposalLetterSource> = {}): ProposalLetterSource => ({
  institutionName: "Dinas Contoh",
  institutionType: "Pemerintah Kabupaten/Kota",
  contactName: null,
  featuresText: "Beranda, Berita",
  demoUrl: null,
  letterNumber: null,
  issuedAt: null,
  revision: 0,
  offer: {
    ...EMPTY_OFFER,
    subject: "Penawaran Pembuatan Website",
    recipientPosition: "Kepala Dinas Contoh",
    recipientAddress: "Jalan Merdeka 2\nNabire",
    items: [{ name: "Website", description: "", quantity: 1, unit: "paket", unitPriceIdr: 15_500_000 }],
    taxMode: "none",
    validDays: 14,
    duration: "30 hari kerja",
    paymentTerms: "Setelah serah terima",
  },
  ...patch,
})

describe("terbilang", () => {
  it.each([
    [0, "nol"],
    [11, "sebelas"],
    [19, "sembilan belas"],
    [100, "seratus"],
    [1_000, "seribu"],
    [1_101, "seribu seratus satu"],
    [15_500_000, "lima belas juta lima ratus ribu"],
    [2_147_483_647, "dua miliar seratus empat puluh tujuh juta empat ratus delapan puluh tiga ribu enam ratus empat puluh tujuh"],
  ])("%i", (value, words) => expect(terbilang(value)).toBe(words))
})

describe("nextLetterNumber", () => {
  it("continues this year's series and restarts each year", () => {
    const date = new Date("2026-12-19T03:00:00Z")
    expect(nextLetterNumber([], date)).toBe("001/SP-SACMS/XII/2026")
    expect(nextLetterNumber(["010/SP-SACMS/XI/2026", "002/SP-SACMS/I/2026", "077/SP-SACMS/V/2025"], date)).toBe(
      "011/SP-SACMS/XII/2026",
    )
  })

  it("uses the date in Papua, not UTC", () => {
    expect(nextLetterNumber([], new Date("2026-12-31T16:00:00Z"))).toBe("001/SP-SACMS/I/2027")
  })
})

describe("findMissingForIssue", () => {
  it("accepts a complete offer", () => expect(findMissingForIssue(source(), company)).toEqual([]))

  it("names every missing fact instead of filling it in", () => {
    const missing = findMissingForIssue(source({ offer: null }), EMPTY_COMPANY_PROFILE)
    expect(missing).toContain("Nama resmi perusahaan (Identitas Perusahaan)")
    expect(missing).toContain("Jabatan pejabat yang dituju")
    expect(missing).toContain("Rincian pekerjaan dan harga")
  })

  it("asks for an official's position only for government", () => {
    const offer = { ...source().offer!, recipientPosition: "", recipientAddress: "" }
    expect(findMissingForIssue(source({ offer }), company)).toHaveLength(2)
    expect(findMissingForIssue(source({ offer, institutionType: "UMKM" }), company)).toEqual([])
  })

  it("rejects an unpriced line", () => {
    const offer = { ...source().offer!, items: [{ ...source().offer!.items[0], unitPriceIdr: 0 }] }
    expect(findMissingForIssue(source({ offer }), company)).toEqual(["Harga pada setiap rincian"])
  })
})

describe("buildProposalLetter", () => {
  it("recognises every client type and older free text", () => {
    expect(CLIENT_TYPES.map(getClientSegment)).toEqual([
      "government", "government", "government", "school", "business", "business", "agency", "business", "individual",
    ])
    expect(getClientSegment("Dinas")).toBe("government")
    expect(getClientSegment(null)).toBe("business")
  })

  it("follows government procedure only for government", () => {
    const government = buildProposalLetter(source(), company)
    expect(government.hasApprovalBlock).toBe(false)
    expect(government.conditions.join(" ")).toContain("Nomor 16 Tahun 2018")
    expect(government.recipient).toEqual(["Yth. Kepala Dinas Contoh", "Dinas Contoh", "Jalan Merdeka 2", "Nabire"])

    const business = buildProposalLetter(source({ institutionType: "UMKM" }), company)
    expect(business.hasApprovalBlock).toBe(true)
    expect(business.conditions.join(" ")).not.toContain("Nomor 16 Tahun 2018")
  })

  it("never carries internal notes into the letter", () => {
    const record = { ...source(), notes: "RAHASIA: diskon maksimal 20%" }
    const letter = buildProposalLetter(record, company)
    expect(JSON.stringify(letter)).not.toContain("RAHASIA")
    expect(renderProposalPdf(letter).output()).not.toContain("RAHASIA")
  })

  it("keeps date, validity and issuer of an issued letter", () => {
    const issued = source({
      letterNumber: "001/SP-SACMS/XII/2026",
      issuedAt: "2026-12-19T03:00:00Z",
      revision: 1,
      offer: { ...source().offer!, issuer: company },
    })
    const letter = buildProposalLetter(issued, { ...company, legalName: "Nama Baru" }, new Date("2027-05-01"))
    expect(letter.isDraft).toBe(false)
    expect(letter.number).toBe("001/SP-SACMS/XII/2026 (Revisi 1)")
    expect(letter.placeAndDate).toBe("Nabire, 19 Desember 2026")
    expect(letter.company.legalName).toBe("PT Contoh")
    expect(letter.terms.find((term) => term.label === "Masa berlaku")?.value).toContain("2 Januari 2027")
  })
})

describe("renderProposalPdf", () => {
  it("marks an unissued letter as a draft on every page", () => {
    const draft = renderProposalPdf(buildProposalLetter(source(), company))
    expect(draft.output().split("KONSEP, BELUM BERLAKU").length - 1).toBe(draft.getNumberOfPages())

    const issued = source({ letterNumber: "001/SP-SACMS/XII/2026", issuedAt: "2026-12-19T03:00:00Z" })
    expect(renderProposalPdf(buildProposalLetter(issued, company)).output()).not.toContain("KONSEP")
  })
})
