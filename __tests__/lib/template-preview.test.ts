import { beforeEach, describe, expect, it, vi } from "vitest"
import sharp from "sharp"

const { db, storage } = vi.hoisted(() => ({
  db: { websiteTemplate: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() } },
  storage: { storeTemplatePreview: vi.fn(), deleteFromStorage: vi.fn(), readFromStorage: vi.fn() },
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/database", () => ({ db }))
vi.mock("@/lib/r2", () => storage)
vi.mock("@/lib/rate-limit", () => ({ rateLimit: vi.fn(async () => ({ success: true })), RATE_LIMITS: { publicApi: {} } }))

import { NextRequest } from "next/server"
import { GET } from "@/app/api/public/templates/[id]/preview/route"
import { isPreviewStale, refreshTemplatePreview } from "@/lib/infrastructure/template-preview"

const DEMO = "https://demo-x.sites.sacms.cloud"
const fetchMock = vi.fn()
vi.stubGlobal("fetch", fetchMock)

let png: Buffer
const picture = () => new Response(new Uint8Array(png), { headers: { "content-type": "image/png" } })
const view = (id: string) => GET(new NextRequest(`https://sacms.cloud/api/public/templates/${id}/preview`), { params: Promise.resolve({ id }) })

beforeEach(async () => {
  vi.clearAllMocks()
  png ??= await sharp({ create: { width: 2560, height: 1600, channels: 3, background: "#fff" } }).png().toBuffer()
  fetchMock.mockImplementation(async () => picture())
  db.websiteTemplate.findUnique.mockResolvedValue({ demoUrl: DEMO, previewImageKey: "old.webp" })
  storage.storeTemplatePreview.mockResolvedValue("new.webp")
  storage.deleteFromStorage.mockResolvedValue(undefined)
})

describe("refreshTemplatePreview", () => {
  it("stores a smaller webp, saves its key and removes the old file", async () => {
    await refreshTemplatePreview("t-ok")
    const stored = await sharp(storage.storeTemplatePreview.mock.calls[0][1]).metadata()
    expect(stored).toMatchObject({ format: "webp", width: 1200 })
    expect(db.websiteTemplate.update).toHaveBeenCalledWith({
      where: { id: "t-ok" },
      data: { previewImageKey: "new.webp", previewCapturedAt: expect.any(Date) },
    })
    expect(storage.deleteFromStorage).toHaveBeenCalledWith("old.webp")
  })

  it("asks for a capture that waits for photos and is not Microlink's cached one", async () => {
    await refreshTemplatePreview("t-url")
    const params = new URL(fetchMock.mock.calls[0][0]).searchParams
    expect(params.get("waitUntil")).toBe("networkidle0")
    expect(params.get("url")).toMatch(/\?sacms_preview=\d+$/)
  })

  it("keeps the current picture when the capture fails", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 429 }))
    await expect(refreshTemplatePreview("t-429")).rejects.toThrow("Batas harian")
    expect(db.websiteTemplate.update).not.toHaveBeenCalled()
    expect(storage.deleteFromStorage).not.toHaveBeenCalled()
  })

  it("shares one capture between simultaneous calls", async () => {
    await Promise.all([refreshTemplatePreview("t-same"), refreshTemplatePreview("t-same")])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("isPreviewStale", () => {
  const now = Date.parse("2026-12-19T00:00:00Z")
  const day = 86_400_000
  it("is stale when missing, older than the demo, or older than a week", () => {
    const at = (days: number) => new Date(now - days * day)
    expect(isPreviewStale({ demoUrl: DEMO, demoDeployedAt: null, previewCapturedAt: null }, now)).toBe(true)
    expect(isPreviewStale({ demoUrl: DEMO, demoDeployedAt: at(1), previewCapturedAt: at(2) }, now)).toBe(true)
    expect(isPreviewStale({ demoUrl: DEMO, demoDeployedAt: at(9), previewCapturedAt: at(8) }, now)).toBe(true)
    expect(isPreviewStale({ demoUrl: DEMO, demoDeployedAt: at(3), previewCapturedAt: at(2) }, now)).toBe(false)
  })
})

describe("GET /api/public/templates/:id/preview", () => {
  const row = { demoUrl: DEMO, demoDeployedAt: null, previewImageKey: "cur.webp", previewCapturedAt: new Date() }

  it("serves the stored picture without calling Microlink", async () => {
    db.websiteTemplate.findFirst.mockResolvedValue(row)
    storage.readFromStorage.mockResolvedValue({ buffer: Buffer.from("img") })
    const res = await view("v-stored")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("image/webp")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("takes the first picture when there is none yet", async () => {
    db.websiteTemplate.findFirst.mockResolvedValue({ ...row, previewImageKey: null, previewCapturedAt: null })
    storage.readFromStorage.mockResolvedValue({ buffer: Buffer.from("img") })
    expect((await view("v-first")).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("does not try again on every visit after a failure", async () => {
    db.websiteTemplate.findFirst.mockResolvedValue({ ...row, previewImageKey: null, previewCapturedAt: null })
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }))
    expect((await view("v-fail")).status).toBe(404)
    expect((await view("v-fail")).status).toBe(404)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("returns 404 for a deleted template or one without a demo", async () => {
    db.websiteTemplate.findFirst.mockResolvedValue(null)
    expect((await view("v-none")).status).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
