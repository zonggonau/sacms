import { describe, expect, it } from "vitest"
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  LOCAL_LOCALE_CODE,
  localeName,
  normalizeLocaleCode,
  SUPPORTED_LOCALES,
} from "@/lib/content-locales"

describe("content locale catalog", () => {
  it("has exactly two built-in languages plus one regional slot", () => {
    expect(SUPPORTED_LOCALES.map((l) => l.code)).toEqual(["id", "en", "local"])
  })

  it("keeps the built-in codes as ISO 639-1 and the regional slot as the local marker", () => {
    const codes = SUPPORTED_LOCALES.map((l) => l.code)
    expect(new Set(codes).size).toBe(codes.length)
    expect(codes.filter((c) => c !== LOCAL_LOCALE_CODE).every((c) => /^[a-z]{2}$/.test(c))).toBe(true)
  })

  it("defaults to Indonesian, which is what existing content was written in", () => {
    expect(DEFAULT_LOCALE).toBe("id")
    expect(isSupportedLocale(DEFAULT_LOCALE)).toBe(true)
  })

  it("accepts the regional slot", () => {
    expect(isSupportedLocale(LOCAL_LOCALE_CODE)).toBe(true)
    expect(normalizeLocaleCode("LOCAL")).toBe("local")
  })

  it("normalizes case, whitespace and region tags to the catalog code", () => {
    expect(normalizeLocaleCode("EN")).toBe("en")
    expect(normalizeLocaleCode(" id ")).toBe("id")
    expect(normalizeLocaleCode("en-US")).toBe("en")
    expect(normalizeLocaleCode("id_ID")).toBe("id")
  })

  it("rejects languages outside the catalog instead of storing them", () => {
    expect(normalizeLocaleCode("zh")).toBeNull()
    expect(normalizeLocaleCode("cn")).toBeNull()
    expect(normalizeLocaleCode("xx-YY")).toBeNull()
    expect(normalizeLocaleCode("")).toBeNull()
    expect(normalizeLocaleCode(null)).toBeNull()
    expect(normalizeLocaleCode(42)).toBeNull()
  })

  it("returns the display name, falling back to the raw code", () => {
    expect(localeName("en")).toBe("English")
    expect(localeName("local")).toBe("Bahasa Daerah")
    expect(localeName("qq")).toBe("qq")
  })
})
