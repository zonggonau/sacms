import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { GET } from "@/app/api/tenant/[tenant]/content-types/slug/[slug]/entries/export/route"
import { POST } from "@/app/api/tenant/[tenant]/content-types/slug/[slug]/entries/import/route"

const { findEntries, createEntry } = vi.hoisted(() => ({
  findEntries: vi.fn(),
  createEntry: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/tenant-access", () => ({ getTenantAccess: vi.fn() }))
vi.mock("@/lib/rbac", () => ({
  checkPermission: vi.fn(async () => ({ allowed: true })),
  PERMISSIONS: { CONTENT_CREATE: "content.create", CONTENT_READ: "content.read" },
}))
vi.mock("@/lib/database", () => ({
  db: {},
  getTenantDb: vi.fn(async () => ({
    contentType: {
      findFirst: vi.fn(async () => ({ id: "type1", slug: "articles", name: "Articles", schemaFields: [] })),
    },
    contentEntry: { findMany: findEntries },
  })),
}))
vi.mock("@/lib/content/entry-service", () => ({ createContentEntry: createEntry }))

const context = { params: Promise.resolve({ tenant: "coffee", slug: "articles" }) }
const url = "https://example.test/api/tenant/coffee/content-types/slug/articles/entries"

describe("CMS entry import and export", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "staff1" }, expires: "2030-01-01" })
    vi.mocked(getTenantAccess).mockResolvedValue({ role: "owner", tenantId: "tenant1" } as NonNullable<Awaited<ReturnType<typeof getTenantAccess>>>)
  })

  it("excludes entries in Trash and exports the document grouping", async () => {
    findEntries.mockResolvedValueOnce([{ id: "entry1", documentId: "document1", data: { title: "Kopi" } }])
    const response = await GET(new NextRequest(`${url}/export`), context)

    expect(response.status).toBe(200)
    expect(findEntries).toHaveBeenCalledWith(expect.objectContaining({
      where: { contentTypeId: "type1", tenantId: "tenant1", deletedAt: null },
    }))
    expect(await response.json()).toMatchObject({
      count: 1,
      entries: [{ sourceId: "entry1", documentId: "document1" }],
    })
  })

  it("imports each row as its own DRAFT entry and reports rows that fail", async () => {
    createEntry
      .mockResolvedValueOnce({ ok: true, data: { id: "destination-id" } })
      .mockResolvedValueOnce({ ok: true, data: { id: "second-id" } })
      .mockResolvedValueOnce({ ok: false, message: "duplicate" })

    const response = await POST(new NextRequest(`${url}/import`, {
      method: "POST",
      body: JSON.stringify({
        entries: [
          { documentId: "origin-id", status: "PUBLISHED", data: { title: "Kopi" } },
          { documentId: "origin-id", status: "PUBLISHED", data: { title: "Coffee" } },
          { documentId: "origin-id", data: { title: "Duplikat" } },
        ],
      }),
    }), context)

    expect(response.status).toBe(200)
    expect(createEntry).toHaveBeenCalledTimes(3)
    expect(createEntry.mock.calls.map(([, , input]) => input)).toMatchObject([
      { status: "DRAFT" },
      { status: "DRAFT" },
      { status: "DRAFT" },
    ])
    expect(await response.json()).toMatchObject({ imported: 2, failed: 1, failures: [{ index: 2 }] })
  })

  it("preserves locale and groups translations under the new destination document", async () => {
    createEntry
      .mockResolvedValueOnce({ ok: true, data: { id: "dest-1", documentId: "dest-1" } })
      .mockResolvedValueOnce({ ok: true, data: { id: "dest-2", documentId: "dest-1" } })
      .mockResolvedValueOnce({ ok: true, data: { id: "dest-3", documentId: "dest-3" } })

    const response = await POST(new NextRequest(`${url}/import`, {
      method: "POST",
      body: JSON.stringify({
        entries: [
          { documentId: "src-doc", locale: "id", data: { title: "Kopi" } },
          { documentId: "src-doc", locale: "EN", data: { title: "Coffee" } },
          { documentId: "src-doc", locale: "en", data: { title: "Coffee duplicate" } },
        ],
      }),
    }), context)

    expect(response.status).toBe(200)
    const inputs = createEntry.mock.calls.map(([, , input]) => input)
    expect(inputs[0]).toMatchObject({ locale: "id", status: "DRAFT" })
    expect(inputs[0]).not.toHaveProperty("importDocumentId")
    expect(inputs[1]).toMatchObject({ locale: "en", importDocumentId: "dest-1" })
    // Same document + locale again is imported as its own document, never reusing the pair.
    expect(inputs[2]).toMatchObject({ locale: "en" })
    expect(inputs[2]).not.toHaveProperty("importDocumentId")
    // Source IDs never leak into the destination workspace.
    expect(JSON.stringify(inputs)).not.toContain("src-doc")
  })
})
