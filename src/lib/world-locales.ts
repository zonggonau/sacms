/**
 * Katalog lengkap 115+ bahasa dunia (ISO 639-1 + slot bahasa daerah "local")
 * untuk pemilih locale di Content Entries dan Single Types SaCMS.
 *
 * Bahasa Indonesia ("id") selalu berada di urutan pertama sebagai default.
 */
export interface WorldLocale {
  code: string
  name: string
  nativeName: string
  flag: string
}

export const WORLD_LOCALES: readonly WorldLocale[] = [
  // Default & Prioritas Utama
  { code: "id", name: "Bahasa Indonesia", nativeName: "Bahasa Indonesia", flag: "🇮🇩" },
  { code: "en", name: "English", nativeName: "English", flag: "🇬🇧" },
  { code: "local", name: "Bahasa Daerah", nativeName: "Bahasa Daerah / Lokal", flag: "🏝️" },

  // Asia Tenggara & Oseania
  { code: "ms", name: "Melayu", nativeName: "Bahasa Melayu", flag: "🇲🇾" },
  { code: "jv", name: "Jawa", nativeName: "Basa Jawa", flag: "🇮🇩" },
  { code: "su", name: "Sunda", nativeName: "Basa Sunda", flag: "🇮🇩" },
  { code: "tl", name: "Tagalog / Filipino", nativeName: "Wikang Tagalog", flag: "🇵🇭" },
  { code: "th", name: "Thai", nativeName: "ไทย", flag: "🇹🇭" },
  { code: "vi", name: "Vietnam", nativeName: "Tiếng Việt", flag: "🇻🇳" },
  { code: "km", name: "Khmer", nativeName: "ភាសាខ្មែរ", flag: "🇰🇭" },
  { code: "lo", name: "Lao", nativeName: "ພາສາລາວ", flag: "🇱🇦" },
  { code: "my", name: "Burma (Myanmar)", nativeName: "မြန်မာဘာသာ", flag: "🇲🇲" },
  { code: "mi", name: "Maori", nativeName: "Te Reo Māori", flag: "🇳🇿" },
  { code: "sm", name: "Samoa", nativeName: "Gagana Samoa", flag: "🇼🇸" },
  { code: "fj", name: "Fiji", nativeName: "Vosa Vakaviti", flag: "🇫🇯" },
  { code: "to", name: "Tonga", nativeName: "Lea Faka-Tonga", flag: "🇹🇴" },

  // Asia Timur
  { code: "zh", name: "Mandarin (Tionghoa)", nativeName: "中文", flag: "🇨🇳" },
  { code: "ja", name: "Jepang", nativeName: "日本語", flag: "🇯🇵" },
  { code: "ko", name: "Korea", nativeName: "한국어", flag: "🇰🇷" },
  { code: "mn", name: "Mongolia", nativeName: "Монгол", flag: "🇲🇳" },
  { code: "bo", name: "Tibet", nativeName: "བོད་ཡིག", flag: "🏔️" },

  // Asia Selatan & Tengah
  { code: "hi", name: "Hindi", nativeName: "हिन्दी", flag: "🇮🇳" },
  { code: "bn", name: "Bengali", nativeName: "বাংলা", flag: "🇧🇩" },
  { code: "ur", name: "Urdu", nativeName: "اردو", flag: "🇵🇰" },
  { code: "pa", name: "Punjabi", nativeName: "ਪੰਜਾਬੀ", flag: "🇮🇳" },
  { code: "ta", name: "Tamil", nativeName: "தமிழ்", flag: "🇮🇳" },
  { code: "te", name: "Telugu", nativeName: "తెలుగు", flag: "🇮🇳" },
  { code: "mr", name: "Marathi", nativeName: "मराठी", flag: "🇮🇳" },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી", flag: "🇮🇳" },
  { code: "kn", name: "Kannada", nativeName: "ಕನ್ನಡ", flag: "🇮🇳" },
  { code: "ml", name: "Malayalam", nativeName: "മലയാളം", flag: "🇮🇳" },
  { code: "or", name: "Odia", nativeName: "ଓଡ଼ିଆ", flag: "🇮🇳" },
  { code: "as", name: "Assam", nativeName: "অসমীয়া", flag: "🇮🇳" },
  { code: "ne", name: "Nepal", nativeName: "नेपाली", flag: "🇳🇵" },
  { code: "si", name: "Sinhala", nativeName: "සිංහල", flag: "🇱🇰" },
  { code: "dv", name: "Divehi", nativeName: "ދިވެހި", flag: "🇲🇻" },
  { code: "dz", name: "Dzongkha", nativeName: "རྫོང་ཁ", flag: "🇧🇹" },
  { code: "ps", name: "Pashto", nativeName: "پښتو", flag: "🇦🇫" },
  { code: "sd", name: "Sindhi", nativeName: "سنڌي", flag: "🇵🇰" },
  { code: "kk", name: "Kazakh", nativeName: "Қазақ тілі", flag: "🇰🇿" },
  { code: "uz", name: "Uzbek", nativeName: "Oʻzbek", flag: "🇺🇿" },
  { code: "ky", name: "Kirgiz", nativeName: "Кыргызча", flag: "🇰🇬" },
  { code: "tg", name: "Tajik", nativeName: "Тоҷикӣ", flag: "🇹🇯" },
  { code: "tk", name: "Turkmen", nativeName: "Türkmen", flag: "🇹🇲" },
  { code: "ug", name: "Uyghur", nativeName: "ئۇيغۇرچە", flag: "🌐" },

  // Timur Tengah & Kaukasus
  { code: "ar", name: "Arab", nativeName: "العربية", flag: "🇸🇦" },
  { code: "fa", name: "Persia (Farsi)", nativeName: "فارسی", flag: "🇮🇷" },
  { code: "tr", name: "Turki", nativeName: "Türkçe", flag: "🇹🇷" },
  { code: "he", name: "Ibrani", nativeName: "עברית", flag: "🇮🇱" },
  { code: "ku", name: "Kurdi", nativeName: "Kurdî", flag: "🌐" },
  { code: "az", name: "Azerbaijan", nativeName: "Azərbaycan", flag: "🇦🇿" },
  { code: "ka", name: "Georgia", nativeName: "ქართული", flag: "🇬🇪" },
  { code: "hy", name: "Armenia", nativeName: "Հայերեն", flag: "🇦🇲" },

  // Eropa Barat & Utara
  { code: "fr", name: "Prancis", nativeName: "Français", flag: "🇫🇷" },
  { code: "de", name: "Jerman", nativeName: "Deutsch", flag: "🇩🇪" },
  { code: "es", name: "Spanyol", nativeName: "Español", flag: "🇪🇸" },
  { code: "pt", name: "Portugis", nativeName: "Português", flag: "🇵🇹" },
  { code: "it", name: "Italia", nativeName: "Italiano", flag: "🇮🇹" },
  { code: "nl", name: "Belanda", nativeName: "Nederlands", flag: "🇳🇱" },
  { code: "sv", name: "Swedia", nativeName: "Svenska", flag: "🇸🇪" },
  { code: "no", name: "Norwegia", nativeName: "Norsk", flag: "🇳🇴" },
  { code: "da", name: "Denmark", nativeName: "Dansk", flag: "🇩🇰" },
  { code: "fi", name: "Finlandia", nativeName: "Suomi", flag: "🇫🇮" },
  { code: "is", name: "Islandia", nativeName: "Íslenska", flag: "🇮🇸" },
  { code: "ga", name: "Irlandia", nativeName: "Gaeilge", flag: "🇮🇪" },
  { code: "cy", name: "Wales", nativeName: "Cymraeg", flag: "🏴󠁧󠁢󠁷󠁬󠁳󠁿" },
  { code: "gd", name: "Gaelik Skotlandia", nativeName: "Gàidhlig", flag: "🏴󠁧󠁢󠁳󠁣󠁴󠁿" },
  { code: "lb", name: "Luksemburg", nativeName: "Lëtzebuergesch", flag: "🇱🇺" },
  { code: "ca", name: "Katalan", nativeName: "Català", flag: "🇪🇸" },
  { code: "eu", name: "Basque", nativeName: "Euskara", flag: "🇪🇸" },
  { code: "gl", name: "Galisia", nativeName: "Galego", flag: "🇪🇸" },
  { code: "mt", name: "Malta", nativeName: "Malti", flag: "🇲🇹" },
  { code: "fy", name: "Frisia Barat", nativeName: "Frysk", flag: "🇳🇱" },
  { code: "fo", name: "Faroe", nativeName: "Føroyskt", flag: "🇫🇴" },
  { code: "rm", name: "Romansh", nativeName: "Rumantsch", flag: "🇨🇭" },

  // Eropa Timur & Selatan
  { code: "ru", name: "Rusia", nativeName: "Русский", flag: "🇷🇺" },
  { code: "uk", name: "Ukraina", nativeName: "Українська", flag: "🇺🇦" },
  { code: "pl", name: "Polandia", nativeName: "Polski", flag: "🇵🇱" },
  { code: "cs", name: "Ceko", nativeName: "Čeština", flag: "🇨🇿" },
  { code: "sk", name: "Slovakia", nativeName: "Slovenčina", flag: "🇸🇰" },
  { code: "hu", name: "Hungaria", nativeName: "Magyar", flag: "🇭🇺" },
  { code: "ro", name: "Rumania", nativeName: "Română", flag: "🇷🇴" },
  { code: "bg", name: "Bulgaria", nativeName: "Български", flag: "🇧🇬" },
  { code: "el", name: "Yunani", nativeName: "Ελληνικά", flag: "🇬🇷" },
  { code: "hr", name: "Kroasia", nativeName: "Hrvatski", flag: "🇭🇷" },
  { code: "sr", name: "Serbia", nativeName: "Српски", flag: "🇷🇸" },
  { code: "bs", name: "Bosnia", nativeName: "Bosanski", flag: "🇧🇦" },
  { code: "sl", name: "Slovenia", nativeName: "Slovenščina", flag: "🇸🇮" },
  { code: "mk", name: "Makedonia", nativeName: "Македонски", flag: "🇲🇰" },
  { code: "sq", name: "Albania", nativeName: "Shqip", flag: "🇦🇱" },
  { code: "lt", name: "Lituania", nativeName: "Lietuvių", flag: "🇱🇹" },
  { code: "lv", name: "Latvia", nativeName: "Latviešu", flag: "🇱🇻" },
  { code: "et", name: "Estonia", nativeName: "Eesti", flag: "🇪🇪" },
  { code: "be", name: "Belarusia", nativeName: "Беларуская", flag: "🇧🇾" },

  // Afrika
  { code: "sw", name: "Swahili", nativeName: "Kiswahili", flag: "🇰🇪" },
  { code: "am", name: "Amharik", nativeName: "አማርኛ", flag: "🇪🇹" },
  { code: "ha", name: "Hausa", nativeName: "Hausa", flag: "🇳🇬" },
  { code: "yo", name: "Yoruba", nativeName: "Yorùbá", flag: "🇳🇬" },
  { code: "ig", name: "Igbo", nativeName: "Igbo", flag: "🇳🇬" },
  { code: "zu", name: "Zulu", nativeName: "isiZulu", flag: "🇿🇦" },
  { code: "xh", name: "Xhosa", nativeName: "isiXhosa", flag: "🇿🇦" },
  { code: "af", name: "Afrikaans", nativeName: "Afrikaans", flag: "🇿🇦" },
  { code: "so", name: "Somali", nativeName: "Soomaali", flag: "🇸🇴" },
  { code: "rw", name: "Kinyarwanda", nativeName: "Ikinyarwanda", flag: "🇷🇼" },
  { code: "mg", name: "Malagasi", nativeName: "Malagasy", flag: "🇲🇬" },
  { code: "sn", name: "Shona", nativeName: "chiShona", flag: "🇿🇼" },
  { code: "ny", name: "Chichewa", nativeName: "Chichewa", flag: "🇲🇼" },
  { code: "st", name: "Sesotho", nativeName: "Sesotho", flag: "🇱🇸" },
  { code: "tn", name: "Setswana", nativeName: "Setswana", flag: "🇧🇼" },
  { code: "ti", name: "Tigrinya", nativeName: "ትግርኛ", flag: "🇪🇷" },
  { code: "om", name: "Oromo", nativeName: "Afaan Oromoo", flag: "🇪🇹" },
  { code: "wo", name: "Wolof", nativeName: "Wolof", flag: "🇸🇳" },
  { code: "lg", name: "Luganda", nativeName: "Luganda", flag: "🇺🇬" },
  { code: "ln", name: "Lingala", nativeName: "Lingála", flag: "🇨🇩" },

  // Amerika & Lainnya
  { code: "ht", name: "Kreol Haiti", nativeName: "Kreyòl Ayisyen", flag: "🇭🇹" },
  { code: "qu", name: "Quechua", nativeName: "Runa Simi", flag: "🇵🇪" },
  { code: "gn", name: "Guarani", nativeName: "Avañe'ẽ", flag: "🇵🇾" },
  { code: "ay", name: "Aymara", nativeName: "Aymar aru", flag: "🇧🇴" },
  { code: "eo", name: "Esperanto", nativeName: "Esperanto", flag: "🌐" },
  { code: "la", name: "Latin", nativeName: "Latina", flag: "🏛️" },
]

const LOCALE_MAP = new Map(WORLD_LOCALES.map((l) => [l.code, l]))

export function getWorldLocale(code: string): WorldLocale {
  const normalized = (code || "id").trim().toLowerCase()
  return (
    LOCALE_MAP.get(normalized) || {
      code: normalized || "id",
      name: (normalized || "id").toUpperCase(),
      nativeName: (normalized || "id").toUpperCase(),
      flag: "🌐",
    }
  )
}

export function getWorldLocaleLabel(code: string, customName?: string): string {
  if (customName?.trim()) return customName.trim()
  const found = LOCALE_MAP.get((code || "id").trim().toLowerCase())
  if (!found) return code.toUpperCase()
  return found.name === found.nativeName ? found.name : `${found.name} (${found.nativeName})`
}

export function normalizeWorldLocale(value: unknown, fallback = "id"): string {
  if (typeof value !== "string") return fallback
  const clean = value.trim().toLowerCase()
  return /^[a-z0-9_-]{2,20}$/.test(clean) ? clean : fallback
}
