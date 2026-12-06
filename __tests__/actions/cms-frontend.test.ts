import { beforeEach, describe, expect, it, vi } from "vitest"
import { getServerSession } from "next-auth"

const {
  mockSingleTypeFindFirst,
  mockAssignmentFindFirst,
  mockAssignmentUpdate,
  mockContentTypeFindFirst,
  mockContentEntryFindFirst,
  mockContentEntryCreate,
  mockContentEntryUpdate,
  mockRevalidatePath,
  mockLogAudit,
} = vi.hoisted(() => ({
  mockSingleTypeFindFirst: vi.fn(),
  mockAssignmentFindFirst: vi.fn(),
  mockAssignmentUpdate: vi.fn(),
  mockContentTypeFindFirst: vi.fn(),
  mockContentEntryFindFirst: vi.fn(),
  mockContentEntryCreate: vi.fn(),
  mockContentEntryUpdate: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockLogAudit: vi.fn(),
}))

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }))
vi.mock("@/lib/audit-log", () => ({
  logAudit: mockLogAudit,
  AuditAction: {
    CONTENT_CREATED: "content.created",
    CONTENT_UPDATED: "content.updated",
    CONTENT_DELETED: "content.deleted",
  },
}))
vi.mock("@/lib/database", () => ({
  db: {
    singleType: { findFirst: mockSingleTypeFindFirst },
    tenantSingleTypeAssignment: {
      findFirst: mockAssignmentFindFirst,
      update: mockAssignmentUpdate,
    },
    contentType: { findFirst: mockContentTypeFindFirst },
    contentEntry: {
      findFirst: mockContentEntryFindFirst,
      create: mockContentEntryCreate,
      update: mockContentEntryUpdate,
    },
  },
}))

import {
  updateCmsLandingSectionAction,
  updateAllCmsLandingSectionsAction,
  createCmsBlogPostAction,
} from "@/actions/cms-frontend"

describe("CMS Frontend & Blog Server Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "super-1", role: "super_admin", email: "root@sacms.cloud" },
    } as never)
  })

  it("rejects non-array data for array sections and javascript: URLs in updateCmsLandingSectionAction", async () => {
    const badShape = await updateCmsLandingSectionAction("features", { not: "an-array" })
    expect(badShape.error).toBeTruthy()
    expect(mockAssignmentUpdate).not.toHaveBeenCalled()

    const badUrl = await updateCmsLandingSectionAction("owners", [
      { name: "Alice", linkedin: "javascript:alert(1)" },
    ])
    expect(badUrl.error).toContain("protokol")
    expect(mockAssignmentUpdate).not.toHaveBeenCalled()
  })

  it("batch-saves all landing page sections in a single DB update via updateAllCmsLandingSectionsAction", async () => {
    mockSingleTypeFindFirst.mockResolvedValue({ id: "st-1" })
    mockAssignmentFindFirst.mockResolvedValue({ id: "asg-1", data: {} })
    mockAssignmentUpdate.mockResolvedValue({ id: "asg-1" })

    const res = await updateAllCmsLandingSectionsAction({
      features: [{ title: "Multi-tenant", description: "Isolated" }],
      faqs: [{ question: "Apa itu SaCMS?", answer: "CMS modern." }],
      footer: { brand_name: "SaCMS", copyright: "2026" },
    })

    expect(res).toEqual({ success: true, count: 3 })
    expect(mockAssignmentUpdate).toHaveBeenCalledTimes(1)
    expect(mockRevalidatePath).toHaveBeenCalledWith("/")
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({ entity: "landing_page_batch" })
    )
  })

  it("validates blog slug format and cover_image URL protocol on the server", async () => {
    const badSlug = await createCmsBlogPostAction(
      {
        title: "Hello World",
        slug: "../bad slug!",
        content: "<p>Hi</p>",
        category: "Artikel",
        cover_image: "https://cdn.sacms.cloud/cover.png",
      },
      "PUBLISHED"
    )
    expect(badSlug.error).toContain("Slug")
    expect(mockContentEntryCreate).not.toHaveBeenCalled()

    const badCover = await createCmsBlogPostAction(
      {
        title: "Hello World",
        slug: "hello-world",
        content: "<p>Hi</p>",
        category: "Artikel",
        cover_image: "javascript:alert(1)",
      },
      "PUBLISHED"
    )
    expect(badCover.error).toContain("protokol")
    expect(mockContentEntryCreate).not.toHaveBeenCalled()
  })
})
