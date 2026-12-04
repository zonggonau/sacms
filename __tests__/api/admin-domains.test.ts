import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockFindMany,
  mockFindUnique,
  mockFindFirst,
  mockCount,
  mockUpdate,
  mockDelete,
  mockDiagnoseDomainDns,
  mockRedisSet,
  mockRedisDel,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockFindMany: vi.fn(),
  mockFindUnique: vi.fn(),
  mockFindFirst: vi.fn(),
  mockCount: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
  mockDiagnoseDomainDns: vi.fn(),
  mockRedisSet: vi.fn(),
  mockRedisDel: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: { SETTINGS_UPDATED: "settings.updated" },
}))
vi.mock("@/lib/redis", () => ({
  getRedis: () => ({
    set: mockRedisSet,
    del: mockRedisDel,
  }),
}))
vi.mock("@/lib/domain-dns", async () => {
  const actual = await vi.importActual<typeof import("@/lib/domain-dns")>("@/lib/domain-dns")
  return {
    ...actual,
    diagnoseDomainDns: mockDiagnoseDomainDns,
  }
})
vi.mock("@/lib/database", () => ({
  db: {
    customDomain: {
      findMany: mockFindMany,
      findUnique: mockFindUnique,
      findFirst: mockFindFirst,
      count: mockCount,
      update: mockUpdate,
      delete: mockDelete,
    },
  },
}))

import { GET, POST, DELETE } from "@/app/api/admin/domains/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never)
}

describe("Admin Domains API (/api/admin/domains)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "admin-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
  })

  it("clamps invalid/huge pagination, applies filters, and returns server expected DNS records", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "dom-1",
        domain: "cms.acme.co.id",
        tenantId: "tenant-1",
        status: "pending",
        target: "cms",
        isPrimary: true,
        verifiedAt: null,
        createdAt: new Date("2026-12-01T00:00:00Z"),
        tenant: { id: "tenant-1", name: "Acme", slug: "acme", plan: "pro", status: "active" },
      },
    ])
    mockCount
      .mockResolvedValueOnce(1) // filtered total
      .mockResolvedValueOnce(10) // totalAll
      .mockResolvedValueOnce(6) // verified
      .mockResolvedValueOnce(3) // pending
      .mockResolvedValueOnce(1) // failed

    const res = await GET(
      makeReq("http://localhost/api/admin/domains?page=abc&limit=999999&status=pending&target=cms&search=acme"),
      CTX
    )
    expect(res.status).toBe(200)
    const body = await res.json()

    expect(body.page).toBe(1)
    expect(body.limit).toBe(100)
    expect(body.totalPages).toBe(1)
    expect(body.totalAll).toBe(10)
    expect(body.verifiedCount).toBe(6)
    expect(body.pendingCount).toBe(3)
    expect(body.failedCount).toBe(1)
    expect(body.domains[0].domainInfo).toMatchObject({
      isApex: false,
      subdomainPrefix: "cms",
      rootDomain: "acme.co.id",
    })
    expect(body.domains[0].expectedRecords.some((r: { type: string }) => r.type === "TXT")).toBe(true)
    expect(body.domains[0].expectedRecords.some((r: { type: string }) => r.type === "CNAME")).toBe(true)

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 100,
        where: expect.objectContaining({
          status: "pending",
          target: "cms",
        }),
      })
    )
  })

  it("rejects invalid POST payloads with 400", async () => {
    const res = await POST(
      makeReq("http://localhost/api/admin/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: "", action: "hack" }),
      }),
      CTX
    )
    expect(res.status).toBe(400)
  })

  it("blocks verifying a custom domain belonging to a suspended workspace (409)", async () => {
    mockFindUnique.mockResolvedValue({
      id: "dom-1",
      domain: "portal.suspended.com",
      tenantId: "tenant-susp",
      target: "cms",
      status: "pending",
      tenant: { id: "tenant-susp", slug: "suspended-ws", status: "suspended" },
    })

    const res = await POST(
      makeReq("http://localhost/api/admin/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: "dom-1", action: "verify" }),
      }),
      CTX
    )
    expect(res.status).toBe(409)
    expect(mockDiagnoseDomainDns).not.toHaveBeenCalled()
    expect(mockRedisSet).not.toHaveBeenCalled()
  })

  it("normalizes domain lowercase and includes tenant id in Redis on successful verify", async () => {
    mockFindUnique.mockResolvedValue({
      id: "dom-2",
      domain: "CMS.Example.COM",
      tenantId: "tenant-2",
      target: "workspace",
      status: "pending",
      tenant: { id: "tenant-2", slug: "example", status: "active" },
    })
    mockDiagnoseDomainDns.mockResolvedValue({
      verified: true,
      status: "verified",
      domainInfo: { domain: "cms.example.com", isApex: false, subdomainPrefix: "cms", rootDomain: "example.com" },
      records: [],
      summaryMessage: "OK",
    })
    mockUpdate.mockResolvedValue({ id: "dom-2", status: "verified" })

    const res = await POST(
      makeReq("http://localhost/api/admin/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: "dom-2", action: "verify" }),
      }),
      CTX
    )
    expect(res.status).toBe(200)
    expect(mockRedisSet).toHaveBeenCalledWith(
      "domain:cms.example.com",
      JSON.stringify({ slug: "example", id: "tenant-2", target: "workspace" })
    )
    expect(mockLogAudit).toHaveBeenCalled()
  })

  it("marks domain failed, clears stale Redis key, and returns diagnostics when DNS check fails", async () => {
    mockFindUnique.mockResolvedValue({
      id: "dom-3",
      domain: "bad.example.com",
      tenantId: "tenant-3",
      target: "cms",
      status: "verified",
      tenant: { id: "tenant-3", slug: "bad", status: "active" },
    })
    mockDiagnoseDomainDns.mockResolvedValue({
      verified: false,
      status: "invalid_configuration",
      domainInfo: { domain: "bad.example.com", isApex: false, subdomainPrefix: "bad", rootDomain: "example.com" },
      records: [{ type: "TXT", name: "_sacms-challenge.bad", value: "sacms-verify=abc", status: "not_found" }],
      summaryMessage: "TXT record belum cocok",
    })
    mockUpdate.mockResolvedValue({ id: "dom-3", status: "failed", verifiedAt: null })

    const res = await POST(
      makeReq("http://localhost/api/admin/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: "dom-3", action: "verify" }),
      }),
      CTX
    )
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.diagnostics.status).toBe("invalid_configuration")
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dom-3" },
        data: { status: "failed", verifiedAt: null },
      })
    )
    expect(mockRedisDel).toHaveBeenCalledWith("domain:bad.example.com")
  })

  it("promotes replacement primary domain and clears Redis keys on DELETE", async () => {
    mockFindUnique.mockResolvedValue({
      id: "dom-primary",
      domain: "Primary.Example.COM",
      tenantId: "tenant-4",
      isPrimary: true,
    })
    mockDelete.mockResolvedValue({ id: "dom-primary" })
    mockFindFirst.mockResolvedValue({ id: "dom-backup" })
    mockUpdate.mockResolvedValue({ id: "dom-backup", isPrimary: true })

    const res = await DELETE(makeReq("http://localhost/api/admin/domains?id=dom-primary", { method: "DELETE" }), CTX)
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: "dom-backup" }, data: { isPrimary: true } })
    expect(mockRedisDel).toHaveBeenCalledWith("domain:primary.example.com")
    expect(mockRedisDel).toHaveBeenCalledWith("domain:Primary.Example.COM")
  })
})
