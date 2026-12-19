/**
 * Content rules for the formal offer letter ("surat penawaran"). Everything
 * printed comes from what staff entered, from the company profile, or from the
 * fixed procedural clauses below. Missing facts are reported by
 * findMissingForIssue(), never filled in with invented text.
 */
import { z } from "zod"

/** Offers are dated in the company's own time zone (Nabire, WIT). */
const TIME_ZONE = "Asia/Jayapura"
/** Upper limit of the integer column that stores the offer value. */
export const MAX_VALUE_IDR = 2_147_483_647

export const CLIENT_TYPES = [
  "Pemerintah Provinsi",
  "Pemerintah Kabupaten/Kota",
  "Instansi Pemerintah Lainnya",
  "Sekolah",
  "Perusahaan",
  "UMKM",
  "Agensi",
  "Organisasi/Yayasan",
  "Perorangan",
] as const

export type ClientSegment = "government" | "school" | "agency" | "individual" | "business"

/** Also understands free text typed before the fixed list existed. */
export function getClientSegment(type: string | null | undefined): ClientSegment {
  const value = (type || "").toLowerCase()
  if (/pemerintah|dinas|kementerian|pemda|pemprov|pemkab|pemkot/.test(value)) return "government"
  if (/sekolah|kampus|universitas|pendidikan/.test(value)) return "school"
  if (/agensi|agency/.test(value)) return "agency"
  if (/perorangan|individu|pribadi/.test(value)) return "individual"
  return "business"
}

export const TAX_MODES = {
  included: "Harga sudah termasuk PPN.",
  excluded: "Harga belum termasuk PPN. PPN dihitung sesuai tarif yang berlaku saat penagihan.",
  none: "Penyedia bukan Pengusaha Kena Pajak, sehingga tidak memungut PPN.",
} as const

export const OfferItemSchema = z.object({
  name: z.string().trim().min(1, "Uraian pekerjaan wajib diisi.").max(200),
  description: z.string().trim().max(1000).default(""),
  quantity: z.number().int().min(1).max(100_000),
  unit: z.string().trim().min(1, "Satuan wajib diisi.").max(30),
  unitPriceIdr: z.number().int().min(0).max(MAX_VALUE_IDR),
})

export const OfferSchema = z.object({
  subject: z.string().trim().max(200).default(""),
  recipientPosition: z.string().trim().max(200).default(""),
  recipientAddress: z.string().trim().max(500).default(""),
  background: z.string().trim().max(1500).default(""),
  items: z.array(OfferItemSchema).max(30).default([]),
  taxMode: z.enum(["included", "excluded", "none"]).nullable().default(null),
  validDays: z.number().int().min(1).max(365).nullable().default(null),
  duration: z.string().trim().max(500).default(""),
  paymentTerms: z.string().trim().max(1000).default(""),
  support: z.string().trim().max(1000).default(""),
})

export const CompanyProfileSchema = z.object({
  legalName: z.string().trim().max(200).default(""),
  address: z.string().trim().max(500).default(""),
  city: z.string().trim().max(100).default(""),
  phone: z.string().trim().max(50).default(""),
  email: z.string().trim().email("Format email tidak valid.").max(200).or(z.literal("")).default(""),
  website: z.string().trim().max(200).default(""),
  npwp: z.string().trim().max(50).default(""),
  nib: z.string().trim().max(50).default(""),
  signerName: z.string().trim().max(200).default(""),
  signerTitle: z.string().trim().max(200).default(""),
})

export type OfferItem = z.infer<typeof OfferItemSchema>
export type CompanyProfile = z.infer<typeof CompanyProfileSchema>
export type ProposalOffer = z.infer<typeof OfferSchema> & {
  /** Company profile as it was when the letter was issued. */
  issuer?: CompanyProfile
}

export const EMPTY_OFFER: ProposalOffer = OfferSchema.parse({})
export const EMPTY_COMPANY_PROFILE: CompanyProfile = CompanyProfileSchema.parse({})

/** Contents that make up the letter; locked once it has been issued. */
export const LETTER_FIELDS = [
  "institutionName",
  "institutionType",
  "contactName",
  "contactEmail",
  "contactPhone",
  "estimatedValueIdr",
  "demoUrl",
  "featuresText",
  "offer",
] as const

export interface ProposalLetterSource {
  institutionName: string
  institutionType: string | null
  contactName: string | null
  featuresText: string | null
  demoUrl: string | null
  offer: ProposalOffer | null
  letterNumber: string | null
  issuedAt: string | Date | null
  revision: number
}

export function rupiah(value: number): string {
  return `Rp ${value.toLocaleString("id-ID")}`
}

export function offerTotal(items: Pick<OfferItem, "quantity" | "unitPriceIdr">[]): number {
  return items.reduce((sum, item) => sum + item.quantity * item.unitPriceIdr, 0)
}

const ONES = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"]

/** 1250000 -> "satu juta dua ratus lima puluh ribu" */
export function terbilang(value: number): string {
  const words = (n: number): string => {
    if (n < 12) return ONES[n]
    if (n < 20) return `${ONES[n - 10]} belas`
    if (n < 100) return `${ONES[Math.floor(n / 10)]} puluh ${words(n % 10)}`
    if (n < 200) return `seratus ${words(n - 100)}`
    if (n < 1000) return `${ONES[Math.floor(n / 100)]} ratus ${words(n % 100)}`
    if (n < 2000) return `seribu ${words(n - 1000)}`
    if (n < 1e6) return `${words(Math.floor(n / 1000))} ribu ${words(n % 1000)}`
    if (n < 1e9) return `${words(Math.floor(n / 1e6))} juta ${words(n % 1e6)}`
    return `${words(Math.floor(n / 1e9))} miliar ${words(n % 1e9)}`
  }
  return value === 0 ? "nol" : words(value).replace(/\s+/g, " ").trim()
}

export function formatLetterDate(date: string | Date): string {
  return new Date(date).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TIME_ZONE,
  })
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]

/** Next number in this year's series, e.g. "004/SP-SACMS/XII/2026". */
export function nextLetterNumber(usedNumbers: string[], date: Date, code = "SP-SACMS"): string {
  const [year, month] = date.toLocaleDateString("en-CA", { timeZone: TIME_ZONE }).split("-")
  const last = usedNumbers
    .filter((number) => number.endsWith(`/${year}`))
    .reduce((max, number) => Math.max(max, parseInt(number, 10) || 0), 0)
  return `${String(last + 1).padStart(3, "0")}/${code}/${ROMAN[Number(month) - 1]}/${year}`
}

/** What still has to be filled in before a numbered letter may go out. */
export function findMissingForIssue(source: ProposalLetterSource, company: CompanyProfile): string[] {
  const offer = source.offer ?? EMPTY_OFFER
  const government = getClientSegment(source.institutionType) === "government"
  const checks: [unknown, string][] = [
    [company.legalName, "Nama resmi perusahaan (Identitas Perusahaan)"],
    [company.address, "Alamat perusahaan (Identitas Perusahaan)"],
    [company.city, "Kota penerbitan surat (Identitas Perusahaan)"],
    [company.email || company.phone, "Email atau telepon perusahaan (Identitas Perusahaan)"],
    [company.signerName, "Nama penanda tangan (Identitas Perusahaan)"],
    [company.signerTitle, "Jabatan penanda tangan (Identitas Perusahaan)"],
    [source.institutionType, "Jenis klien"],
    [!government || offer.recipientPosition, "Jabatan pejabat yang dituju"],
    [!government || offer.recipientAddress, "Alamat instansi"],
    [offer.subject, "Perihal"],
    [offer.items.length > 0, "Rincian pekerjaan dan harga"],
    [offer.items.every((item) => item.unitPriceIdr > 0), "Harga pada setiap rincian"],
    [offer.taxMode, "Keterangan PPN"],
    [offer.validDays, "Masa berlaku penawaran"],
    [offer.duration, "Waktu pelaksanaan"],
    [offer.paymentTerms, "Cara pembayaran"],
  ]
  return checks.filter(([filled]) => !filled).map(([, label]) => label)
}

function conditionsFor(segment: ClientSegment): string[] {
  const common = [
    "Pekerjaan di luar rincian pada lampiran ini dihitung terpisah dan disepakati secara tertulis sebelum dikerjakan.",
    "Data dan konten yang diserahkan klien tetap menjadi milik klien.",
    "Pemrosesan data pribadi dalam pekerjaan ini tunduk pada Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi.",
  ]
  const specific: Record<ClientSegment, string[]> = {
    government: [
      "Surat ini merupakan penawaran awal sebagai bahan informasi bagi instansi. Pengadaan mengikuti Peraturan Presiden Nomor 16 Tahun 2018 tentang Pengadaan Barang/Jasa Pemerintah beserta perubahannya.",
      "Penetapan metode pemilihan, harga perkiraan sendiri, dan penyedia sepenuhnya merupakan kewenangan instansi.",
      "Pekerjaan dimulai setelah surat pesanan, surat perintah kerja, atau kontrak ditandatangani oleh pejabat yang berwenang.",
    ],
    school: [
      "Apabila pembiayaan berasal dari anggaran pemerintah, pengadaan mengikuti ketentuan pengadaan yang berlaku bagi satuan pendidikan.",
      "Pekerjaan dimulai setelah penawaran disetujui secara tertulis oleh pihak sekolah.",
    ],
    agency: [
      "Penawaran ini ditujukan kepada agensi. Hubungan kerja agensi dengan klien akhirnya berada di luar penawaran ini, kecuali disepakati lain secara tertulis.",
      "Pekerjaan dimulai setelah penawaran disetujui secara tertulis oleh agensi.",
    ],
    individual: ["Pekerjaan dimulai setelah penawaran disetujui secara tertulis oleh klien."],
    business: ["Pekerjaan dimulai setelah penawaran disetujui secara tertulis oleh klien."],
  }
  return [...specific[segment], ...common]
}

function recipientLines(source: ProposalLetterSource, segment: ClientSegment, offer: ProposalOffer): string[] {
  const { institutionName, contactName } = source
  const place = offer.recipientAddress ? offer.recipientAddress.split(/\r?\n/) : ["di Tempat"]
  if (segment === "individual") return [`Yth. Bapak/Ibu ${contactName || institutionName}`, ...place]
  if (offer.recipientPosition && (segment === "government" || !contactName)) {
    return [`Yth. ${offer.recipientPosition}`, institutionName, ...(contactName ? [`u.p. ${contactName}`] : []), ...place]
  }
  if (contactName) {
    return [
      `Yth. Bapak/Ibu ${contactName}`,
      ...(offer.recipientPosition ? [offer.recipientPosition] : []),
      institutionName,
      ...place,
    ]
  }
  return [`Yth. Pimpinan ${institutionName}`, ...place]
}

export interface ProposalLetter {
  isDraft: boolean
  number: string
  placeAndDate: string
  subject: string
  recipient: string[]
  paragraphs: string[]
  closing: string
  items: OfferItem[]
  total: number
  totalInWords: string
  pages: string[]
  terms: { label: string; value: string }[]
  conditions: string[]
  /** Government buyers confirm through an order or contract instead. */
  hasApprovalBlock: boolean
  isIndividual: boolean
  demoUrl: string | null
  company: CompanyProfile
  institutionName: string
}

export function buildProposalLetter(
  source: ProposalLetterSource,
  currentCompany: CompanyProfile,
  today: Date = new Date(),
): ProposalLetter {
  const offer = source.offer ?? EMPTY_OFFER
  const isDraft = !source.issuedAt || !source.letterNumber
  const company = (!isDraft && offer.issuer) || currentCompany
  const date = source.issuedAt ? new Date(source.issuedAt) : today
  const segment = getClientSegment(source.institutionType)
  const total = offerTotal(offer.items)
  const contact = [company.phone, company.email].filter(Boolean).join(" atau ")

  const terms: ProposalLetter["terms"] = []
  if (offer.duration) terms.push({ label: "Waktu pelaksanaan", value: offer.duration })
  if (offer.paymentTerms) terms.push({ label: "Cara pembayaran", value: offer.paymentTerms })
  if (offer.support) terms.push({ label: "Pemeliharaan", value: offer.support })
  if (offer.taxMode) terms.push({ label: "Pajak", value: TAX_MODES[offer.taxMode] })
  if (offer.validDays) {
    const until = new Date(date.getTime() + offer.validDays * 86_400_000)
    terms.push({
      label: "Masa berlaku",
      value: `${offer.validDays} (${terbilang(offer.validDays)}) hari kalender sejak tanggal surat, sampai dengan ${formatLetterDate(until)}.`,
    })
  }

  return {
    isDraft,
    number: source.letterNumber
      ? `${source.letterNumber}${source.revision > 0 ? ` (Revisi ${source.revision})` : ""}`
      : "(belum diterbitkan)",
    placeAndDate: `${company.city ? `${company.city}, ` : ""}${formatLetterDate(date)}`,
    subject: offer.subject || "(perihal belum diisi)",
    recipient: recipientLines(source, segment, offer),
    paragraphs: [
      ...(offer.background ? [offer.background] : []),
      `Bersama surat ini kami mengajukan penawaran${segment === "individual" ? "" : ` untuk ${source.institutionName}`} dengan perihal tersebut di atas.`,
      ...(total > 0 ? [`Nilai penawaran kami sebesar ${rupiah(total)} (${terbilang(total)} rupiah).`] : []),
      "Rincian pekerjaan, harga, dan ketentuan kami sampaikan dalam lampiran yang merupakan bagian dari surat ini.",
    ],
    closing: `${contact ? `Untuk penjelasan lebih lanjut, kami dapat dihubungi melalui ${contact}. ` : ""}Atas perhatian Bapak/Ibu, kami ucapkan terima kasih.`,
    items: offer.items,
    total,
    totalInWords: `${terbilang(total)} rupiah`,
    pages: (source.featuresText || "").split(/[,\n]/).map((page) => page.trim()).filter(Boolean),
    terms,
    conditions: conditionsFor(segment),
    hasApprovalBlock: segment !== "government",
    isIndividual: segment === "individual",
    demoUrl: source.demoUrl || null,
    company,
    institutionName: source.institutionName,
  }
}
