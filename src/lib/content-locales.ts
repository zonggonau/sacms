// Content locales: the languages a workspace stores its content in. A workspace picks any subset of
// SUPPORTED_LOCALES and marks one as the default. Each content entry carries one locale; translations of
// the same entry share a documentId. Codes are ISO 639-1 (lowercase), so "zh" is Chinese, not "cn".
export const SUPPORTED_LOCALES = [
  { code: "id", name: "Bahasa Indonesia", nativeName: "Bahasa Indonesia" },
  { code: "en", name: "English", nativeName: "English" },
  { code: "zh", name: "Chinese", nativeName: "中文" },
  { code: "ja", name: "Japanese", nativeName: "日本語" },
  { code: "ko", name: "Korean", nativeName: "한국어" },
  { code: "ar", name: "Arabic", nativeName: "العربية" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
  { code: "th", name: "Thai", nativeName: "ไทย" },
  { code: "vi", name: "Vietnamese", nativeName: "Tiếng Việt" },
  { code: "ms", name: "Malay", nativeName: "Bahasa Melayu" },
  { code: "fr", name: "French", nativeName: "Français" },
  { code: "de", name: "German", nativeName: "Deutsch" },
  { code: "es", name: "Spanish", nativeName: "Español" },
  { code: "pt", name: "Portuguese", nativeName: "Português" },
  { code: "it", name: "Italian", nativeName: "Italiano" },
  { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  { code: "ru", name: "Russian", nativeName: "Русский" },
  { code: "tr", name: "Turkish", nativeName: "Türkçe" },
] as const

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number]["code"]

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
