import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { createHmac } from "node:crypto"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
// connection() needs a Next.js request scope; outside one it throws.
vi.mock("next/server", () => ({ connection: async () => {} }))

import { readEnv } from "../src/next/env"
import { readOptions } from "../src/next/cache"
import { safeHref, safeUrl, jsonLdString, mediaUrl } from "../src/next/links"
import { sanitizeRichText, inlineHtml, plainText } from "../src/next/sanitize"
import { RichText, JsonLd, hasText, ThemeStyle } from "../src/next/render"
import { CmsText } from "../src/next/markdown"
import { verifyWebhookSignature, isContentChangeEvent, createRevalidateHandler } from "../src/next/revalidate"
import { resetSacmsClients } from "../src/next/server"
import { getSingle, listEntries, getEntry, isEmptyRecord } from "../src/next/content"
import { resolveSiteUrl, siteIdentity } from "../src/next/site"
import { siteJsonLd, siteMetadata } from "../src/next/seo"
import { themeCss, brandCss } from "../src/next/theme"

const ENV = { SACMS_BASE_URL: "https://cms.test", SACMS_TENANT: "acme", SACMS_API_TOKEN: "tok" }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

describe("core stays framework-free", () => {
  it("no core SDK file imports the next layer, React or Next", () => {
    const dir = path.join(__dirname, "../src")
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      const src = readFileSync(path.join(dir, f), "utf8")
      expect(src, f).not.toMatch(/from ["']\.\/next/)
      expect(src, f).not.toMatch(/from ["'](react|next)(\/|["'])/)
    }
  })
})

describe("env", () => {
  it("accepts the names SaCMS injects on deploy and trims the API path", () => {
    const r = readEnv({ NEXT_PUBLIC_SACMS_API_URL: "https://sacms.cloud/api/public/demo", NEXT_PUBLIC_SACMS_TENANT: "demo", SACMS_API_KEY: "k" } as NodeJS.ProcessEnv)
    expect(r).toMatchObject({ ok: true, env: { baseUrl: "https://sacms.cloud", tenant: "demo", token: "k", formToken: "k", adminToken: "k" } })
  })
  it("reports missing values instead of throwing", () => {
    expect(readEnv({} as NodeJS.ProcessEnv)).toEqual({ ok: false, missing: ["SACMS_BASE_URL", "SACMS_TENANT"] })
  })
})

describe("cache", () => {
  it("is no-store unless SACMS_CACHE=1", () => {
    expect(readOptions({} as NodeJS.ProcessEnv)).toEqual({ cache: "no-store" })
    expect(readOptions({ SACMS_CACHE: "1", SACMS_CACHE_SECONDS: "60" } as NodeJS.ProcessEnv)).toEqual({ next: { tags: ["sacms"], revalidate: 60 } })
  })
})

describe("links", () => {
  it("blocks javascript: and protocol-relative links", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull()
    expect(safeHref("//evil.test")).toBeNull()
    expect(safeHref("/tentang")).toBe("/tentang")
    expect(safeHref("mailto:a@b.c")).toBe("mailto:a@b.c")
    expect(safeUrl("mailto:a@b.c")).toBeNull()
  })
  it("escapes < in JSON-LD and reads media urls", () => {
    expect(jsonLdString({ n: "</script>" })).toBe('{"n":"\\u003c/script>"}')
    expect(mediaUrl({ url: "https://x.test/a.webp" })).toBe("https://x.test/a.webp")
    expect(mediaUrl(null)).toBeNull()
  })
})

describe("sanitize and render", () => {
  it("strips scripts, handlers and javascript: from richText", () => {
    const out = sanitizeRichText('<p>ok<script>alert(1)</script></p><img src=x onerror=alert(1)><a href="JaVaScRiPt:x">j</a>')
    expect(out).not.toMatch(/script|onerror|javascript:/i)
  })
  it("flattens editor HTML in short fields", () => {
    expect(inlineHtml("<p>Konten&nbsp;Beranda</p>")).toBe('<span class="cms-line">Konten\u00a0Beranda</span>')
    expect(plainText("<p>Dua &amp; tiga</p>")).toBe("Dua & tiga")
    expect(hasText("<p></p>")).toBe(false)
  })
  it("ThemeStyle renders validated theme CSS and nothing without a theme", () => {
    expect(ThemeStyle({ settings: {} })).toBeNull()
    expect(ThemeStyle({ settings: null })).toBeNull()
    const html = renderToStaticMarkup(ThemeStyle({ settings: { theme: { radius: 8 } } }) ?? <></>)
    expect(html).toMatch(/^<style>.*--radius:8px.*<\/style>$/)
    const both = renderToStaticMarkup(ThemeStyle({ settings: { brand: { primary_color: "#112233" }, theme: { radius: 8 } } }) ?? <></>)
    expect(both).toContain("--radius:8px")
    expect(both).toBe(`<style>${brandCss({ brand: { primary_color: "#112233" } }) + themeCss({ theme: { radius: 8 } }).css}</style>`)
  })
  it("RichText renders sanitized HTML and nothing for empty values", () => {
    expect(renderToStaticMarkup(RichText({ html: "<p>a<script>x</script></p>", className: "prose" }) ?? <></>)).toBe('<div class="prose"><p>a</p></div>')
    expect(RichText({ html: "" })).toBeNull()
  })
  it("JsonLd cannot be closed by CMS text", () => {
    expect(renderToStaticMarkup(JsonLd({ data: { name: "</script><script>alert(1)" } }) ?? <></>)).not.toContain("</script><script>")
  })
  it("CmsText renders HTML, Markdown and plain text inline", () => {
    expect(renderToStaticMarkup(<p><CmsText value="<p>Satu</p><p>Dua</p>" /></p>)).toBe('<p><span class="cms-text"><span class="cms-line">Satu</span><span class="cms-line">Dua</span></span></p>')
    expect(renderToStaticMarkup(<CmsText value="**tebal**" />)).toContain("<strong>tebal</strong>")
    expect(renderToStaticMarkup(<CmsText value="a" />)).toContain("cms-text-plain")
  })
})

describe("webhook", () => {
  it("verifies the HMAC signature on the raw body", () => {
    const body = '{"event":"content.updated"}'
    const sig = "sha256=" + createHmac("sha256", "s").update(body).digest("hex")
    expect(verifyWebhookSignature(body, sig, "s")).toBe(true)
    expect(verifyWebhookSignature(body + " ", sig, "s")).toBe(false)
    expect(verifyWebhookSignature(body, null, "s")).toBe(false)
    expect(isContentChangeEvent("content.beforeUpdate")).toBe(false)
    expect(isContentChangeEvent("single.updated")).toBe(true)
  })
  it("the handler refuses a bad signature and answers 503 without a secret", async () => {
    const POST = createRevalidateHandler()
    vi.stubEnv("SACMS_WEBHOOK_SECRET", "")
    expect((await POST(new Request("https://site.test/api/revalidate", { method: "POST", body: "{}" }))).status).toBe(503)
    vi.stubEnv("SACMS_WEBHOOK_SECRET", "s")
    const bad = await POST(new Request("https://site.test/api/revalidate", { method: "POST", body: "{}", headers: { "x-webhook-signature": "sha256=00" } }))
    expect(bad.status).toBe(401)
    vi.unstubAllEnvs()
  })
})

describe("content reads keep ok, empty and error apart", () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v)
    resetSacmsClients()
    fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    resetSacmsClients()
  })

  it("a record with only system keys is empty", () => {
    expect(isEmptyRecord({ id: "1", publishedAt: "2026-01-01", title: "" })).toBe(true)
    expect(isEmptyRecord({ id: "1", title: "Ada" })).toBe(false)
  })
  it("getSingle: data is ok, a missing Single Type is empty, a wrong tenant is an error", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { site_name: "Nabire" } }))
    expect(await getSingle("site-settings-a")).toEqual({ status: "ok", data: { site_name: "Nabire" } })
    fetchMock.mockResolvedValueOnce(json({ error: "Single type 'x' not found" }, 404))
    expect(await getSingle("site-settings-b")).toEqual({ status: "empty" })
    fetchMock.mockResolvedValueOnce(json({ error: "Tenant not found" }, 404))
    expect((await getSingle("site-settings-c")).status).toBe("error")
    fetchMock.mockResolvedValueOnce(json({ error: "Unauthorized" }, 401))
    expect((await getSingle("site-settings-d")).status).toBe("error")
  })
  it("getSingle reports missing configuration as an error", async () => {
    vi.stubEnv("SACMS_BASE_URL", "")
    resetSacmsClients()
    expect(await getSingle("site-settings-e")).toMatchObject({ status: "error" })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it("listEntries returns items with paging, empty for none, and sends no-store", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: "1", slug: "a" }], meta: { pagination: { page: 2, pageSize: 1, total: 3, totalPages: 3 } } }))
    const res = await listEntries("destinasi", { page: 2, pageSize: 1, where: { category: "pantai", "bad key": "x" } })
    expect(res).toEqual({ status: "ok", items: [{ id: "1", slug: "a" }], page: 2, pageSize: 1, total: 3, totalPages: 3 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain("/api/public/acme/content/destinasi")
    expect(decodeURIComponent(String(url))).toContain("category")
    expect(decodeURIComponent(String(url))).not.toContain("bad key")
    expect(init.cache).toBe("no-store")
    fetchMock.mockResolvedValueOnce(json({ data: [], meta: {} }))
    expect(await listEntries("event")).toEqual({ status: "empty" })
    expect(await listEntries("../etc")).toEqual({ status: "empty" })
  })
  it("listEntries accepts filter operators and drops unknown ones", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: "1" }], meta: {} }))
    await listEntries("dokter", { where: { poli: { $in: ["a", "b"] }, nama: { $contains: "dr", $evil: "x" } as never } })
    const url = decodeURIComponent(String(fetchMock.mock.calls.at(-1)![0]))
    expect(url).toContain("poli")
    expect(url).toContain("$in")
    expect(url).toContain("$contains")
    expect(url).not.toContain("$evil")
  })
  it("listEntries refuses a component path filter instead of returning every entry", async () => {
    const calls = fetchMock.mock.calls.length
    const res = await listEntries("dokter", { where: { "jadwal.hari": "sabtu" } })
    expect(res).toMatchObject({ status: "error" })
    expect(fetchMock.mock.calls.length).toBe(calls)
  })
  it("getEntry finds by slug, falls back to id, and is empty when gone", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ id: "1", slug: "danau" }], meta: { contentType: { name: "Destinasi" } } }))
    expect(await getEntry("destinasi", "danau")).toEqual({ status: "ok", entry: { id: "1", slug: "danau" }, typeName: "Destinasi" })
    fetchMock.mockResolvedValueOnce(json({ data: [], meta: {} }))
    fetchMock.mockResolvedValueOnce(json({ error: "Entry not found" }, 404))
    expect(await getEntry("destinasi", "hilang")).toEqual({ status: "empty" })
    expect(await getEntry("destinasi", "a/b")).toEqual({ status: "empty" })
  })
})

describe("site and seo", () => {
  afterEach(() => vi.unstubAllEnvs())
  it("skips placeholder hosts from site_url but keeps SITE_URL", () => {
    vi.stubEnv("SITE_URL", "")
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "")
    expect(resolveSiteUrl({ site_url: "https://example.com" })).toBe("http://localhost:3000")
    expect(resolveSiteUrl({ site_url: "https://nabire.go.id/" })).toBe("https://nabire.go.id")
    vi.stubEnv("SITE_URL", "http://localhost:4000")
    expect(resolveSiteUrl({ site_url: "https://nabire.go.id" })).toBe("http://localhost:4000")
  })
  it("builds metadata and JSON-LD from site-settings, nothing when empty", () => {
    vi.stubEnv("SITE_URL", "https://nabire.test.id")
    expect(siteJsonLd({})).toBeNull()
    const settings = { brand: { site_name: "Wisata Nabire", tagline: "Teluk Cenderawasih" } }
    expect(siteIdentity(settings).name).toBe("Wisata Nabire")
    const meta = siteMetadata(settings)
    expect(meta.title).toEqual({ default: "Wisata Nabire: Teluk Cenderawasih", template: "%s · Wisata Nabire" })
    expect(JSON.stringify(siteJsonLd(settings))).toContain('"WebSite"')
  })
  it("theme CSS ignores invalid values", () => {
    expect(brandCss({ primary_color: "red;}body{display:none" })).not.toContain("display:none")
    expect(themeCss({}).css).toBe("")
  })
})
