import crypto from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const {
  mockRedis,
  mockDropEnterpriseDb,
  mockDeleteTenantStorage,
  mockTenantUpdateMany,
  mockTenantFindMany,
  mockTenantFindUnique,
  mockCustomDomainFindMany,
  mockTransaction,
  mockSettingFindMany,
  mockResolve4,
  mockResolveCname,
  mockResolveTxt,
} = vi.hoisted(() => ({
  mockRedis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    incr: vi.fn(),
    expire: vi.fn(),
    ttl: vi.fn(),
    scan: vi.fn(),
  },
  mockDropEnterpriseDb: vi.fn(),
  mockDeleteTenantStorage: vi.fn(),
  mockTenantUpdateMany: vi.fn(),
  mockTenantFindMany: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockCustomDomainFindMany: vi.fn(),
  mockTransaction: vi.fn(),
  mockSettingFindMany: vi.fn(),
  mockResolve4: vi.fn(),
  mockResolveCname: vi.fn(),
  mockResolveTxt: vi.fn(),
}))

vi.mock("@/lib/redis", () => ({
  getRedis: vi.fn(() => mockRedis),
  isRedisAvailable: vi.fn(() => true),
}))

vi.mock("@/lib/rate-limit", async () => {
  return vi.importActual<typeof import("@/lib/rate-limit")>("@/lib/rate-limit")
})

vi.mock("@/lib/cache", async () => {
  return vi.importActual<typeof import("@/lib/cache")>("@/lib/cache")
})

vi.mock("@/lib/database", () => ({
  Prisma: { DbNull: Symbol("DbNull"), JsonNull: Symbol("JsonNull") },
  db: {
    tenant: {
      updateMany: mockTenantUpdateMany,
      findMany: mockTenantFindMany,
      findUnique: mockTenantFindUnique,
    },
    customDomain: {
      findMany: mockCustomDomainFindMany,
    },
    setting: {
      findMany: mockSettingFindMany,
    },
    $transaction: mockTransaction,
  },
  getTenantDb: vi.fn(),
  clearTenantDatabaseCooldown: vi.fn(),
  evictOwnerMasterInfraCache: vi.fn(),
}))

vi.mock("@/lib/enterprise-db", () => ({
  dropEnterpriseDb: mockDropEnterpriseDb,
}))

vi.mock("@/lib/r2", () => ({
  deleteTenantStorage: mockDeleteTenantStorage,
}))

vi.mock("@/lib/vercel-client", () => ({
  deleteVercelProject: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("dns/promises", () => ({
  resolve4: (...args: unknown[]) => mockResolve4(...args),
  resolveCname: (...args: unknown[]) => mockResolveCname(...args),
  resolveTxt: (...args: unknown[]) => mockResolveTxt(...args),
}))

import { isSafeHref, safeHrefOrUndefined } from "@/lib/safe-href"
import { signMemberAccessToken, verifyMemberAccessToken } from "@/lib/member-auth"
import { rateLimit } from "@/lib/rate-limit"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { resolveExplorerUrl } from "@/lib/api/explorer-url"
import { isCrossOriginSubdomainCsrf } from "@/lib/api/route-helpers"
import { removeWorkspace } from "@/lib/workspace-deletion"
import { encryptValue } from "@/lib/ssh-crypto"
import { workspaceBackupSchema, restoreBackupContent } from "@/lib/workspace-backup"
import { invalidatePattern } from "@/lib/cache"
import { getPlatformSettings, syncPlatformSettingsCache } from "@/lib/settings"
import { buildServerVerificationToken, buildVerificationToken, diagnoseDomainDns, PUBLIC_CNAME_TARGET } from "@/lib/domain-dns"
import { createEphemeralS3Client, createS3Client } from "@/lib/s3-client"
import { auditWebsiteQuality } from "@/lib/infrastructure/website-quality-audit"
import { inferFieldType } from "@/lib/docx-template-parser"
import { sampleEntryData } from "@/lib/sample-content/values"
import { generateFaqJsonLd } from "@/lib/seo"
import { sanitizePdfFilenameSegment } from "@/lib/pdf-generator"

function signCustomJwt(header: Record<string, unknown>, payload: Record<string, unknown>, secret: string): string {
  const b64 = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_")
  const h = b64(header)
  const p = b64(payload)
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${h}.${p}`)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
  return `${h}.${p}.${sig}`
}

describe("Batch 4 — Wave 4A: Auth, Crypto, CSRF, URL & Sanitizer Hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("safeHref blocks backslash open redirects and strips control characters on return", () => {
    expect(isSafeHref("/\\evil.com")).toBe(false)
    expect(isSafeHref("/foo\\bar")).toBe(false)
    expect(isSafeHref("/valid/path")).toBe(true)
    expect(safeHrefOrUndefined("https://sacms.cloud/docs\r\n")).toBe("https://sacms.cloud/docs")
    expect(safeHrefOrUndefined("java\tscript:alert(1)")).toBeUndefined()
  })

  it("verifyMemberAccessToken requires alg=HS256 and a valid future numeric exp", () => {
    const secret = "unit-test-jwt-secret-123456"
    const now = Math.floor(Date.now() / 1000)

    const valid = signMemberAccessToken(
      { sub: "m1", email: "a@b.com", tenantId: "t1", tenantSlug: "acme", role: "member" },
      secret,
    )
    expect(verifyMemberAccessToken(valid.token, secret)?.sub).toBe("m1")

    const algNone = signCustomJwt({ alg: "none", typ: "JWT" }, { sub: "m1", exp: now + 600 }, secret)
    expect(verifyMemberAccessToken(algNone, secret)).toBeNull()

    const noExp = signCustomJwt({ alg: "HS256", typ: "JWT" }, { sub: "m1" }, secret)
    expect(verifyMemberAccessToken(noExp, secret)).toBeNull()

    const zeroExp = signCustomJwt({ alg: "HS256", typ: "JWT" }, { sub: "m1", exp: 0 }, secret)
    expect(verifyMemberAccessToken(zeroExp, secret)).toBeNull()

    const expired = signCustomJwt({ alg: "HS256", typ: "JWT" }, { sub: "m1", exp: now }, secret)
    expect(verifyMemberAccessToken(expired, secret)).toBeNull()
  })

  it("rateLimit Redis uses fixed-window EXPIRE only on count=1 and does not extend TTL on blocked retries", async () => {
    mockRedis.incr.mockResolvedValueOnce(1)
    mockRedis.expire.mockResolvedValueOnce(1)
    const first = await rateLimit("fixed-win-user", { limit: 2, windowSeconds: 60 })
    expect(first.success).toBe(true)
    expect(mockRedis.expire).toHaveBeenCalledTimes(1)

    mockRedis.incr.mockResolvedValueOnce(3)
    mockRedis.ttl.mockResolvedValueOnce(42)
    const blocked = await rateLimit("fixed-win-user", { limit: 2, windowSeconds: 60 })
    expect(blocked.success).toBe(false)
    expect(mockRedis.expire).toHaveBeenCalledTimes(1)
  })

  it("sanitizeHtml strips style, form, input, and iframe tags while preserving prose", () => {
    const dirty =
      "<style>body{display:none}</style><form action='https://evil.test'><input name='pw'></form><iframe src='https://evil.test'></iframe><p>Aman&nbsp;kok</p>"
    expect(sanitizeHtml(dirty)).toBe("<p>Aman kok</p>")
  })

  it("resolveExplorerUrl rejects encoded path traversal and backslash tricks", () => {
    const origin = "https://cms.example.test"
    expect(resolveExplorerUrl("/api/public/alpha/%2e%2e/beta/content", origin, "alpha")).toBeNull()
    expect(resolveExplorerUrl("/api/public/alpha/..\\beta", origin, "alpha")).toBeNull()
    expect(resolveExplorerUrl("/api/public/alpha/content%2f..%2fadmin", origin, "alpha")).toBeNull()
    expect(resolveExplorerUrl("/api/public/alpha/content/posts", origin, "alpha")?.pathname).toBe(
      "/api/public/alpha/content/posts",
    )
  })

  it("isCrossOriginSubdomainCsrf blocks Sec-Fetch-Site cross-site, null origin, spoofed forwarded host, and HTTPS downgrade", () => {
    const crossSiteNoOrigin = new NextRequest("https://app.sacms.cloud/api/tenant/acme/content", {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
    })
    expect(isCrossOriginSubdomainCsrf(crossSiteNoOrigin)).toBe(true)

    const nullOrigin = new NextRequest("https://app.sacms.cloud/api/tenant/acme/content", {
      method: "POST",
      headers: { origin: "null", host: "app.sacms.cloud" },
    })
    expect(isCrossOriginSubdomainCsrf(nullOrigin)).toBe(true)

    // Attacker spoofs left-most x-forwarded-host, trusted proxy appends real host at right-most position
    const spoofedFwdHost = new NextRequest("https://app.sacms.cloud/api/tenant/acme/content", {
      method: "POST",
      headers: {
        origin: "https://evil.attacker.test",
        "x-forwarded-host": "evil.attacker.test, app.sacms.cloud",
      },
    })
    expect(isCrossOriginSubdomainCsrf(spoofedFwdHost)).toBe(true)

    const prevEnv = process.env.NODE_ENV
    ;(process.env as Record<string, string>).NODE_ENV = "production"
    try {
      const downgrade = new NextRequest("https://app.sacms.cloud/api/tenant/acme/content", {
        method: "POST",
        headers: {
          origin: "http://app.sacms.cloud",
          host: "app.sacms.cloud",
          "x-forwarded-proto": "https",
        },
      })
      expect(isCrossOriginSubdomainCsrf(downgrade)).toBe(true)
    } finally {
      ;(process.env as Record<string, string>).NODE_ENV = prevEnv ?? "test"
    }
  })
})

describe("Batch 4 — Wave 4B: Deletion, Backup, Cache, Settings, DNS & S3 Hardening", () => {
  const originalDbUrl = process.env.DATABASE_URL

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.DATABASE_URL = "postgresql://sacms:pw@pg.internal:5432/sacms"
  })

  it("removeWorkspace decrypts sibling databaseUrls with different IVs and does NOT drop shared DB", async () => {
    const sharedManagedUrl = "postgresql://sacms:pw@pg.internal:5432/sacms_tenant_acme"
    const encWorkspaceA = encryptValue(sharedManagedUrl)
    const encWorkspaceB = encryptValue(sharedManagedUrl)
    expect(encWorkspaceA).not.toBe(encWorkspaceB)

    mockTenantUpdateMany.mockResolvedValueOnce({ count: 1 })
    mockCustomDomainFindMany.mockResolvedValueOnce([])
    mockTenantFindUnique.mockResolvedValueOnce({ vercelProjectId: null, customDomain: null })
    mockDeleteTenantStorage.mockResolvedValueOnce(undefined)
    mockTenantFindMany.mockResolvedValueOnce([{ id: "tenant-b", databaseUrl: encWorkspaceB }])
    mockTransaction.mockImplementationOnce(async (cb: (tx: unknown) => Promise<void>) =>
      cb({
        subscription: { updateMany: vi.fn() },
        customPlanOverride: { deleteMany: vi.fn() },
        licenseCache: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        setting: { deleteMany: vi.fn() },
        tenant: { deleteMany: vi.fn() },
      }),
    )
    mockRedis.scan.mockResolvedValue(["0", []])

    await removeWorkspace({ id: "tenant-a", slug: "acme", name: "Acme", databaseUrl: encWorkspaceA })
    expect(mockDropEnterpriseDb).not.toHaveBeenCalled()
    process.env.DATABASE_URL = originalDbUrl
  })

  it("workspaceBackupSchema rejects javascript: docxTemplateUrl and restoreBackupContent preserves locales without spoofing authors", async () => {
    const bad = workspaceBackupSchema.safeParse({
      version: "1.2",
      data: {
        contentTypes: [{ id: "ct1", name: "Surat", slug: "surat", docxTemplateUrl: "javascript:alert(1)" }],
      },
    })
    expect(bad.success).toBe(false)

    const good = workspaceBackupSchema.parse({
      version: "1.2",
      tenant: { id: "t1" },
      data: {
        contentTypes: [{ id: "ct1", name: "Posts", slug: "posts", docxTemplateUrl: "https://cdn.sacms.cloud/tpl.docx" }],
        singleTypes: [{ id: "st1", name: "Home", slug: "home" }],
        contentEntries: [
          {
            id: "e1",
            contentTypeId: "ct1",
            documentId: "doc-1",
            locale: "en",
            data: { title: "Hello" },
            createdBy: "spoofed-super-admin",
            updatedBy: "spoofed-super-admin",
          },
        ],
        singleTypeData: [{ singleTypeId: "st1", locale: "en", data: { heading: "Welcome" } }],
      },
    })

    const entryUpsert = vi.fn().mockResolvedValue({ id: "e1" })
    const entryFindFirst = vi.fn().mockResolvedValue(null)
    const singleUpsert = vi.fn().mockResolvedValue({ id: "s1" })
    const tx = {
      contentTypeGroup: { upsert: vi.fn() },
      contentType: { upsert: vi.fn().mockResolvedValue({ id: "ct1" }) },
      singleType: { upsert: vi.fn().mockResolvedValue({ id: "st1" }) },
      component: { upsert: vi.fn() },
      schemaField: { deleteMany: vi.fn(), createMany: vi.fn() },
      contentEntry: { findFirst: entryFindFirst, upsert: entryUpsert },
      tenantSingleTypeAssignment: { upsert: singleUpsert },
    }

    await restoreBackupContent(tx as never, "t1", good, [])

    expect(entryFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ documentId: "doc-1", locale: "en" }),
      }),
    )
    expect(entryUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ locale: "en" }),
      }),
    )
    const upsertCreate = entryUpsert.mock.calls[0][0].create as Record<string, unknown>
    expect(upsertCreate.createdBy).toBeUndefined()
    expect(upsertCreate.updatedBy).toBeUndefined()
    expect(singleUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId_singleTypeId_locale: { tenantId: "t1", singleTypeId: "st1", locale: "en" } },
      }),
    )
  })

  it("invalidatePattern breaks out safely if Redis scan returns NaN cursor", async () => {
    mockRedis.scan.mockResolvedValueOnce(["not-a-number", ["k1"]])
    mockRedis.del.mockResolvedValueOnce(1)
    await invalidatePattern("content:acme:*")
    expect(mockRedis.scan).toHaveBeenCalledTimes(1)
    expect(mockRedis.del).toHaveBeenCalledWith("k1")
  })

  it("settings caches SECRET_SETTING_KEYS encrypted in Redis and decrypts them on read", async () => {
    const cacheBox: { value: Record<string, unknown> | null } = { value: null }
    mockRedis.get.mockImplementation(async () => cacheBox.value)
    mockRedis.set.mockImplementation(async (_k: string, value: Record<string, unknown>) => {
      cacheBox.value = value
      return "OK"
    })
    mockSettingFindMany.mockResolvedValueOnce([
      { key: "maintenanceMessage", value: "SaCMS Prod" },
      { key: "smtpPass", value: "super-secret-smtp-password" },
      { key: "midtransServerKey", value: "SB-Mid-server-SECRET" },
    ])

    const first = await getPlatformSettings()
    expect(first.smtpPass).toBe("super-secret-smtp-password")
    expect(cacheBox.value).not.toBeNull()
    expect(String(cacheBox.value?.smtpPass)).toMatch(/^enc:v1:/)
    expect(String(cacheBox.value?.smtpPass)).not.toContain("super-secret-smtp-password")
    expect(String(cacheBox.value?.midtransServerKey)).toMatch(/^enc:v1:/)
    expect(cacheBox.value?.maintenanceMessage).toBe("SaCMS Prod")

    // Second read comes from Redis cache and decrypts back transparently
    const fromCache = await getPlatformSettings()
    expect(fromCache.smtpPass).toBe("super-secret-smtp-password")
    expect(fromCache.midtransServerKey).toBe("SB-Mid-server-SECRET")

    // syncPlatformSettingsCache also encrypts secrets before saving
    mockSettingFindMany.mockResolvedValueOnce([])
    await syncPlatformSettingsCache({ aiGatewayApiKey: "vck_live_secret_key" })
    expect(String(cacheBox.value?.aiGatewayApiKey)).toMatch(/^enc:v1:/)
    expect(String(cacheBox.value?.aiGatewayApiKey)).not.toContain("vck_live_secret_key")
  })

  it("domain-dns derives HMAC from NEXTAUTH_SECRET in production when DOMAIN_VERIFY_SECRET is unset and rejects legacy base64", async () => {
    const prevNodeEnv = process.env.NODE_ENV
    const prevVerifySecret = process.env.DOMAIN_VERIFY_SECRET
    const prevNextAuthSecret = process.env.NEXTAUTH_SECRET

    ;(process.env as Record<string, string>).NODE_ENV = "production"
    delete process.env.DOMAIN_VERIFY_SECRET
    process.env.NEXTAUTH_SECRET = "prod-super-secret-key-999"

    try {
      const tenantId = "tenant_prod_abc"
      const serverToken = buildServerVerificationToken(tenantId)
      const legacyToken = buildVerificationToken(tenantId)
      expect(serverToken).not.toBe(legacyToken)
      expect(serverToken).toMatch(/^sacms-verify=[0-9a-f]{32}$/)

      mockResolve4.mockRejectedValue(new Error("ENOTFOUND"))
      mockResolveCname.mockResolvedValue([PUBLIC_CNAME_TARGET])
      mockResolveTxt.mockResolvedValue([[legacyToken]])

      const diag = await diagnoseDomainDns("app.example.com", tenantId)
      expect(diag.verified).toBe(false)
    } finally {
      ;(process.env as Record<string, string>).NODE_ENV = prevNodeEnv ?? "test"
      if (prevVerifySecret !== undefined) process.env.DOMAIN_VERIFY_SECRET = prevVerifySecret
      else delete process.env.DOMAIN_VERIFY_SECRET
      if (prevNextAuthSecret !== undefined) process.env.NEXTAUTH_SECRET = prevNextAuthSecret
      else delete process.env.NEXTAUTH_SECRET
    }
  })

  it("createEphemeralS3Client does not pollute or evict pooled createS3Client entries", () => {
    const pooled = createS3Client("https://s3.sacms.test", "ak1", "sk1", "us-east-1")
    const ephemeral = createEphemeralS3Client("https://s3.sacms.test", "ak1", "sk1", "us-east-1")
    expect(ephemeral).not.toBe(pooled)
    ephemeral.destroy()
    const pooledAgain = createS3Client("https://s3.sacms.test", "ak1", "sk1", "us-east-1")
    expect(pooledAgain).toBe(pooled)
  })
})

describe("Batch 4 — Wave 4C: Quality Audit, DOCX Inference, Sample Content, SEO & PDF Hygiene", () => {
  it("auditWebsiteQuality catches sacms_live_* and NEXT_PUBLIC_SACMS_API_KEY leaks in client components", () => {
    const result = auditWebsiteQuality({
      files: [
        {
          path: "src/components/widget.tsx",
          content: `'use client'\nexport const key = "sacms_live_abc123456789xyz"`,
        },
        {
          path: "src/app/layout.tsx",
          content: `import { Inter } from "next/font/google"\nconst inter = Inter({ variable: "--font-sans" })`,
        },
      ],
    })
    expect(result.blockers.some((b) => b.includes("Paparan secret"))).toBe(true)

    const safeResult = auditWebsiteQuality({
      files: [
        {
          path: "src/components/widget.tsx",
          content: `'use client'\nexport const sacms_client_config_name = "demo"`,
        },
      ],
    })
    expect(safeResult.blockers.some((b) => b.includes("Paparan secret"))).toBe(false)
  })

  it("inferFieldType uses token boundaries so nama_siswa, jadwal, posisi, ekonomi, korporasi stay text", () => {
    expect(inferFieldType("nama_siswa")).toBe("text")
    expect(inferFieldType("jadwal_rapat")).toBe("text")
    expect(inferFieldType("posisi_jabatan")).toBe("text")
    expect(inferFieldType("sektor_ekonomi")).toBe("text")
    expect(inferFieldType("korporasi")).toBe("text")
    expect(inferFieldType("no_wa")).toBe("phone")
    expect(inferFieldType("isi_surat")).toBe("textarea")
    expect(inferFieldType("email_pemohon")).toBe("email")
    expect(inferFieldType("jumlah_biaya")).toBe("currency")
    expect(inferFieldType("nomor_surat")).toBe("number")
  })

  it("sampleEntryData supports plain string[] select choices without emitting 'undefined'", () => {
    const ct = {
      name: "Jadwal",
      slug: "jadwal",
      fields: [
        { name: "Shift", slug: "shift", type: "select", options: { choices: ["pagi", "sore"] } },
        { name: "Hari", slug: "hari", type: "multiselect", options: { choices: ["senin", "selasa"] } },
      ],
    }
    const data = sampleEntryData(ct as never, ["shift", "hari"], {
      index: 0,
      contentTypeName: "Jadwal",
      relationIds: () => [],
      schema: { contentTypes: [], singleTypes: [], components: [] },
    })
    expect(data).toEqual({ shift: "pagi", hari: ["senin"] })
  })

  it("generateFaqJsonLd handles null/undefined answers gracefully", () => {
    const jsonLd = generateFaqJsonLd([
      { question: "Apa itu SaCMS?", answer: null },
      { question: "Gratis?", answer: "<p>Ya</p>" },
    ])
    expect(jsonLd?.mainEntity[0].acceptedAnswer.text).toBe("")
    expect(jsonLd?.mainEntity[1].acceptedAnswer.text).toBe("Ya")
  })

  it("sanitizePdfFilenameSegment removes path traversal and unsafe filename chars", () => {
    expect(sanitizePdfFilenameSegment("../../etc/passwd")).toBe("etc_passwd")
    expect(sanitizePdfFilenameSegment("INV/2026\\001<>:?*")).toBe("INV_2026_001")
    expect(sanitizePdfFilenameSegment("...", "fallback")).toBe("fallback")
  })
})
