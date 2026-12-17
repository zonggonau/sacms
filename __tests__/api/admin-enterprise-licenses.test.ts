import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockLicenseCreate,
  mockLicenseFindMany,
  mockLicenseFindUnique,
  mockLicenseUpdate,
  mockLicenseDelete,
  mockLicenseCount,
  mockLicenseAggregate,
  mockLicenseCacheFindFirst,
  mockLicenseCacheDeleteMany,
  mockTenantFindFirst,
  mockActivationCount,
  mockActivationFindFirst,
  mockActivationDelete,
  mockTransaction,
  mockGenerateLicenseKey,
  mockParseLicenseKey,
  mockIsLicenseExpired,
  mockGetLicenseFromDb,
  mockUpsertLicenseCache,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockLicenseCreate: vi.fn(),
  mockLicenseFindMany: vi.fn(),
  mockLicenseFindUnique: vi.fn(),
  mockLicenseUpdate: vi.fn(),
  mockLicenseDelete: vi.fn(),
  mockLicenseCount: vi.fn(),
  mockLicenseAggregate: vi.fn(),
  mockLicenseCacheFindFirst: vi.fn(),
  mockLicenseCacheDeleteMany: vi.fn(),
  mockTenantFindFirst: vi.fn(),
  mockActivationCount: vi.fn(),
  mockActivationFindFirst: vi.fn(),
  mockActivationDelete: vi.fn(),
  mockTransaction: vi.fn(),
  mockGenerateLicenseKey: vi.fn(() => "SACMS-mockpayload.mocksig"),
  mockParseLicenseKey: vi.fn(),
  mockIsLicenseExpired: vi.fn(),
  mockGetLicenseFromDb: vi.fn(),
  mockUpsertLicenseCache: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    SETTINGS_UPDATED: "settings.updated",
    LICENSE_GENERATED: "license.generated",
    LICENSE_REVEALED: "license.revealed",
    LICENSE_UPDATED: "license.updated",
    LICENSE_REVOKED: "license.revoked",
    LICENSE_REACTIVATED: "license.reactivated",
    LICENSE_DELETED: "license.deleted",
    LICENSE_ACTIVATION_RELEASED: "license.activation_released",
  },
}))
vi.mock("@/lib/license", () => ({
  LICENSE_GRACE_PERIOD_DAYS: 7,
  generateLicenseKey: mockGenerateLicenseKey,
  parseLicenseKey: mockParseLicenseKey,
  isLicenseExpired: mockIsLicenseExpired,
  getLicenseFromDb: mockGetLicenseFromDb,
  upsertLicenseCache: mockUpsertLicenseCache,
}))
vi.mock("@/lib/database", () => ({
  db: {
    enterpriseLicense: {
      create: mockLicenseCreate,
      findMany: mockLicenseFindMany,
      findUnique: mockLicenseFindUnique,
      update: mockLicenseUpdate,
      delete: mockLicenseDelete,
      count: mockLicenseCount,
      aggregate: mockLicenseAggregate,
    },
    licenseCache: {
      findFirst: mockLicenseCacheFindFirst,
      deleteMany: mockLicenseCacheDeleteMany,
    },
    tenant: {
      findFirst: mockTenantFindFirst,
    },
    licenseActivation: {
      count: mockActivationCount,
      findFirst: mockActivationFindFirst,
      delete: mockActivationDelete,
    },
    $transaction: mockTransaction,
  },
}))

import { POST as generateLicense } from "@/app/api/admin/license/generate/route"
import { GET as listLicenses } from "@/app/api/admin/license/list/route"
import { PATCH as patchLicense, DELETE as deleteLicense } from "@/app/api/admin/license/[id]/route"
import { DELETE as releaseActivation } from "@/app/api/admin/license/[id]/activations/[activationId]/route"
import { POST as validateEnterprise } from "@/app/api/enterprise/validate/route"
import { POST as activateUserLicense } from "@/app/api/user/license/activate/route"

describe("Admin Enterprise Licenses API hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "sa-1", email: "sa@sacms.cloud", role: "super_admin" },
    })
    mockLicenseCacheDeleteMany.mockResolvedValue({ count: 0 })
    mockLicenseAggregate.mockResolvedValue({ _sum: { priceIdr: 500_000_000 } })
  })

  it("POST /generate rejects invalid/past expiresAt, illegal type, and INT4 overflow", async () => {
    const badDateRes = await generateLicense(
      new NextRequest("http://localhost/api/admin/license/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerName: "Acme", expiresAt: "not-a-date" }),
      }),
      { params: Promise.resolve({}) },
    )
    expect(badDateRes.status).toBe(400)

    const pastDateRes = await generateLicense(
      new NextRequest("http://localhost/api/admin/license/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerName: "Acme", expiresAt: "2020-01-01T00:00:00Z" }),
      }),
      { params: Promise.resolve({}) },
    )
    expect(pastDateRes.status).toBe(400)

    const overflowRes = await generateLicense(
      new NextRequest("http://localhost/api/admin/license/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: "Acme",
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          priceIdr: 3_000_000_000,
        }),
      }),
      { params: Promise.resolve({}) },
    )
    expect(overflowRes.status).toBe(400)
    expect(mockLicenseCreate).not.toHaveBeenCalled()
  })

  it("GET /list clamps limit to 100, recovers from invalid page, and returns KPI summary", async () => {
    mockLicenseFindMany.mockResolvedValueOnce([])
    mockLicenseCount.mockResolvedValue(2)

    const res = await listLicenses(
      new NextRequest("http://localhost/api/admin/license/list?page=abc&limit=9999&status=expiring_soon"),
      { params: Promise.resolve({}) },
    )
    expect(res.status).toBe(200)
    expect(mockLicenseFindMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 100 }))
    const body = await res.json()
    expect(body.page).toBe(1)
    expect(body.summary.activeContractValueIdr).toBe(500_000_000)
  })

  it("DELETE /[id] blocks deleting unexpired revoked licenses (prevents RSA revocation bypass) and activated licenses", async () => {
    // 1. Revoked license still unexpired -> MUST return 409 so blacklist row cannot be erased
    mockLicenseFindUnique.mockResolvedValueOnce({
      id: "lic-revoked",
      licenseKey: "SACMS-revoked.sig",
      customerName: "Leaked Co",
      customerEmail: "leak@test.com",
      status: "revoked",
      expiresAt: new Date(Date.now() + 30 * 86_400_000),
    })
    const revokedDel = await deleteLicense(new NextRequest("http://localhost/api/admin/license/lic-revoked", { method: "DELETE" }), {
      params: Promise.resolve({ id: "lic-revoked" }),
    })
    expect(revokedDel.status).toBe(409)
    expect(mockLicenseDelete).not.toHaveBeenCalled()

    // 2. Active license with LicenseActivation row (even if LicenseCache is empty) -> MUST return 409
    mockLicenseFindUnique.mockResolvedValueOnce({
      id: "lic-bound",
      licenseKey: "SACMS-bound.sig",
      customerName: "Bound Co",
      customerEmail: "bound@test.com",
      status: "active",
      expiresAt: new Date(Date.now() + 30 * 86_400_000),
    })
    mockLicenseCacheFindFirst.mockResolvedValueOnce(null)
    mockTenantFindFirst.mockResolvedValueOnce(null)
    mockActivationCount.mockResolvedValueOnce(1)

    const boundDel = await deleteLicense(new NextRequest("http://localhost/api/admin/license/lic-bound", { method: "DELETE" }), {
      params: Promise.resolve({ id: "lic-bound" }),
    })
    expect(boundDel.status).toBe(409)
    expect(mockLicenseDelete).not.toHaveBeenCalled()
  })

  it("PATCH /[id] rejects INT4 overflow and audits LICENSE_REVOKED when revoking", async () => {
    mockLicenseFindUnique.mockResolvedValueOnce({
      id: "lic-1",
      licenseKey: "SACMS-1.sig",
      customerName: "Acme",
      customerEmail: "a@test.com",
      status: "active",
      storageGb: 100,
      aiCredits: 5000,
      maxInstances: 3,
      maxWorkspaces: 100,
      priceIdr: 200_000_000,
    })
    const overflowRes = await patchLicense(
      new NextRequest("http://localhost/api/admin/license/lic-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storageGb: 2_147_483_648 }),
      }),
      { params: Promise.resolve({ id: "lic-1" }) },
    )
    expect(overflowRes.status).toBe(400)

    mockLicenseFindUnique.mockResolvedValueOnce({
      id: "lic-1",
      licenseKey: "SACMS-1.sig",
      customerName: "Acme",
      customerEmail: "a@test.com",
      status: "active",
      storageGb: 100,
      aiCredits: 5000,
      maxInstances: 3,
      maxWorkspaces: 100,
      priceIdr: 200_000_000,
    })
    mockLicenseUpdate.mockResolvedValueOnce({
      id: "lic-1",
      status: "revoked",
      storageGb: 100,
      aiCredits: 5000,
      maxInstances: 3,
      maxWorkspaces: 100,
      priceIdr: 200_000_000,
    })
    const revokeRes = await patchLicense(
      new NextRequest("http://localhost/api/admin/license/lic-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "revoked" }),
      }),
      { params: Promise.resolve({ id: "lic-1" }) },
    )
    expect(revokeRes.status).toBe(200)
    expect(mockLicenseCacheDeleteMany).toHaveBeenCalledWith({ where: { licenseKey: "SACMS-1.sig" } })
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "license.revoked" }))
  })

  it("DELETE /activations/[activationId] releases slot and clears user LicenseCache", async () => {
    mockActivationFindFirst.mockResolvedValueOnce({
      id: "act-1",
      userId: "user-9",
      userEmail: "wrong@test.com",
      license: { id: "lic-1", licenseKey: "SACMS-1.sig", customerName: "Acme" },
    })
    mockTransaction.mockImplementationOnce(async (fn: any) =>
      fn({
        licenseActivation: { delete: mockActivationDelete.mockResolvedValueOnce({}) },
        licenseCache: { deleteMany: mockLicenseCacheDeleteMany.mockResolvedValueOnce({ count: 1 }) },
      }),
    )

    const res = await releaseActivation(
      new NextRequest("http://localhost/api/admin/license/lic-1/activations/act-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "lic-1", activationId: "act-1" }) },
    )
    expect(res.status).toBe(200)
    expect(mockActivationDelete).toHaveBeenCalledWith({ where: { id: "act-1" } })
    expect(mockLicenseCacheDeleteMany).toHaveBeenCalledWith({
      where: { id: "user-9", licenseKey: "SACMS-1.sig" },
    })
  })

  it("POST /api/enterprise/validate returns quota fields for active licenses", async () => {
    const future = new Date(Date.now() + 60 * 86_400_000)
    mockParseLicenseKey.mockReturnValueOnce({ payload: { exp: Math.floor(future.getTime() / 1000) } })
    mockIsLicenseExpired.mockReturnValueOnce(false)
    mockLicenseFindUnique.mockResolvedValueOnce({
      id: "lic-1",
      licenseKey: "SACMS-ok.sig",
      customerName: "Acme",
      customerEmail: "a@test.com",
      organization: "Acme Inc",
      type: "enterprise",
      features: ["self-host"],
      storageGb: 500,
      aiCredits: 15000,
      maxWorkspaces: 500,
      expiresAt: future,
      issuedAt: new Date(),
      status: "active",
    })
    mockLicenseUpdate.mockResolvedValueOnce({})

    const res = await validateEnterprise(
      new NextRequest("http://localhost/api/enterprise/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ licenseKey: "SACMS-ok.sig" }),
      }),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ valid: true, storageGb: 500, aiCredits: 15000, maxWorkspaces: 500 })
  })

  it("POST /api/user/license/activate rejects HTTP 200 { valid: false, status: 'revoked' } from LICENSE_SERVER_URL", async () => {
    const prevUrl = process.env.LICENSE_SERVER_URL
    process.env.LICENSE_SERVER_URL = "https://license.sacms.cloud"
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ valid: false, status: "revoked", error: "This license has been revoked." }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    )

    try {
      vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "u-1", email: "u1@test.com", role: "owner" } })
      mockParseLicenseKey.mockReturnValueOnce({
        payload: {
          name: "Acme",
          type: "enterprise",
          features: [],
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 86_400,
        },
      })
      mockIsLicenseExpired.mockReturnValueOnce(false)
      mockGetLicenseFromDb.mockResolvedValueOnce(null)

      const res = await activateUserLicense(
        new NextRequest("http://localhost/api/user/license/activate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ licenseKey: "SACMS-revoked.sig" }),
        }),
      )
      expect(res.status).toBe(400)
      expect(mockUpsertLicenseCache).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
      if (prevUrl === undefined) delete process.env.LICENSE_SERVER_URL
      else process.env.LICENSE_SERVER_URL = prevUrl
    }
  })
})
