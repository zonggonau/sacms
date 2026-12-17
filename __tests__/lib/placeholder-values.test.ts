import { describe, expect, it } from "vitest"
import { buildPlaceholderValues, slugifyPlaceholder } from "@/lib/content/placeholder-values"

const fields = [
  { name: "Nama Situs", slug: "site_name", type: "text" },
  { name: "Email Kontak", slug: "contact_email", type: "email" },
  { name: "Telepon", slug: "phone", type: "phone" },
  { name: "Lokasi", slug: "location", type: "location" },
  { name: "SEO", slug: "seo", type: "seo" },
  { name: "Mode", slug: "mode", type: "select", options: { choices: [{ value: "dark" }, { value: "light" }] } },
  { name: "Aktif", slug: "active", type: "boolean" },
  { name: "Slug", slug: "slug", type: "slug" },
  { name: "Logo", slug: "logo", type: "media" },
  { name: "Penulis", slug: "author", type: "relation", relationSlug: "authors" },
  { name: "Blok", slug: "blocks", type: "repeater", options: { allowedComponents: ["hero"] } },
]

describe("buildPlaceholderValues", () => {
  it("fills empty fields with values shaped for their field type", () => {
    const r = buildPlaceholderValues(fields, {}, "Site Settings")
    expect(r.values.contact_email).toBe("contoh1@example.com")
    expect(r.values.phone).toEqual({ code: "+62", number: "8120000010" })
    expect(r.values.location).toEqual({ lat: -3.3667, lng: 135.4833 })
    expect(r.values.seo).toMatchObject({ meta_title: expect.any(String), meta_description: expect.any(String) })
    expect(r.values.mode).toBe("dark")
    expect(r.values.active).toBe(true)
    expect(r.values.site_name).toBeTypeOf("string")
    expect(r.filled).toEqual(expect.arrayContaining(["site_name", "contact_email", "phone", "location", "seo", "mode", "active", "slug"]))
  })

  it("never replaces a value the user already has", () => {
    const r = buildPlaceholderValues(fields, { site_name: "SaCMS Cloud", contact_email: "halo@sacms.cloud" }, "Site Settings")
    expect(r.values).not.toHaveProperty("site_name")
    expect(r.values).not.toHaveProperty("contact_email")
    expect(r.kept).toEqual(expect.arrayContaining(["site_name", "contact_email"]))
  })

  it("treats blank strings and empty objects as empty", () => {
    const r = buildPlaceholderValues(fields, { site_name: "   ", seo: {} }, "Site Settings")
    expect(r.values.site_name).toBeTypeOf("string")
    expect(r.values.seo).toBeDefined()
  })

  it("skips relation, media, and repeater fields instead of inventing ids", () => {
    const r = buildPlaceholderValues(fields, {}, "Site Settings")
    expect(r.skipped).toEqual(expect.arrayContaining(["logo", "author", "blocks"]))
    expect(r.values).not.toHaveProperty("logo")
    expect(r.values).not.toHaveProperty("author")
    expect(r.values).not.toHaveProperty("blocks")
  })

  it("builds the slug from the model name", () => {
    const r = buildPlaceholderValues(fields, {}, "Site Settings")
    expect(r.values.slug).toBe("contoh-site-settings")
  })

  it("reports nothing filled when every field already has a value", () => {
    const r = buildPlaceholderValues([fields[0]], { site_name: "Sudah ada" }, "Site Settings")
    expect(r.filled).toEqual([])
    expect(r.values).toEqual({})
  })
})

describe("slugifyPlaceholder", () => {
  it("makes lowercase kebab-case without accents or symbols", () => {
    expect(slugifyPlaceholder("Contoh Pengaturan Situs!")).toBe("contoh-pengaturan-situs")
    expect(slugifyPlaceholder("Café Déjà Vu")).toBe("cafe-deja-vu")
  })
})
