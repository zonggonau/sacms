/** Enterprise license packages, shared by the license page and offer letters. */
import type { OfferItem } from "./proposal-document"

/** Stored in maxWorkspaces to mean "no limit". */
export const UNLIMITED_WORKSPACES = 999999
export const PACKAGE_DAYS = 365

export const LICENSE_PACKAGES = {
  "100": { label: "100 workspace", maxWorkspaces: 100, storageGb: 100, aiCredits: 5000, priceIdr: 200_000_000 },
  "500": { label: "500 workspace", maxWorkspaces: 500, storageGb: 500, aiCredits: 5000, priceIdr: 500_000_000 },
  unlimited: {
    label: "Workspace tanpa batas",
    maxWorkspaces: UNLIMITED_WORKSPACES,
    storageGb: 1024,
    aiCredits: 15000,
    priceIdr: 1_000_000_000,
  },
} as const

export type LicensePackageKey = keyof typeof LICENSE_PACKAGES

export const LICENSE_TYPE_LABELS: Record<string, string> = {
  enterprise: "Enterprise",
  partner: "Mitra",
  trial: "Uji coba",
}

export function formatStorageGb(gb: number): string {
  return gb >= 1024 ? `${(gb / 1024).toLocaleString("id-ID", { maximumFractionDigits: 1 })} TB` : `${gb} GB`
}

export function formatWorkspaceQuota(max: number): string {
  return max >= UNLIMITED_WORKSPACES ? "Tanpa batas" : `${max.toLocaleString("id-ID")} workspace`
}

/** The package as one line of an offer letter. */
export function licensePackageOfferItem(key: LicensePackageKey): OfferItem {
  const pkg = LICENSE_PACKAGES[key]
  return {
    name: `Lisensi SaCMS Enterprise, ${pkg.label.toLowerCase()}`,
    description: `Penyimpanan gabungan ${formatStorageGb(pkg.storageGb)}, ${pkg.aiCredits.toLocaleString("id-ID")} kredit AI, berlaku ${PACKAGE_DAYS} hari untuk 1 akun`,
    quantity: 1,
    unit: "lisensi",
    unitPriceIdr: pkg.priceIdr,
  }
}
