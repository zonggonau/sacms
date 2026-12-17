import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { db } from "@/lib/database"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { previewCredential } from "@/lib/infrastructure/preview-access"

const mockRedisGet = vi.fn()
const mockRedisSet = vi.fn().mockResolvedValue(undefined)

vi.mock("@/lib/redis", () => ({
  getRedis: () => ({ get: mockRedisGet, set: mockRedisSet }),
}))

vi.mock("@/lib/database", () => ({
  db: {
    tenant: { findFirst: vi.fn() },
    setting: { findMany: vi.fn().mockResolvedValue([]) },
    mcpPreviewSession: { findUnique: vi.fn() },
  },
}))

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rate-limit")>()
  return {
    ...actual,
    rateLimit: vi.fn().mockResolvedValue({
      success: true,
      limit: 100,
      remaining: 99,
      resetAt: Date.now() + 60_000,
    }),
  }
})

const { proxy, config } = await import("@/proxy")

describe("proxy.ts security, routing, and resilience hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(rateLimit).mockResolvedValue({
      success: true,
      limit: 100,
      remaining: 99,
      resetAt: Date.now() + 60_000,
    })
    vi.mocked(db.setting.findMany).mockResolvedValue([] as never)
    vi.mocked(db.tenant.findFirst).mockResolvedValue(null)
    mockRedisSet.mockResolvedValue(undefined)
    mockRedisGet.mockImplementation((key: string) => {
      if (key === "system:first-user-done") {
        return Promise.resolve("1")
      }
      if (key === "domain:admin.theirdomain.com") {
        return Promise.resolve(JSON.stringify({ slug: "acme-corp", id: "tnt_acme", target: "cms" }))
      }
      if (key === "domain:bangparjo.shop") {
        return Promise.resolve(JSON.stringify({ slug: "acme-corp", id: "tnt_acme", target: "cms" }))
      }
      return Promise.resolve(undefined)
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  describe("config.matcher", () => {
    it("explicitly matches /api/:path* so API paths ending in static extensions cannot bypass proxy", () => {
      expect(config.matcher).toContain("/api/:path*")
    })
  })

  describe("legacy /auth/* redirects and subdomain auth passthrough", () => {
    it.each([
      ["http://cms.sacms.cloud/auth/login?next=%2Fdashboard", "cms.sacms.cloud", "/login", "next=%2Fdashboard"],
      ["http://admin.sacms.cloud/auth/register", "admin.sacms.cloud", "/register", ""],
      ["http://klinik.sacms.cloud/auth/login", "klinik.sacms.cloud", "/login", ""],
      ["http://admin.theirdomain.com/auth/login", "admin.theirdomain.com", "/login", ""],
      ["http://sacms.cloud/auth/forgot-password", "sacms.cloud", "/forgot-password", ""],
    ])("redirects %s with 308 to canonical %s", async (url, host, expectedPath, expectedQuery) => {
      const req = new NextRequest(url, { headers: { host } })
      const res = await proxy(req)

      expect(res.status).toBe(308)
      const location = res.headers.get("location") || ""
      expect(location).toContain(expectedPath)
      if (expectedQuery) expect(location).toContain(expectedQuery)
      expect(res.headers.get("X-Frame-Options")).toBe("DENY")
    })

    it("does NOT hijack /auth/login on an apex custom domain proxying a deployed storefront", async () => {
      mockRedisGet.mockImplementation((key: string) => {
        if (key === "domain:bangparjo.shop") {
          return Promise.resolve(JSON.stringify({ slug: "acme-corp", id: "tnt_acme", target: "cms" }))
        }
        if (key === "domain-frontend:tnt_acme") {
          return Promise.resolve("https://acme-corp.sacms.app")
        }
        return Promise.resolve(undefined)
      })

      const req = new NextRequest("http://bangparjo.shop/auth/login", {
        headers: { host: "bangparjo.shop" },
      })
      const res = await proxy(req)

      expect(res.status).not.toBe(308)
      expect(res.headers.get("x-middleware-rewrite")).toBe("https://acme-corp.sacms.app/auth/login")
      expect(res.headers.get("X-Domain-Target")).toBe("frontend")
    })

    it("passes /forgot-password and /reset-password through on cms. and admin. subdomains", async () => {
      for (const [host, path] of [
        ["cms.sacms.cloud", "/forgot-password"],
        ["admin.sacms.cloud", "/reset-password"],
      ]) {
        const req = new NextRequest(`http://${host}${path}`, { headers: { host } })
        const res = await proxy(req)
        expect(res.headers.get("x-middleware-rewrite")).toBeNull()
        expect(res.headers.get("X-Frame-Options")).toBe("DENY")
      }
    })
  })

  describe("owner subdomain pattern (no collision with workspace slugs starting with 'u')", () => {
    it.each(["universitas-papua", "umkm-kopi", "usaha-maju"])(
      "routes %s.sacms.cloud as a workspace subdomain instead of /owner/*",
      async (slug) => {
        const req = new NextRequest(`http://${slug}.sacms.cloud/`, {
          headers: { host: `${slug}.sacms.cloud`, cookie: "next-auth.session-token=tok" },
        })
        const res = await proxy(req)

        expect(res.headers.get("X-Subdomain-Portal")).toBe("workspace")
        expect(res.headers.get("X-Tenant-Slug")).toBe(slug)
        expect(res.headers.get("x-middleware-rewrite")).toContain(`/dashboard/${slug}/cms`)
      },
    )

    it("still routes real hex owner slugs (u + 14 hex chars) as owner portal", async () => {
      const ownerSlug = "u1a2b3c4d5e6f708"
      const req = new NextRequest(`http://${ownerSlug}.sacms.cloud/`, {
        headers: { host: `${ownerSlug}.sacms.cloud`, cookie: "next-auth.session-token=tok" },
      })
      const res = await proxy(req)

      expect(res.headers.get("X-Subdomain-Portal")).toBe("owner")
      expect(res.headers.get("X-Owner-Slug")).toBe(ownerSlug)
      expect(res.headers.get("x-middleware-rewrite")).toContain(`/owner/${ownerSlug}`)
    })
  })

  describe("public API rewrites (single-types & custom domain versioning)", () => {
    it("rewrites api.sacms.cloud/{tenant}/single-types and /single to /api/public/{tenant}/single", async () => {
      for (const path of ["/delvia/single-types/site-settings", "/delvia/single/site-settings"]) {
        const req = new NextRequest(`http://api.sacms.cloud${path}`, {
          headers: { host: "api.sacms.cloud" },
        })
        const res = await proxy(req)
        expect(res.headers.get("x-middleware-rewrite")).toContain("/api/public/delvia/single/site-settings")
      }
    })

    it("strips /v1 and /v2 from custom domain /api/v{1,2}/* and normalizes single-types", async () => {
      const req1 = new NextRequest("http://admin.theirdomain.com/api/v1/content/posts", {
        headers: { host: "admin.theirdomain.com" },
      })
      const res1 = await proxy(req1)
      expect(res1.headers.get("x-middleware-rewrite")).toContain("/api/public/acme-corp/content/posts")
      expect(res1.headers.get("X-API-Version")).toBe("v1")

      const req2 = new NextRequest("http://admin.theirdomain.com/api/v2/single-types/homepage", {
        headers: { host: "admin.theirdomain.com" },
      })
      const res2 = await proxy(req2)
      expect(res2.headers.get("x-middleware-rewrite")).toContain("/api/public/acme-corp/single/homepage")
      expect(res2.headers.get("X-API-Version")).toBe("v2")
    })
  })

  describe("global public API IP rate limiting across all aliases", () => {
    it.each([
      ["http://api.sacms.cloud/delvia/content/posts", "api.sacms.cloud"],
      ["http://api.sacms.cloud/v1/delvia/content/posts", "api.sacms.cloud"],
      ["http://klinik.sacms.cloud/api/content/posts", "klinik.sacms.cloud"],
      ["http://admin.theirdomain.com/api/content/posts", "admin.theirdomain.com"],
      ["http://sacms.cloud/api/v1/delvia/content/posts", "sacms.cloud"],
    ])("returns 429 on %s when global public API IP limit is exceeded", async (url, host) => {
      vi.mocked(rateLimit).mockResolvedValueOnce({
        success: false,
        limit: 100,
        remaining: 0,
        resetAt: Date.now() + 30_000,
      })

      const req = new NextRequest(url, { headers: { host, "x-real-ip": "203.0.113.55" } })
      const res = await proxy(req)

      expect(res.status).toBe(429)
      expect(vi.mocked(rateLimit)).toHaveBeenCalledWith("ip:203.0.113.55", RATE_LIMITS.publicApi)
    })

    it("does not double-count global IP rate limit on canonical /api/public/* routes", async () => {
      const req = new NextRequest("http://sacms.cloud/api/public/delvia/content/posts", {
        headers: { host: "sacms.cloud", "x-real-ip": "203.0.113.56" },
      })
      await proxy(req)

      const ipCalls = vi.mocked(rateLimit).mock.calls.filter(([key]) => key === "ip:203.0.113.56")
      expect(ipCalls).toHaveLength(1)
    })
  })

  describe("CORS isolation and member auth OPTIONS passthrough", () => {
    it("does not swallow OPTIONS preflight on member auth routes via cms. or admin. subdomains", async () => {
      for (const host of ["cms.sacms.cloud", "admin.sacms.cloud"]) {
        const req = new NextRequest(`http://${host}/api/public/acme/auth/login`, {
          method: "OPTIONS",
          headers: { host, origin: "https://store.example.com" },
        })
        const res = await proxy(req)

        expect(res.status).not.toBe(204)
        expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull()
      }
    })

    it("does not leak public CORS headers onto authenticated workspace dashboard pages", async () => {
      const req1 = new NextRequest("http://klinik.sacms.cloud/dashboard/klinik/cms", {
        headers: { host: "klinik.sacms.cloud", origin: "https://cms.sacms.cloud" },
      })
      const res1 = await proxy(req1)
      expect(res1.headers.get("Access-Control-Allow-Origin")).toBeNull()
      expect(res1.headers.get("Access-Control-Allow-Credentials")).toBeNull()

      const req2 = new NextRequest("http://admin.theirdomain.com/dashboard/acme-corp/cms", {
        headers: { host: "admin.theirdomain.com", origin: "https://cms.sacms.cloud" },
      })
      const res2 = await proxy(req2)
      expect(res2.headers.get("Access-Control-Allow-Origin")).toBeNull()
      expect(res2.headers.get("Access-Control-Allow-Credentials")).toBeNull()
    })
  })

  describe("clickjacking protection & security headers", () => {
    it("keeps SAMEORIGIN and frame-ancestors 'self' on dashboard content types named 'preview' or 'frontend'", async () => {
      for (const path of [
        "/dashboard/acme/cms/content/frontend",
        "/dashboard/acme/cms/content/preview",
        "/admin/preview",
      ]) {
        const req = new NextRequest(`http://sacms.cloud${path}`, { headers: { host: "sacms.cloud" } })
        const res = await proxy(req)
        expect(res.headers.get("X-Frame-Options")).toBe("SAMEORIGIN")
        expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'self'")
      }
    })

    it("enforces X-Frame-Options: DENY and frame-ancestors 'none' on custom domain /login", async () => {
      const req = new NextRequest("http://admin.theirdomain.com/login", {
        headers: { host: "admin.theirdomain.com" },
      })
      const res = await proxy(req)

      expect(res.headers.get("X-Frame-Options")).toBe("DENY")
      expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'")
    })
  })

  describe("custom domain case normalization & apex frontend Redis cache", () => {
    it("resolves mixed-case Host headers against lowercased Redis domain keys", async () => {
      const req = new NextRequest("http://Admin.TheirDomain.COM/login", {
        headers: { host: "Admin.TheirDomain.COM" },
      })
      const res = await proxy(req)

      expect(mockRedisGet).toHaveBeenCalledWith("domain:admin.theirdomain.com")
      expect(res.headers.get("x-middleware-rewrite")).toContain("ws=acme-corp")
      expect(res.headers.get("X-Tenant-Domain")).toBe("admin.theirdomain.com")
    })

    it("serves apex custom domain frontend URL from Redis cache without querying Postgres", async () => {
      mockRedisGet.mockImplementation((key: string) => {
        if (key === "domain:bangparjo.shop") {
          return Promise.resolve(JSON.stringify({ slug: "acme-corp", id: "tnt_acme", target: "cms" }))
        }
        if (key === "domain-frontend:tnt_acme") {
          return Promise.resolve("https://acme-corp.sacms.app")
        }
        return Promise.resolve(undefined)
      })

      const req = new NextRequest("http://bangparjo.shop/produk", {
        headers: { host: "bangparjo.shop" },
      })
      const res = await proxy(req)

      expect(res.headers.get("x-middleware-rewrite")).toBe("https://acme-corp.sacms.app/produk")
      expect(db.tenant.findFirst).not.toHaveBeenCalled()
    })

    it("caches apex frontend lookup result in Redis with a 60s TTL on cache miss", async () => {
      vi.mocked(db.tenant.findFirst).mockResolvedValue({ vercelDeploymentUrl: "https://acme-corp.sacms.app" } as never)

      const req = new NextRequest("http://bangparjo.shop/", {
        headers: { host: "bangparjo.shop" },
      })
      const res = await proxy(req)

      expect(res.headers.get("x-middleware-rewrite")).toBe("https://acme-corp.sacms.app/")
      expect(mockRedisSet).toHaveBeenCalledWith("domain-frontend:tnt_acme", "https://acme-corp.sacms.app", { ex: 60 })
    })
  })

  describe("maintenance mode resilience and XSS-safe HTML", () => {
    beforeEach(() => {
      mockRedisGet.mockImplementation((key: string) => {
        if (key === "system:first-user-done") {
          return Promise.resolve("1")
        }
        if (key === "system:platform-settings") {
          return Promise.resolve({
            maintenanceMode: "true",
            maintenanceIpWhitelist: "127.0.0.1",
            maintenanceMessage: 'Upgrade <script>alert(1)</script> "now"',
          })
        }
        return Promise.resolve(undefined)
      })
    })

    it("keeps /login, /admin, /api/auth, and /api/health accessible during maintenance", async () => {
      for (const path of ["/login", "/admin/settings", "/api/auth/session", "/api/health"]) {
        const req = new NextRequest(`http://sacms.cloud${path}`, {
          headers: { host: "sacms.cloud", "x-real-ip": "198.51.100.10" },
        })
        const res = await proxy(req)
        expect(res.status, `expected ${path} not to be 503`).not.toBe(503)
      }
    })

    it("renders an escaped HTML 503 maintenance page for browsers and JSON 503 for API callers", async () => {
      const htmlReq = new NextRequest("http://sacms.cloud/pricing", {
        headers: { host: "sacms.cloud", "x-real-ip": "198.51.100.10", accept: "text/html,application/xhtml+xml" },
      })
      const htmlRes = await proxy(htmlReq)
      expect(htmlRes.status).toBe(503)
      expect(htmlRes.headers.get("content-type")).toContain("text/html")
      expect(htmlRes.headers.get("retry-after")).toBe("300")
      const html = await htmlRes.text()
      expect(html).not.toContain("<script>")
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")

      const apiReq = new NextRequest("http://sacms.cloud/api/public/delvia/content/posts", {
        headers: { host: "sacms.cloud", "x-real-ip": "198.51.100.10", accept: "application/json" },
      })
      const apiRes = await proxy(apiReq)
      expect(apiRes.status).toBe(503)
      expect(apiRes.headers.get("content-type")).toContain("application/json")
      const json = await apiRes.json()
      expect(json.maintenance).toBe(true)
    })
  })

  describe("preview proxy (*.preview.sacms.cloud) hardening", () => {
    const previewId = "0123456789abcdef"
    const previewHost = `${previewId}.preview.sacms.cloud`

    beforeEach(() => {
      vi.stubEnv("NEXTAUTH_SECRET", "preview-test-secret")
      vi.mocked(db.mcpPreviewSession.findUnique).mockResolvedValue({
        scope: "workspace",
        status: "ready",
        expiresAt: new Date(Date.now() + 60_000),
        upstream: "https://sandbox-internal.example.test",
      } as never)
    })

    it("returns 502 cleanly when upstream fetch rejects or times out", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")))
      const cookie = previewCredential(previewId, "browser")
      const req = new NextRequest(`https://${previewHost}/`, {
        headers: { host: previewHost, cookie: `__Host-sacms-preview=${cookie}` },
      })
      const res = await proxy(req)

      expect(res.status).toBe(502)
      expect(res.headers.get("cache-control")).toBe("no-store")
    })

    it("adds nosniff + HSTS and ignores malformed upstream Location headers without throwing 500", async () => {
      const upstreamRes = new Response("ok", {
        status: 302,
        headers: {
          "content-type": "text/html",
          location: "http://[invalid-host",
        },
      })
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstreamRes))
      const cookie = previewCredential(previewId, "browser")
      const req = new NextRequest(`https://${previewHost}/page`, {
        headers: { host: previewHost, cookie: `__Host-sacms-preview=${cookie}` },
      })
      const res = await proxy(req)

      expect(res.status).toBe(302)
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")
      expect(res.headers.get("strict-transport-security")).toContain("max-age=")
      expect(res.headers.get("location")).toBeNull()
    })

    it("enforces IP rate limit on preview host requests", async () => {
      vi.mocked(rateLimit).mockResolvedValueOnce({
        success: false,
        limit: 300,
        remaining: 0,
        resetAt: Date.now() + 60_000,
      })
      const req = new NextRequest(`https://${previewHost}/`, {
        headers: { host: previewHost, "x-real-ip": "198.51.100.22" },
      })
      const res = await proxy(req)

      expect(res.status).toBe(429)
      expect(vi.mocked(rateLimit)).toHaveBeenCalledWith("preview:198.51.100.22", RATE_LIMITS.api)
    })
  })
})
