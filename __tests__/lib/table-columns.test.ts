import { describe, expect, it } from "vitest"
import {
  SYSTEM_COLUMN_KEYS,
  formatCellTextValue,
  getFieldTypeLabel,
  isFieldTableEligible,
  resolveSelectLabel,
  sanitizeVisibleColumns,
  selectDefaultColumns,
} from "@/lib/cms/table-columns"

const menuItemsFields = [
  { slug: "name", name: "Nama", type: "text" },
  { slug: "slug", name: "Slug", type: "slug" },
  { slug: "description", name: "Deskripsi", type: "richText" },
  { slug: "main-image", name: "Gambar Utama", type: "media" },
  { slug: "category", name: "Kategori", type: "relation", options: { targetSlug: "menu-categories" } },
  { slug: "price", name: "Harga", type: "currency" },
  { slug: "is-available", name: "Tersedia", type: "boolean" },
  { slug: "secret", name: "Rahasia", type: "password" },
  { slug: "seo", name: "SEO", type: "seo" },
]

describe("table-columns: eligibility & labels", () => {
  it("excludes password and CMS-hidden fields", () => {
    expect(isFieldTableEligible({ slug: "secret", type: "password" })).toBe(false)
    expect(isFieldTableEligible({ slug: "title", type: "text" })).toBe(true)
    expect(isFieldTableEligible({ slug: "", type: "text" })).toBe(false)
    expect(isFieldTableEligible(null)).toBe(false)
  })

  it("returns Indonesian field type labels", () => {
    expect(getFieldTypeLabel("relation")).toBe("Relasi")
    expect(getFieldTypeLabel("boolean")).toBe("Ya / Tidak")
    expect(getFieldTypeLabel(undefined)).toBe("Teks")
    expect(getFieldTypeLabel("unknownType")).toBe("unknownType")
  })
})

describe("selectDefaultColumns", () => {
  it("picks clean human-readable columns, never id/password/richText", () => {
    const cols = selectDefaultColumns(menuItemsFields, 5)
    expect(cols).toEqual(["name", "main-image", "category", "price", "is-available"])
    expect(cols).not.toContain("id")
    expect(cols).not.toContain(SYSTEM_COLUMN_KEYS.ID)
    expect(cols).not.toContain("secret")
    expect(cols).not.toContain("description")
    expect(cols).not.toContain("seo")
  })

  it("returns empty for no eligible fields and falls back to noisy fields when nothing else exists", () => {
    expect(selectDefaultColumns([], 5)).toEqual([])
    expect(selectDefaultColumns([{ slug: "pw", type: "password" }], 5)).toEqual([])
    expect(selectDefaultColumns([{ slug: "body", type: "richText" }], 5)).toEqual(["body"])
  })
})

describe("sanitizeVisibleColumns", () => {
  const valid = new Set(["name", "price", "category.slug", SYSTEM_COLUMN_KEYS.LOCALE])
  const defaults = ["name", "price"]

  it("prunes deleted slugs, legacy bare id and duplicates while keeping order", () => {
    expect(
      sanitizeVisibleColumns(["id", "price", "deleted-field", "price", "category.slug"], valid, defaults),
    ).toEqual(["price", "category.slug"])
  })

  it("falls back to defaults for invalid/empty input", () => {
    expect(sanitizeVisibleColumns(null, valid, defaults)).toEqual(defaults)
    expect(sanitizeVisibleColumns([], valid, defaults)).toEqual(defaults)
    expect(sanitizeVisibleColumns(["ghost", 42], valid, defaults)).toEqual(defaults)
  })
})

describe("formatCellTextValue", () => {
  const relationLabels = {
    cat1: { id: "cat1", label: "Minuman" },
    cat2: { id: "cat2", label: "Makanan" },
  } as any

  it("never outputs [object Object] for any supported type", () => {
    const samples: Array<[unknown, string | undefined]> = [
      [{ meta_title: "Judul SEO" }, "seo"],
      [{ lat: -6.2, lng: 106.8 }, "location"],
      [{ code: "const a = 1", language: "ts" }, "code"],
      [{ from: "2026-01-01", to: "2026-01-05" }, "dateRange"],
      [{ code: "+62", number: "812345" }, "phone"],
      [{ text: "Pesan", url: "https://x.id" }, "button"],
      [[{ _uid: "a", title: "Blok 1" }, { _uid: "b", title: "Blok 2" }], "repeater"],
      [{ foo: { bar: 1 } }, "json"],
      [[{ url: "https://cdn/a.jpg" }, { url: "https://cdn/b.jpg" }], "mediaMultiple"],
    ]
    for (const [val, type] of samples) {
      const out = formatCellTextValue(val, type)
      expect(out).not.toContain("[object Object]")
      expect(out).not.toContain("{")
    }
  })

  it("formats relations with human labels and never raw ids", () => {
    expect(formatCellTextValue(["cat1", { id: "cat2" }], "relation", undefined, relationLabels)).toBe("Minuman, Makanan")
    expect(formatCellTextValue("cmxmissing0000000000", "relation", undefined, relationLabels)).toBe("Data tidak ditemukan")
  })

  it("formats scalars per field type", () => {
    expect(formatCellTextValue(true, "boolean")).toBe("Ya")
    expect(formatCellTextValue(false, "boolean")).toBe("Tidak")
    expect(formatCellTextValue(25000, "currency")).toMatch(/Rp/)
    expect(formatCellTextValue(15, "percent")).toBe("15%")
    expect(formatCellTextValue(4, "rating")).toBe("4/5")
    expect(formatCellTextValue("<p>Halo&nbsp;<b>dunia</b></p>", "richText")).toBe("Halo dunia")
    expect(formatCellTextValue(["a", "b"], "tags")).toBe("a, b")
    expect(formatCellTextValue(null, "text")).toBe("-")
    expect(formatCellTextValue("", "text")).toBe("-")
  })

  it("maps select and multiselect values to option labels", () => {
    const options = { choices: [{ value: "hot", label: "Panas" }, { value: "cold", label: "Dingin" }] }
    expect(resolveSelectLabel("hot", options)).toBe("Panas")
    expect(formatCellTextValue("cold", "select", options)).toBe("Dingin")
    expect(formatCellTextValue(["hot", "cold"], "multiselect", options)).toBe("Panas, Dingin")
    expect(formatCellTextValue("unknown", "select", options)).toBe("unknown")
  })
})
