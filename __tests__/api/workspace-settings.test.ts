import { describe, it, expect, beforeEach, vi } from "vitest"
import { NextRequest } from "next/server"

vi.mock("server-only", () => ({}))

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}))

vi.mock("@/lib/tenant-access", () => ({
  getTenantAccess: vi.fn(),
}))

vi.mock("@/lib/audit-log", () => ({
  logAudit: vi.fn(),
  AuditAction: { SETTINGS_UPDATED: "settings.updated" },
}))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true, limit: 5, remaining: 4, resetAt: Date.now() + 60_000 }),
}))

vi.mock("@/lib/license", () => ({
  INSTANCE_LICENSE_ID: "instance",
  isEnterpriseTenant: vi.fn().mockResolvedValue(false),
}))

vi.mock("@/lib/safe-url", () => ({
  assertPublicHost: vi.fn().mockResolvedValue(undefined),
  SsrfError: class SsrfError extends Error {},
}))

import { getServerSession } from "next-auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { db } from "@/lib/database"
import { rateLimit } from "@/lib/rate-limit"
import { GET as getSettings, PUT as putSettings } from "@/app/api/tenant/[tenant]/settings/route"
import { whiteLabelSchema, GET as getWhiteLabel } from "@/app/api/tenant/[tenant]/white-label/route"
import { POST as postEmailTest } from "@/app/api/tenant/[tenant]/email/test/route"
import { POST as postImport } from "@/app/api/tenant/[tenant]/import/route"

const mockDb = db as any
const mockGetSession = getServerSession as unknown as ReturnType<typeof vi.fn>
const mockGetAccess = getTenantAccess as unknown as ReturnType<typeof vi.fn>
const mockRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>

describe("workspace settings, white-label, SMTP test & import security", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRateLimit.mockResolvedValue({ success: true, limit: 5, remaining: 4, resetAt: Date.now() + 60_000 })
    mockGetSession.mockResolvedValue({
      user: { id: "owner-1", email: "owner@acme.com", role: "user" },
    })
    mockGetAccess.mockResolvedValue({
      tenantId: "t-1",
      role: "owner",
      tenant: { id: "t-1", slug: "acme", status: "active", plan: "pro" },
    })
  })

  it("masks smtpPassword in GET /settings even for owner and ignores masked value on PUT /settings", async () => {
    mockDb.tenant = {
      findUnique: vi.fn().mockResolvedValue({
        id: "t-1",
        name: "Acme",
        description: "",
        plan: "pro",
        status: "active",
        databaseUrl: null,
        subscriptions: [],
      }),
    }
    mockDb.setting = {
      findMany: vi.fn().mockResolvedValue([
        { key: "t-1_smtpPassword", value: "super-secret-pass", tenantId: "t-1" },
      ]),
    }
    mockDb.apiKey = { findMany: vi.fn().mockResolvedValue([]) }

    const getReq = new NextRequest("http://localhost:3000/api/tenant/acme/settings")
    const getRes = await getSettings(getReq, { params: Promise.resolve({ tenant: "acme" }) })
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get("cache-control")).toBe("private, no-store")
    const getJson = await getRes.json()
    expect(getJson.settings.smtpPassword).toBe("••••••••")
    expect(getJson.settings.smtpPasswordConfigured).toBe(true)

    const upsert = vi.fn()
    const update = vi.fn()
    mockDb.$transaction = vi.fn((fn: (tx: unknown) => unknown) =>
      fn({ tenant: { update }, setting: { upsert } }),
    )

    const putReq = new NextRequest("http://localhost:3000/api/tenant/acme/settings", {
      method: "PUT",
      body: JSON.stringify({ name: "Acme New", smtpPassword: "••••••••" }),
    })
    const putRes = await putSettings(putReq, { params: Promise.resolve({ tenant: "acme" }) })
    expect(putRes.status).toBe(200)
    expect(upsert).not.toHaveBeenCalled()
  })

  it("allows empty brandName while rejecting protocol-relative //evil.com URLs and viewer GET /white-label", async () => {
    expect(whiteLabelSchema.safeParse({ brandName: "", brandLogo: "/api/media/serve?key=a" }).success).toBe(true)
    expect(whiteLabelSchema.safeParse({ brandLogo: "//evil.com/pwn.png" }).success).toBe(false)

    mockGetAccess.mockResolvedValueOnce({
      tenantId: "t-1",
      role: "viewer",
      tenant: { id: "t-1", slug: "acme", status: "active", plan: "pro" },
    })
    const req = new NextRequest("http://localhost:3000/api/tenant/acme/white-label")
    expect((await getWhiteLabel(req, { params: Promise.resolve({ tenant: "acme" }) })).status).toBe(403)
  })

  it("refuses to use stored SMTP password when smtpHost differs from stored host (anti-exfiltration)", async () => {
    mockDb.setting = {
      findMany: vi.fn().mockResolvedValue([
        { key: "t-1_smtpHost", value: "smtp.real-provider.com" },
        { key: "t-1_smtpPassword", value: "real-secret" },
      ]),
    }
    const req = new NextRequest("http://localhost:3000/api/tenant/acme/email/test", {
      method: "POST",
      body: JSON.stringify({
        toEmail: "test@example.com",
        smtpHost: "smtp.attacker.com",
        smtpPort: "587",
        smtpUser: "user@real.com",
        smtpPassword: "••••••••",
      }),
    })
    const res = await postEmailTest(req, { params: Promise.resolve({ tenant: "acme" }) })
    expect(res.status).toBe(400)
  })

  it("rejects backup imports larger than 25 MB before parsing JSON", async () => {
    const fakeBigFile = new File(["{}"], "huge.json", { type: "application/json" })
    Object.defineProperty(fakeBigFile, "size", { value: 30 * 1024 * 1024 })
    const req = new NextRequest("http://localhost:3000/api/tenant/acme/import", {
      method: "POST",
    })
    vi.spyOn(req, "formData").mockResolvedValue({
      get: () => fakeBigFile,
    } as unknown as FormData)

    const res = await postImport(req, { params: Promise.resolve({ tenant: "acme" }) })
    expect(res.status).toBe(400)
  })
})
