export interface License {
  id: string
  displayKey: string
  customerName: string
  customerEmail: string | null
  organization: string | null
  type: string
  storageGb: number | null
  aiCredits: number | null
  maxWorkspaces: number | null
  priceIdr: number | null
  maxInstances: number
  activationCount: number
  issuedAt?: string
  expiresAt: string
  isExpired: boolean
  daysRemaining: number
  status: string
  lastValidatedAt: string | null
  createdBy?: string | null
  createdAt: string
  contractNumber: string | null
}

export interface LicenseActivation {
  id: string
  userId: string
  userEmail: string | null
  activatedAt: string
}

export function licenseStatusLabel(license: Pick<License, "status" | "isExpired">): string {
  if (license.status === "revoked") return "Dicabut"
  return license.isExpired ? "Berakhir" : "Aktif"
}

/** Calls a JSON endpoint and throws the server's own message on failure. */
export async function requestJson(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, {
    method,
    ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || "Permintaan gagal diproses.")
  return data
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : undefined)
