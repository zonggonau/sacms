import { describe, expect, it } from "vitest"
import { DEFAULT_LOCALE, isSupportedLocale, localeName, normalizeLocaleCode, SUPPORTED_LOCALES } from "@/lib/content-locales"

describe("content locale catalog", () => {
  it("has unique ISO 639-1 codes, with Chinese as zh rather than the country code cn", () => {
    const codes = SUPPORTED_LOCALES.map((l) => l.code)
    expect(new Set(codes).size).toBe(codes.length)
    expect(codes.every((c) => /^[a-z]{2}$/.test(c))).toBe(true)
    expect(codes).toContain("zh")
    expect(codes).not.toContain("cn")
  })

  it("defaults to Indonesian, which is what existing content was written in", () => {
    expect(DEFAULT_LOCALE).toBe("id")
    expect(isSupportedLocale(DEFAULT_LOCALE)).toBe(true)
  })

  it("normalizes case, whitespace and region tags to the catalog code", () => {
    expect(normalizeLocaleCode("EN")).toBe("en")
    expect(normalizeLocaleCode(" zh ")).toBe("zh")
    expect(normalizeLocaleCode("en-US")).toBe("en")
    expect(normalizeLocaleCode("zh_TW")).toBe("zh")
  })

  it("rejects unknown or non-string values instead of storing them", () => {
    expect(normalizeLocaleCode("cn")).toBeNull()
    expect(normalizeLocaleCode("xx-YY")).toBeNull()
    expect(normalizeLocaleCode("")).toBeNull()
    expect(normalizeLocaleCode(null)).toBeNull()
    expect(normalizeLocaleCode(42)).toBeNull()
  })

  it("returns the display name, falling back to the raw code", () => {
    expect(localeName("zh")).toBe("Chinese")
    expect(localeName("qq")).toBe("qq")
  })
})
