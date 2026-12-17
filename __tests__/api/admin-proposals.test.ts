import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"

const {
  mockProposalFindMany,
  mockProposalFindUnique,
  mockProposalCreate,
  mockProposalUpdate,
  mockProposalDelete,
  mockActivityCreate,
  mockUserFindMany,
  mockUserFindUnique,
  mockRateLimit,
  mockSafeGenerateContent,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockProposalFindMany: vi.fn(),
  mockProposalFindUnique: vi.fn(),
  mockProposalCreate: vi.fn(),
  mockProposalUpdate: vi.fn(),
  mockProposalDelete: vi.fn(),
  mockActivityCreate: vi.fn(),
  mockUserFindMany: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockRateLimit: vi.fn(),
  mockSafeGenerateContent: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/client-ip", () => ({ getClientIp: () => "127.0.0.1" }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    PROPOSAL_CREATED: "proposal.created",
    PROPOSAL_UPDATED: "proposal.updated",
    PROPOSAL_DELETED: "proposal.deleted",
  },
}))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: mockRateLimit,
}))
vi.mock("@/lib/ai", () => ({
  safeGenerateContent: mockSafeGenerateContent,
}))
vi.mock("@/lib/database", () => ({
  db: {
    proposal: {
      findMany: mockProposalFindMany,
      findUnique: mockProposalFindUnique,
      create: mockProposalCreate,
      update: mockProposalUpdate,
      delete: mockProposalDelete,
    },
    proposalActivity: {
      create: mockActivityCreate,
    },
    user: {
      findMany: mockUserFindMany,
      findUnique: mockUserFindUnique,
    },
  },
}))

import { POST as createProposal } from "@/app/api/admin/proposals/route"
import { DELETE as deleteProposal } from "@/app/api/admin/proposals/[id]/route"
import { POST as suggestFeatures } from "@/app/api/admin/proposals/suggest-features/route"

const CTX = { params: Promise.resolve({}) }

function makeReq(url: string, init?: RequestInit) {
  return new NextRequest(url, init as never)
}

describe("Admin Proposals API (/api/admin/proposals)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "emp-1", role: "employee", email: "sales@sacms.cloud" },
    } as never)
    mockRateLimit.mockResolvedValue({ success: true, remaining: 19, limit: 20, resetAt: Date.now() + 60000 })
  })

  it("rejects non-staff or missing assignedToId when creating a proposal", async () => {
    mockUserFindUnique.mockResolvedValueOnce({ id: "user-99", role: "user" })

    const res = await createProposal(
      makeReq("http://localhost/api/admin/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institutionName: "SMA Negeri 1",
          assignedToId: "user-99",
        }),
      }),
      CTX
    )
    expect(res.status).toBe(400)
    expect(mockProposalCreate).not.toHaveBeenCalled()
  })

  it("forbids an employee from deleting another staff's or won proposal, but allows deleting own draft", async () => {
    mockProposalFindUnique.mockResolvedValueOnce({
      id: "prop-won",
      institutionName: "Dinas Kominfo",
      stage: "won",
      createdById: "emp-1",
    })

    const forbidden = await deleteProposal(
      makeReq("http://localhost/api/admin/proposals/prop-won", { method: "DELETE" }),
      { params: Promise.resolve({ id: "prop-won" }) }
    )
    expect(forbidden.status).toBe(403)
    expect(mockProposalDelete).not.toHaveBeenCalled()

    mockProposalFindUnique.mockResolvedValueOnce({
      id: "prop-draft",
      institutionName: "Klinik Sehat",
      stage: "draft",
      createdById: "emp-1",
    })
    mockProposalDelete.mockResolvedValueOnce({ id: "prop-draft" })

    const ok = await deleteProposal(
      makeReq("http://localhost/api/admin/proposals/prop-draft", { method: "DELETE" }),
      { params: Promise.resolve({ id: "prop-draft" }) }
    )
    expect(ok.status).toBe(200)
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "proposal.deleted", entityId: "prop-draft" })
    )
  })

  it("strips markdown fences in suggest-features and enforces AI rate limits", async () => {
    mockSafeGenerateContent.mockResolvedValueOnce({
      text: '```json\n{"features": ["Home", "Layanan", "Jadwal Dokter", "Kontak", "Profil"]}\n```',
    })

    const res = await suggestFeatures(
      makeReq("http://localhost/api/admin/proposals/suggest-features", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ institutionName: "Klinik Gigi" }),
      }),
      CTX
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.features).toEqual(["Home", "Layanan", "Jadwal Dokter", "Kontak", "Profil"])

    mockRateLimit.mockResolvedValueOnce({ success: false, remaining: 0, limit: 20, resetAt: Date.now() + 60000 })
    const rateLimited = await suggestFeatures(
      makeReq("http://localhost/api/admin/proposals/suggest-features", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ institutionName: "Klinik Gigi" }),
      }),
      CTX
    )
    expect(rateLimited.status).toBe(429)
  })
})
