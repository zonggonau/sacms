import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockIsVercelConfigured,
  mockListVercelProjectsDetailed,
  mockDeleteVercelProject,
  mockGetProjectPrimaryDomain,
  mockTenantFindMany,
  mockTenantFindFirst,
  mockTenantUpdate,
  mockSettingDeleteMany,
  mockTemplateFindMany,
  mockTemplateFindFirst,
  mockTemplateUpdate,
  mockRedisDel,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockIsVercelConfigured: vi.fn(),
  mockListVercelProjectsDetailed: vi.fn(),
  mockDeleteVercelProject: vi.fn(),
  mockGetProjectPrimaryDomain: vi.fn(),
  mockTenantFindMany: vi.fn(),
  mockTenantFindFirst: vi.fn(),
  mockTenantUpdate: vi.fn(),
  mockSettingDeleteMany: vi.fn(),
  mockTemplateFindMany: vi.fn(),
  mockTemplateFindFirst: vi.fn(),
  mockTemplateUpdate: vi.fn(),
  mockRedisDel: vi.fn().mockResolvedValue(1),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: { VERCEL_PROJECT_DELETED: "vercel_project.deleted" },
}))
vi.mock("@/lib/redis", () => ({
  getRedis: () => ({ del: mockRedisDel }),
}))
vi.mock("@/lib/vercel-client", () => ({
  isVercelConfigured: mockIsVercelConfigured,
  listVercelProjectsDetailed: mockListVercelProjectsDetailed,
  deleteVercelProject: mockDeleteVercelProject,
  getProjectPrimaryDomain: mockGetProjectPrimaryDomain,
}))
vi.mock("@/lib/database", () => ({
  db: {
    tenant: {
      findMany: mockTenantFindMany,
      findFirst: mockTenantFindFirst,
      update: mockTenantUpdate,
    },
    setting: {
      deleteMany: mockSettingDeleteMany,
    },
    websiteTemplate: {
      findMany: mockTemplateFindMany,
      findFirst: mockTemplateFindFirst,
      update: mockTemplateUpdate,
    },
  },
}))

import { GET, DELETE } from "@/app/api/admin/vercel-projects/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never)
}

describe("Admin Vercel Projects API (/api/admin/vercel-projects)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "super-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
  })

  it("classifies tenant projects, WebsiteTemplate demos, and true orphans separately", async () => {
    mockIsVercelConfigured.mockResolvedValue(true)
    mockListVercelProjectsDetailed.mockResolvedValue([
      { id: "prj_tenant", name: "acme-site", url: "https://acme.vercel.app" },
      { id: "prj_demo", name: "demo-blog", url: "https://demo-blog.vercel.app" },
      { id: "prj_orphan", name: "old-test", url: "https://old-test.vercel.app" },
    ])
    mockTenantFindMany.mockResolvedValue([
      {
        id: "t-1",
        name: "Acme",
        slug: "acme",
        vercelProjectId: "prj_tenant",
        vercelDeploymentUrl: "https://acme.sites.sacms.cloud",
      },
    ])
    mockTemplateFindMany.mockResolvedValue([
      {
        id: "tpl-1",
        name: "Modern Blog",
        slug: "modern-blog",
        demoVercelProjectId: "prj_demo",
        demoUrl: "https://modern-blog.demo.sacms.cloud",
      },
    ])
    mockGetProjectPrimaryDomain.mockResolvedValue("https://old-test.vercel.app")

    const res = await GET(makeReq("http://localhost/api/admin/vercel-projects"), CTX)
    expect(res.status).toBe(200)
    const body = await res.json()

    expect(body.linkedTenantCount).toBe(1)
    expect(body.templateDemoCount).toBe(1)
    expect(body.orphanedCount).toBe(1)
    expect(body.projects.map((p: { ownership: string }) => p.ownership)).toEqual([
      "tenant",
      "template_demo",
      "orphan",
    ])
    // Only the true orphan triggers getProjectPrimaryDomain
    expect(mockGetProjectPrimaryDomain).toHaveBeenCalledTimes(1)
    expect(mockGetProjectPrimaryDomain).toHaveBeenCalledWith("prj_orphan")
  })

  it("validates project id, restricts DELETE to super_admin, and clears Redis domain cache + template link", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: { id: "adm-1", role: "admin", email: "admin@sacms.cloud" },
    } as never)
    const forbidden = await DELETE(
      makeReq("http://localhost/api/admin/vercel-projects?id=prj_123", { method: "DELETE" }),
      CTX
    )
    expect(forbidden.status).toBe(403)

    const badId = await DELETE(
      makeReq("http://localhost/api/admin/vercel-projects?id=../../evil", { method: "DELETE" }),
      CTX
    )
    expect(badId.status).toBe(400)

    mockDeleteVercelProject.mockResolvedValueOnce({ ok: true })
    mockTenantFindFirst.mockResolvedValueOnce({
      id: "t-1",
      slug: "acme",
      customDomain: "Acme.COM",
    })
    mockTemplateFindFirst.mockResolvedValueOnce(null)
    mockTenantUpdate.mockResolvedValueOnce({})
    mockSettingDeleteMany.mockResolvedValueOnce({})

    const okRes = await DELETE(
      makeReq("http://localhost/api/admin/vercel-projects?id=prj_tenant&name=acme-site", { method: "DELETE" }),
      CTX
    )
    expect(okRes.status).toBe(200)
    expect(mockRedisDel).toHaveBeenCalledWith("domain:acme.com")
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "vercel_project.deleted", entityId: "prj_tenant" })
    )
  })
})
