import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getServerSession } from "next-auth"
import {
  supportAttachmentsSchema,
  isAllowedSupportAttachmentUrl,
} from "@/lib/support-attachments"
import {
  isSupportImageAttachment,
  extractSupportAttachmentLabel,
} from "@/lib/support-attachments-client"

const {
  mockGetTenantAccess,
  mockSupportMessageCount,
  mockSupportTicketFindUnique,
  mockSupportTicketUpdate,
  mockSupportMessageCreate,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockGetTenantAccess: vi.fn(),
  mockSupportMessageCount: vi.fn(),
  mockSupportTicketFindUnique: vi.fn(),
  mockSupportTicketUpdate: vi.fn(),
  mockSupportMessageCreate: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/tenant-access", () => ({
  getTenantAccess: mockGetTenantAccess,
  roleMeets: (actual: string, min: string) => {
    const order = ["viewer", "subscriber", "contributor", "author", "editor", "admin", "owner"]
    return order.indexOf(actual) >= order.indexOf(min)
  },
}))
vi.mock("@/lib/audit-log", () => ({ logAudit: mockLogAudit }))
vi.mock("@/lib/mail", () => ({ sendSupportNotificationEmail: vi.fn().mockResolvedValue(undefined) }))

vi.mock("@/lib/database", () => ({
  db: {
    supportMessage: {
      count: mockSupportMessageCount,
      create: mockSupportMessageCreate,
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    supportTicket: {
      findUnique: mockSupportTicketFindUnique,
      findFirst: mockSupportTicketFindUnique,
      update: mockSupportTicketUpdate,
    },
    user: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}))

import { GET as getUnreadCount } from "@/app/api/support/unread-count/route"
import { POST as postAdminReply } from "@/app/api/admin/support/[ticketId]/route"
import { PATCH as patchTenantTicket } from "@/app/api/tenant/[tenant]/support/[ticketId]/route"

describe("Support attachments validation & helpers", () => {
  it("blocks javascript:, data:, traversal, and arbitrary external URLs", () => {
    expect(isAllowedSupportAttachmentUrl("javascript:alert(1)")).toBe(false)
    expect(isAllowedSupportAttachmentUrl("data:text/html,<script>alert(1)</script>")).toBe(false)
    expect(isAllowedSupportAttachmentUrl("https://evil.example.com/upload/global/a.png")).toBe(false)
    expect(isAllowedSupportAttachmentUrl("/api/support/attachments?key=upload/global/../secret.env")).toBe(false)
    expect(isAllowedSupportAttachmentUrl("/upload/global/../../etc/passwd")).toBe(false)
  })

  it("allows internal support attachment proxy URLs and rejects more than 5 attachments", () => {
    const valid = "/api/support/attachments?key=upload%2Fglobal%2Fu1234567890-1700000-shot.png"
    expect(isAllowedSupportAttachmentUrl(valid)).toBe(true)
    expect(supportAttachmentsSchema.safeParse([valid]).success).toBe(true)
    expect(supportAttachmentsSchema.safeParse([valid, valid, valid, valid, valid, valid]).success).toBe(false)
  })

  it("detects .avif and proxy-querystring image attachments and extracts clean filenames", () => {
    expect(isSupportImageAttachment("/api/support/attachments?key=upload%2Fglobal%2Fshot.png")).toBe(true)
    expect(isSupportImageAttachment("/upload/global/hero.avif")).toBe(true)
    expect(isSupportImageAttachment("/api/support/attachments?key=upload%2Fglobal%2Ferror.log")).toBe(false)
    expect(extractSupportAttachmentLabel("/api/support/attachments?key=upload%2Fglobal%2Ferror.log")).toBe("error.log")
  })
})

describe("GET /api/support/unread-count", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null)
    const res = await getUnreadCount(new NextRequest("http://localhost/api/support/unread-count"))
    expect(res.status).toBe(401)
  })

  it("returns 403 for cross-tenant unread-count IDOR", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "user-1", role: "user" } })
    mockGetTenantAccess.mockResolvedValueOnce(null)

    const res = await getUnreadCount(new NextRequest("http://localhost/api/support/unread-count?tenant=victim-tenant"))
    expect(res.status).toBe(403)
    expect(mockSupportMessageCount).not.toHaveBeenCalled()
  })

  it("returns global unread count for employee role as well as super_admin", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "emp-1", role: "employee" } })
    mockSupportMessageCount.mockResolvedValueOnce(7)

    const res = await getUnreadCount(new NextRequest("http://localhost/api/support/unread-count"))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ unreadCount: 7 })
  })
})

describe("POST /api/admin/support/[ticketId]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "staff-1", name: "Rani CS", email: "rani@sacms.cloud", role: "employee" },
    })
  })

  it("blocks replies on closed tickets with 400", async () => {
    mockSupportTicketFindUnique.mockResolvedValueOnce({
      id: "t-1",
      tenantId: "ten-1",
      status: "closed",
      subject: "Closed ticket",
      user: { id: "u-1", name: "Owner", email: "owner@test.com" },
      tenant: { slug: "acme", name: "Acme" },
    })

    const req = new NextRequest("http://localhost/api/admin/support/t-1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Halo" }),
    })
    const res = await postAdminReply(req, { params: Promise.resolve({ ticketId: "t-1" }) })
    expect(res.status).toBe(400)
    expect(mockSupportMessageCreate).not.toHaveBeenCalled()
  })

  it("auto-transitions open ticket to in_progress and audits staff reply", async () => {
    mockSupportTicketFindUnique.mockResolvedValueOnce({
      id: "t-2",
      tenantId: "ten-1",
      status: "open",
      subject: "DNS Issue",
      user: { id: "u-1", name: "Owner", email: "owner@test.com" },
      tenant: { slug: "acme", name: "Acme" },
    })
    mockSupportMessageCreate.mockResolvedValueOnce({
      id: "msg-1",
      ticketId: "t-2",
      senderId: "staff-1",
      senderRole: "admin",
      message: "Sedang kami cek ya.",
    })
    mockSupportTicketUpdate.mockResolvedValueOnce({ id: "t-2", status: "in_progress" })

    const req = new NextRequest("http://localhost/api/admin/support/t-2", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Sedang kami cek ya." }),
    })
    const res = await postAdminReply(req, { params: Promise.resolve({ ticketId: "t-2" }) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ticketStatus).toBe("in_progress")
    expect(mockSupportTicketUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "t-2" },
        data: expect.objectContaining({ status: "in_progress" }),
      }),
    )
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "support.reply_sent", entityId: "t-2" }),
    )
  })
})

describe("PATCH /api/tenant/[tenant]/support/[ticketId]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "owner-1", role: "user" } })
    mockGetTenantAccess.mockResolvedValue({
      userId: "owner-1",
      tenantId: "ten-1",
      role: "owner",
      tenant: { id: "ten-1", slug: "acme", status: "active" },
    })
  })

  it("rejects non-allowed status values via Zod validation", async () => {
    mockSupportTicketFindUnique.mockResolvedValueOnce({ id: "t-3", tenantId: "ten-1", status: "open" })
    const req = new NextRequest("http://localhost/api/tenant/acme/support/t-3", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "in_progress" }),
    })
    const res = await patchTenantTicket(req, { params: Promise.resolve({ tenant: "acme", ticketId: "t-3" }) })
    expect(res.status).toBe(400)
    expect(mockSupportTicketUpdate).not.toHaveBeenCalled()
  })
})
