/**
 * Content rules for the enterprise license agreement. Every fact comes from
 * the license record, the company profile or what staff entered; the clauses
 * describe what the system really does. Missing facts block issuing.
 */
import { z } from "zod"
import {
  formatLetterDate,
  getClientSegment,
  rupiah,
  TAX_MODES,
  terbilang,
  type CompanyProfile,
} from "./proposal-document"
import { formatStorageGb, formatWorkspaceQuota, LICENSE_TYPE_LABELS } from "./license-packages"

/** Must match LICENSE_GRACE_PERIOD_DAYS in license.ts (server-only module); covered by a test. */
export const CONTRACT_GRACE_DAYS = 7

export const ContractDetailsSchema = z.object({
  clientType: z.string().trim().max(100).default(""),
  address: z.string().trim().max(500).default(""),
  npwp: z.string().trim().max(50).default(""),
  signerName: z.string().trim().max(200).default(""),
  signerTitle: z.string().trim().max(200).default(""),
  taxMode: z.enum(["included", "excluded", "none"]).nullable().default(null),
  paymentTerms: z.string().trim().max(1000).default(""),
  court: z.string().trim().max(200).default(""),
})
export type ContractDetails = z.infer<typeof ContractDetailsSchema>
export const EMPTY_CONTRACT_DETAILS: ContractDetails = ContractDetailsSchema.parse({})

export interface ContractLicense {
  customerName: string
  customerEmail: string | null
  organization: string | null
  type: string
  storageGb: number | null
  aiCredits: number | null
  maxWorkspaces: number | null
  maxInstances: number
  priceIdr: number | null
  issuedAt: string
  expiresAt: string
}

/** Kept in EnterpriseLicense.metadata.contract. */
export interface LicenseContract {
  details: ContractDetails
  number: string | null
  issuedAt: string | null
  revision: number
  /** License and company as they were when the agreement was issued. */
  license?: ContractLicense
  issuer?: CompanyProfile
}

export const EMPTY_CONTRACT: LicenseContract = {
  details: EMPTY_CONTRACT_DETAILS,
  number: null,
  issuedAt: null,
  revision: 0,
}

export function readContract(metadata: unknown): LicenseContract {
  const contract = (metadata as { contract?: LicenseContract } | null)?.contract
  return contract ? { ...EMPTY_CONTRACT, ...contract } : EMPTY_CONTRACT
}

export function toContractLicense(license: {
  [K in keyof ContractLicense]: K extends "issuedAt" | "expiresAt" ? string | Date : ContractLicense[K]
}): ContractLicense {
  return {
    customerName: license.customerName,
    customerEmail: license.customerEmail,
    organization: license.organization,
    type: license.type,
    storageGb: license.storageGb,
    aiCredits: license.aiCredits,
    maxWorkspaces: license.maxWorkspaces,
    maxInstances: license.maxInstances,
    priceIdr: license.priceIdr,
    issuedAt: new Date(license.issuedAt).toISOString(),
    expiresAt: new Date(license.expiresAt).toISOString(),
  }
}

/** True when the license was changed after the agreement was issued. */
export function contractIsOutdated(contract: LicenseContract, license: ContractLicense): boolean {
  if (!contract.issuedAt || !contract.license) return false
  const issued = contract.license
  return (Object.keys(license) as (keyof ContractLicense)[]).some((key) => issued[key] !== license[key])
}

export function findMissingForContract(
  license: ContractLicense,
  details: ContractDetails,
  company: CompanyProfile,
): string[] {
  const free = license.type === "trial" && !license.priceIdr
  const checks: [unknown, string][] = [
    [company.legalName, "Nama resmi perusahaan (Identitas perusahaan)"],
    [company.address, "Alamat perusahaan (Identitas perusahaan)"],
    [company.city, "Kota penerbitan (Identitas perusahaan)"],
    [company.signerName, "Nama penanda tangan perusahaan (Identitas perusahaan)"],
    [company.signerTitle, "Jabatan penanda tangan perusahaan (Identitas perusahaan)"],
    [details.clientType, "Jenis klien"],
    [details.address, "Alamat pelanggan"],
    [details.signerName, "Nama penanda tangan pelanggan"],
    [details.signerTitle || getClientSegment(details.clientType) === "individual", "Jabatan penanda tangan pelanggan"],
    [free || license.priceIdr, "Nilai kontrak"],
    [free || details.taxMode, "Keterangan PPN"],
    [free || details.paymentTerms, "Cara pembayaran"],
    [details.court, "Pengadilan yang dipilih"],
  ]
  return checks.filter(([filled]) => !filled).map(([, label]) => label)
}

export interface LicenseContractDocument {
  isDraft: boolean
  number: string
  opening: string
  parties: { heading: string; rows: [string, string][]; closing: string }[]
  articles: { title: string; clauses: string[] }[]
  closing: string
  signatures: { role: string; organization: string; name: string; title: string }[]
  appendix: [string, string][]
  licensee: string
  company: CompanyProfile
}

const BLANK = "(belum diisi)"

export function buildLicenseContract(
  currentLicense: ContractLicense,
  contract: LicenseContract,
  currentCompany: CompanyProfile,
  today: Date = new Date(),
): LicenseContractDocument {
  const isDraft = !contract.issuedAt || !contract.number
  const license = (!isDraft && contract.license) || currentLicense
  const company = (!isDraft && contract.issuer) || currentCompany
  const { details } = contract
  const segment = getClientSegment(details.clientType)
  const individual = segment === "individual"
  const licensee = license.organization || license.customerName
  const date = contract.issuedAt ? new Date(contract.issuedAt) : today
  const days = Math.max(0, Math.round((Date.parse(license.expiresAt) - Date.parse(license.issuedAt)) / 86_400_000))
  const accounts = `${license.maxInstances} (${terbilang(license.maxInstances)}) akun`
  const free = license.type === "trial" && !license.priceIdr
  const price = license.priceIdr ?? 0

  const articles: LicenseContractDocument["articles"] = [
    {
      title: "Definisi",
      clauses: [
        "Perangkat Lunak adalah SaCMS, sistem pengelolaan konten berbasis web yang disediakan oleh PIHAK PERTAMA.",
        "Lisensi adalah hak terbatas untuk menggunakan Perangkat Lunak, yang dibuktikan dengan kunci lisensi.",
        "Kuota Layanan adalah batas workspace, penyimpanan, dan kredit AI yang tercantum dalam Lampiran.",
        "Masa Berlaku adalah jangka waktu Lisensi yang tercantum dalam Lampiran.",
      ],
    },
    {
      title: "Ruang Lingkup Lisensi",
      clauses: [
        `PIHAK PERTAMA memberikan Lisensi yang tidak eksklusif kepada PIHAK KEDUA sesuai Kuota Layanan, untuk paling banyak ${accounts}.`,
        "Sistem menolak penambahan workspace, penyimpanan, atau pemakaian kredit AI yang melebihi Kuota Layanan.",
        "Penambahan Kuota Layanan disepakati secara tertulis oleh PARA PIHAK.",
      ],
    },
    {
      title: "Hak dan Kewajiban PIHAK PERTAMA",
      clauses: [
        ...(free ? [] : ["Menerima pembayaran sesuai Perjanjian ini."]),
        "Menyediakan akses Perangkat Lunak sesuai Kuota Layanan selama Masa Berlaku.",
        "Dapat mencabut Lisensi setelah pemberitahuan tertulis apabila PIHAK KEDUA melanggar Perjanjian ini.",
      ],
    },
    {
      title: "Hak dan Kewajiban PIHAK KEDUA",
      clauses: [
        "Menggunakan Perangkat Lunak sesuai Kuota Layanan selama Masa Berlaku.",
        ...(free ? [] : ["Membayar nilai kontrak sesuai Perjanjian ini."]),
        "Menjaga kerahasiaan kunci lisensi dan hanya mengaktifkannya pada akun miliknya.",
        "Tidak mengalihkan Lisensi, menggandakan, atau merekayasa balik Perangkat Lunak tanpa persetujuan tertulis PIHAK PERTAMA.",
      ],
    },
    {
      title: "Jangka Waktu",
      clauses: [
        `Lisensi berlaku sejak ${formatLetterDate(license.issuedAt)} sampai dengan ${formatLetterDate(license.expiresAt)}.`,
        `Setelah tanggal berakhir tersedia masa tenggang ${CONTRACT_GRACE_DAYS} (${terbilang(CONTRACT_GRACE_DAYS)}) hari kalender. Setelah masa tenggang, hak atas Kuota Layanan berakhir sampai Lisensi baru diterbitkan.`,
        "Perpanjangan disepakati secara tertulis sebelum Masa Berlaku berakhir.",
      ],
    },
    {
      title: "Nilai Kontrak dan Pembayaran",
      clauses: free
        ? ["Lisensi ini diberikan tanpa biaya untuk keperluan uji coba."]
        : [
            price > 0
              ? `Nilai kontrak sebesar ${rupiah(price)} (${terbilang(price)} rupiah).`
              : `Nilai kontrak sebesar ${BLANK}.`,
            details.taxMode ? TAX_MODES[details.taxMode] : `Keterangan PPN: ${BLANK}.`,
            `Cara pembayaran: ${details.paymentTerms || BLANK}`,
          ],
    },
    {
      title: "Data dan Kerahasiaan",
      clauses: [
        "Data dan konten yang dimasukkan PIHAK KEDUA ke dalam Perangkat Lunak tetap menjadi milik PIHAK KEDUA.",
        "PIHAK KEDUA mengekspor data yang diperlukan sebelum masa tenggang berakhir.",
        "PARA PIHAK menjaga kerahasiaan informasi yang diperoleh dari pelaksanaan Perjanjian ini, kecuali diwajibkan lain oleh peraturan perundang-undangan.",
        "Pemrosesan data pribadi tunduk pada Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi.",
      ],
    },
    ...(segment === "government"
      ? [
          {
            title: "Ketentuan Pengadaan",
            clauses: [
              "Pengadaan Lisensi ini mengikuti Peraturan Presiden Nomor 16 Tahun 2018 tentang Pengadaan Barang/Jasa Pemerintah beserta perubahannya.",
              "Apabila terdapat perbedaan antara Perjanjian ini dan surat pesanan, surat perintah kerja, atau kontrak pengadaan yang ditandatangani pejabat berwenang, yang berlaku adalah dokumen pengadaan tersebut.",
            ],
          },
        ]
      : []),
    {
      title: "Keadaan Kahar",
      clauses: [
        "PARA PIHAK tidak bertanggung jawab atas keterlambatan atau kegagalan yang disebabkan oleh keadaan di luar kemampuan wajar mereka, seperti bencana alam, kebijakan pemerintah, atau gangguan jaringan berskala luas.",
        "Pihak yang mengalami keadaan kahar memberitahukannya secara tertulis kepada pihak lain.",
      ],
    },
    {
      title: "Penyelesaian Perselisihan",
      clauses: [
        "Perselisihan diselesaikan terlebih dahulu melalui musyawarah.",
        `Apabila musyawarah tidak mencapai kesepakatan dalam 30 (tiga puluh) hari kalender, PARA PIHAK memilih penyelesaian melalui ${details.court || BLANK}.`,
      ],
    },
    {
      title: "Penutup",
      clauses: [
        "Hal yang belum diatur dan setiap perubahan Perjanjian ini dituangkan dalam adendum tertulis yang disepakati PARA PIHAK.",
        "Lampiran merupakan bagian yang tidak terpisahkan dari Perjanjian ini.",
      ],
    },
  ]

  return {
    isDraft,
    number: contract.number
      ? `${contract.number}${contract.revision > 0 ? ` (Revisi ${contract.revision})` : ""}`
      : "(belum diterbitkan)",
    opening: `Pada tanggal ${formatLetterDate(date)}, di ${company.city || BLANK}, yang bertanda tangan di bawah ini:`,
    parties: [
      {
        heading: "1. PIHAK PERTAMA",
        rows: [
          ["Nama", company.signerName || BLANK],
          ["Jabatan", company.signerTitle || BLANK],
          ["Perusahaan", company.legalName || BLANK],
          ["Alamat", company.address || BLANK],
          ...(company.nib ? [["NIB", company.nib] as [string, string]] : []),
          ...(company.npwp ? [["NPWP", company.npwp] as [string, string]] : []),
        ],
        closing: `bertindak untuk dan atas nama ${company.legalName || BLANK}, selanjutnya disebut PIHAK PERTAMA.`,
      },
      {
        heading: "2. PIHAK KEDUA",
        rows: [
          ["Nama", details.signerName || BLANK],
          ...(individual
            ? []
            : ([
                ["Jabatan", details.signerTitle || BLANK],
                ["Instansi/Usaha", licensee],
              ] as [string, string][])),
          ["Alamat", details.address || BLANK],
          ...(details.npwp ? [["NPWP", details.npwp] as [string, string]] : []),
          ...(license.customerEmail ? [["Email", license.customerEmail] as [string, string]] : []),
        ],
        closing: individual
          ? "bertindak untuk dan atas nama diri sendiri, selanjutnya disebut PIHAK KEDUA."
          : `bertindak untuk dan atas nama ${licensee}, selanjutnya disebut PIHAK KEDUA.`,
      },
    ],
    articles,
    closing: `Perjanjian ini dibuat dalam 2 (dua) rangkap bermeterai cukup yang mempunyai kekuatan hukum yang sama, dan ditandatangani PARA PIHAK pada tanggal tersebut di atas.`,
    signatures: [
      {
        role: "PIHAK PERTAMA",
        organization: company.legalName || BLANK,
        name: company.signerName || BLANK,
        title: company.signerTitle,
      },
      {
        role: "PIHAK KEDUA",
        organization: individual ? "" : licensee,
        name: details.signerName || BLANK,
        title: individual ? "" : details.signerTitle,
      },
    ],
    appendix: [
      ["Jenis lisensi", LICENSE_TYPE_LABELS[license.type] || license.type],
      ["Tanggal mulai", formatLetterDate(license.issuedAt)],
      ["Tanggal berakhir", formatLetterDate(license.expiresAt)],
      ["Masa berlaku", `${days.toLocaleString("id-ID")} hari`],
      ["Jumlah akun", accounts],
      ["Workspace", license.maxWorkspaces ? formatWorkspaceQuota(license.maxWorkspaces) : "Mengikuti paket akun"],
      [
        "Penyimpanan",
        license.storageGb ? `${formatStorageGb(license.storageGb)}, dibagi ke seluruh workspace` : "Mengikuti paket akun",
      ],
      [
        "Kredit AI",
        license.aiCredits
          ? `${license.aiCredits.toLocaleString("id-ID")} kredit selama masa berlaku`
          : "Mengikuti paket akun",
      ],
      ["Nilai kontrak", free ? "Tanpa biaya" : price > 0 ? rupiah(price) : BLANK],
    ],
    licensee,
    company,
  }
}

