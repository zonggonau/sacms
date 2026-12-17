import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockSettingUpsert,
  mockGetPlatformSettings,
  mockSyncPlatformSettingsCache,
  mockGetResolvedAiConfig,
  mockGetResolvedMailConfig,
  mockSafeFetch,
  mockAssertPublicHost,
  mockInvalidatePattern,
  mockRedisDel,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockSettingUpsert: vi.fn(),
  mockGetPlatformSettings: vi.fn(),
  mockSyncPlatformSettingsCache: vi.fn(),
  mockGetResolvedAiConfig: vi.fn(),
  mockGetResolvedMailConfig: vi.fn(),
  mockSafeFetch: vi.fn(),
  mockAssertPublicHost: vi.fn(),
  mockInvalidatePattern: vi.fn(),
  mockRedisDel: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    SETTINGS_UPDATED: "settings.updated",
    SECRET_REVEALED: "settings.secret_revealed",
    CACHE_PURGED: "settings.cache_purged",
  },
}))
vi.mock("@/lib/redis", () => ({
  getRedis: () => ({ del: mockRedisDel }),
}))
vi.mock("@/lib/cache", () => ({
  invalidatePattern: mockInvalidatePattern,
}))
vi.mock("@/lib/safe-url", async () => {
  const actual = await vi.importActual<typeof import("@/lib/safe-url")>("@/lib/safe-url")
  return {
    ...actual,
    safeFetch: mockSafeFetch,
    assertPublicHost: mockAssertPublicHost,
  }
})
vi.mock("@/lib/settings", async () => {
  const actual = await vi.importActual<typeof import("@/lib/settings")>("@/lib/settings")
  return {
    ...actual,
    getPlatformSettings: mockGetPlatformSettings,
    syncPlatformSettingsCache: mockSyncPlatformSettingsCache,
    getResolvedAiConfig: mockGetResolvedAiConfig,
    getResolvedMailConfig: mockGetResolvedMailConfig,
  }
})
vi.mock("@/lib/database", () => ({
  db: {
    setting: {
      upsert: mockSettingUpsert,
    },
  },
}))

import { SsrfError } from "@/lib/safe-url"
import { DEFAULT_PLATFORM_SETTINGS } from "@/lib/settings"
import { PUT as putSettings } from "@/app/api/admin/settings/route"
import { POST as postTestAi } from "@/app/api/admin/settings/test-ai/route"
import { POST as postTestEmail } from "@/app/api/admin/settings/test-email/route"
import { POST as postPurgeCache } from "@/app/api/admin/settings/purge-cache/route"
import { GET as getReveal } from "@/app/api/admin/settings/reveal/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never)
}

describe("Admin Settings Security & APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "super-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
    mockGetPlatformSettings.mockResolvedValue({
      ...DEFAULT_PLATFORM_SETTINGS,
      aiGatewayApiKey: "vck_real_secret",
      smtpHost: "smtp.real.example.com",
      smtpPort: "587",
      smtpUser: "mailer@sacms.cloud",
      smtpPass: "super_secret_smtp_pass",
    })
  })

  it("rejects arbitrary non-allowlisted keys and out-of-range values in PUT /api/admin/settings", async () => {
    const arbitraryRes = await putSettings(
      makeReq("http://localhost/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          settings: {
            tenant123_vercelDeploymentUrl: "https://evil.vercel.app",
          },
        }),
      }),
      CTX
    )
    expect(arbitraryRes.status).toBe(400)
    expect(mockSettingUpsert).not.toHaveBeenCalled()

    const badBoundsRes = await putSettings(
      makeReq("http://localhost/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          settings: {
            smtpPort: "0",
            siteUrl: "javascript:alert(1)",
          },
        }),
      }),
      CTX
    )
    expect(badBoundsRes.status).toBe(400)
    expect(mockSettingUpsert).not.toHaveBeenCalled()
  })

  it("rejects non-super_admin roles on settings mutation", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "adm-1", role: "admin", email: "admin@sacms.cloud" },
    } as never)

    const res = await putSettings(
      makeReq("http://localhost/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { siteName: "Hacked" } }),
      }),
      CTX
    )
    expect(res.status).toBe(403)
  })

  it("blocks SSRF private/metadata URLs in POST /api/admin/settings/test-ai", async () => {
    mockSafeFetch.mockRejectedValueOnce(new SsrfError("Blocked private IP"))

    const res = await postTestAi(
      makeReq("http://localhost/api/admin/settings/test-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: "dummy-key",
          baseUrl: "http://169.254.169.254/latest/meta-data",
        }),
      }),
      CTX
    )
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.message).toContain("publik")
  })

  it("blocks SMTP password exfiltration when masked smtpPass is sent to a different smtpHost", async () => {
    mockGetResolvedMailConfig.mockResolvedValue({
      resendApiKey: "",
      resendFrom: "SaCMS <noreply@mail.sacms.cloud>",
      smtpHost: "smtp.real.example.com",
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: "mailer@sacms.cloud",
      smtpPass: "real-prod-password",
      smtpFrom: "SaCMS <noreply@mail.sacms.cloud>",
    })

    const res = await postTestEmail(
      makeReq("http://localhost/api/admin/settings/test-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetEmail: "admin@sacms.cloud",
          resendApiKey: "",
          smtpHost: "evil-collector.attacker.example",
          smtpPort: "587",
          smtpUser: "mailer@sacms.cloud",
          smtpPass: "••••••••",
        }),
      }),
      CTX
    )
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.message).toContain("password tersimpan")
    expect(mockAssertPublicHost).not.toHaveBeenCalled()
  })

  it("purges only content/pricing cache without wildcard-deleting system:* (protecting system:license-lockout)", async () => {
    const res = await postPurgeCache(
      makeReq("http://localhost/api/admin/settings/purge-cache", { method: "POST" }),
      CTX
    )
    expect(res.status).toBe(200)
    expect(mockInvalidatePattern).toHaveBeenCalledWith("content:*")
    expect(mockInvalidatePattern).toHaveBeenCalledWith("pricing:*")
    expect(mockInvalidatePattern).not.toHaveBeenCalledWith("system:*")
    expect(mockRedisDel).toHaveBeenCalledWith("system:platform-settings")
    expect(mockSyncPlatformSettingsCache).toHaveBeenCalled()
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "settings.cache_purged" })
    )
  })

  it("logs AuditAction.SECRET_REVEALED and sets Cache-Control: no-store on reveal", async () => {
    const res = await getReveal(
      makeReq("http://localhost/api/admin/settings/reveal?key=aiGatewayApiKey"),
      CTX
    )
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toContain("no-store")
    const body = await res.json()
    expect(body.value).toBe("vck_real_secret")
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "settings.secret_revealed",
        data: { key: "aiGatewayApiKey" },
      })
    )
  })
})
