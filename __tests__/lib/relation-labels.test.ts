import { describe, it, expect, vi } from "vitest"
import {
  extractEntryLabel,
  extractEntrySubtitle,
  batchFetchRelationLabels,
  isLikelyOpaqueId,
  resolveRelationTargetSlug,
} from "@/lib/relation-labels"

describe("relation-labels (Stage 1 human-readable relations)", () => {
  it("identifies opaque CUIDs, UUIDs, media paths, and ISO timestamps so they never leak as names", () => {
    expect(isLikelyOpaqueId("cmxbp3kxx003rujhsh49jrdqy")).toBe(true)
    expect(isLikelyOpaqueId("550e8400-e29b-41d4-a716-446655440000")).toBe(true)
    expect(isLikelyOpaqueId("/upload/ed454706faf3115b/png/photo.png")).toBe(true)
    expect(isLikelyOpaqueId("/api/media/serve/abc")).toBe(true)
    expect(isLikelyOpaqueId("2026-12-16T10:30:00.000Z")).toBe(true)
    expect(isLikelyOpaqueId("Berita Nasional")).toBe(false)
    expect(isLikelyOpaqueId("Kopi Susu Aren")).toBe(false)
  })

  it("respects explicit displayField and ignores CUID values in relation-named fields like kategori", () => {
    const data = {
      kategori: "cmxbp3kxx003rujhsh49jrdqy",
      kode_menu: "MN-001",
      headline: "Nasi Goreng Spesial",
    }
    expect(extractEntryLabel(data, "entry-1", { displayField: "kode_menu" })).toBe("MN-001")
    expect(extractEntryLabel(data, "entry-1")).toBe("Nasi Goreng Spesial")
  })

  it("extracts kebab-case name fields like customer-name and resolves relationLabels when needed", () => {
    expect(extractEntryLabel({ "customer-name": "Andi Pratama", rating: 5 })).toBe("Andi Pratama")
    expect(
      extractEntryLabel(
        { category: "cmxbp3kxx003rujhsh49jrdqy" },
        "entry-fallback",
        { relationLabels: { cmxbp3kxx003rujhsh49jrdqy: { label: "Minuman Dingin" } } },
      ),
    ).toBe("Minuman Dingin")
  })

  it("extracts subtitles without leaking opaque IDs or duplicating mainLabel", () => {
    expect(
      extractEntrySubtitle(
        { "customer-name": "Budi", "customer-email": "budi@example.com", kategori: "cmxbp3kxx003rujhsh49jrdqy" },
        "Budi",
      ),
    ).toBe("budi@example.com")
  })

  it("normalizes relation target slug from relationSlug, targetSlug, or targetContentType", () => {
    expect(resolveRelationTargetSlug({ relationSlug: "menu-categories" })).toBe("menu-categories")
    expect(resolveRelationTargetSlug({ options: { targetSlug: "categories" } })).toBe("categories")
    expect(resolveRelationTargetSlug({ options: JSON.stringify({ targetContentType: "articles" }) })).toBe("articles")
  })

  it("falls back to master schemaDb on BYODB workspaces, recurses into components, and labels soft-deleted targets", async () => {
    const tenantDb = {
      contentType: { findMany: vi.fn().mockResolvedValue([]) }, // empty on dedicated BYODB
      contentEntry: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            { id: "cmcat00000000000000000001", contentTypeId: "ct-cat", data: { name: "Makanan Utama" } },
          ])
          .mockResolvedValueOnce([
            { id: "cmcat00000000000000000002", contentTypeId: "ct-cat", data: { name: "Menu Lama" } },
          ]),
      },
    }
    const schemaDb = {
      contentType: {
        findMany: vi.fn().mockResolvedValue([
          { id: "ct-cat", tenantId: "t1", schemaFields: [] },
        ]),
      },
      component: {
        findMany: vi.fn().mockResolvedValue([
          {
            slug: "featured-block",
            schemaFields: [
              { slug: "featured_cat", type: "relation", relationSlug: "categories", options: { displayField: "name" } },
            ],
          },
        ]),
      },
    }

    const map = await batchFetchRelationLabels(
      tenantDb,
      "t1",
      [
        {
          data: {
            category: "cmcat00000000000000000001",
            hero: { featured_cat: "cmcat00000000000000000002" },
          },
        },
      ],
      [
        { slug: "category", type: "relation", options: { targetSlug: "categories" } },
        { slug: "hero", type: "component", options: { componentSlug: "featured-block" } },
      ],
      { schemaDb },
    )

    expect(schemaDb.contentType.findMany).toHaveBeenCalledTimes(1)
    expect(map["cmcat00000000000000000001"].label).toBe("Makanan Utama")
    expect(map["cmcat00000000000000000002"].label).toBe("Menu Lama (Terhapus)")
    expect(map["cmcat00000000000000000002"].deleted).toBe(true)
  })
})
