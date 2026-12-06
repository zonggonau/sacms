// Content locales: the languages a workspace stores its content in. Built-in are Indonesian and English.
// The third slot, "local", is for a regional language (bahasa daerah) that has no standard code here:
// the workspace names it itself through TenantLocale.name. A workspace picks any subset of
// SUPPORTED_LOCALES and marks one as the default. Each content entry carries one locale; translations of
// the same entry share a documentId.
export const SUPPORTED_LOCALES = [
  { code: "id", name: "Bahasa Indonesia", nativeName: "Bahasa Indonesia" },
  { code: "en", name: "English", nativeName: "English" },
  { code: "local", name: "Bahasa Daerah", nativeName: "Bahasa Daerah" },
] as const

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number]["code"]

/** The regional-language slot. Its display name comes from the workspace, not from this file. */
export const LOCAL_LOCALE_CODE: LocaleCode = "local"

/** Used for workspaces and for existing rows that were written before locales existed. */
export const DEFAULT_LOCALE: LocaleCode = "id"

const CODES = new Set<string>(SUPPORTED_LOCALES.map((l) => l.code))

export function isSupportedLocale(value: unknown): value is LocaleCode {
  return typeof value === "string" && CODES.has(value)
}

/** Accepts "EN", " en " or "en-US" (region dropped) and returns the catalog code, or null when unsupported. */
export function normalizeLocaleCode(value: unknown): LocaleCode | null {
  if (typeof value !== "string") return null
  const base = value.trim().toLowerCase().split(/[-_]/)[0]
  return isSupportedLocale(base) ? base : null
}

export function localeName(code: string): string {
  return SUPPORTED_LOCALES.find((l) => l.code === code)?.name ?? code
}
