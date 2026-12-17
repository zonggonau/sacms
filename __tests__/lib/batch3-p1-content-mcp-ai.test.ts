import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("server-only", () => ({}))

const mockDb = vi.hoisted(() => ({
  tenant: { findUnique: vi.fn() },
  apiToken: { findFirst: vi.fn(), updateMany: vi.fn().mockReturnValue({ catch: vi.fn() }) },
  subscription: { findFirst: vi.fn() },
  contentEntry: { findFirst: vi.fn(), count: vi.fn() },
  contentType: { findFirst: vi.fn(), count: vi.fn() },
  singleType: { findFirst: vi.fn(), count: vi.fn() },
  component: { findMany: vi.fn(), count: vi.fn() },
  contentReviewAssignment: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn(),
  },
}))

const mockTenantDb = vi.hoisted(() => ({
  contentType: { findFirst: vi.fn(), count: vi.fn() },
  singleType: { findFirst: vi.fn(), count: vi.fn() },
  component: { findMany: vi.fn(), count: vi.fn() },
  contentEntry: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
  tenant: { findUnique: vi.fn() },
}))

vi.mock("@/lib/database", () => ({
  db: mockDb,
  getTenantDb: vi.fn().mockResolvedValue(mockTenantDb),
}))
vi.mock("@/lib/infrastructure/global-mcp-operations", () => ({ startBackgroundOperation: vi.fn() }))
vi.mock("@/lib/vercel-client", () => ({ getDeploymentStatus: vi.fn(), getLatestDeployment: vi.fn() }))
vi.mock("@/lib/infrastructure/mcp-build-run", () => ({
  findOrClaimByIdempotencyKey: vi.fn(),
  isIdempotencyClaimStillInFlight: vi.fn(),
}))
vi.mock("@/lib/infrastructure/deployment-source-guard", () => ({ matchesSignature: vi.fn() }))
vi.mock("@/lib/safe-url", () => ({ safeFetch: vi.fn() }))
vi.mock("@/lib/infrastructure/hosting-plan", () => ({ isTenantPlanPaid: vi.fn().mockReturnValue(true) }))

import { resolveToken, readResponseBytesBounded } from "@/lib/mcp/workspace/context"
import { queryContentForTenant } from "@/lib/cms-introspection"
import { loadWorkspaceFacts } from "@/lib/workspace-next-step-facts"
import { parseFilters, buildFilterSQL } from "@/lib/filters"
import { validateContentEntry } from "@/lib/content-validations"
import { submitReview } from "@/lib/content-workflow"
import { createContentTypeSchema } from "@/lib/validations/admin"
import { parseMcpResource } from "@/lib/mcp/oauth/protocol"
import { resolveGlobalProfile } from "@/lib/mcp/global/tool-profiles"
import { serializeTenantSchema } from "@/lib/schema-template-sync"
import { resolveContentData } from "@/lib/content-resolver"

describe("Batch 3 P1 Content Engine, Filters, AI/Schema Sync & MCP Reliability", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockDb.apiToken.updateMany.mockReturnValue({ catch: vi.fn() })
  })

  it("blocks suspended workspaces in MCP resolveToken even when hostingStatus is still 'active'", async () => {
    mockDb.apiToken.findFirst.mockResolvedValue({
      id: "tok_1",
      tenantId: "t1",
      permissions: ["read", "write"],
      expiresAt: null,
      tenant: {
        id: "t1",
        slug: "suspended-ws",
        name: "Suspended",
        plan: "pro",
        status: "suspended",
        hostingStatus: "active",
        hostingExpiresAt: null,
      },
    })
    mockDb.subscription.findFirst.mockResolvedValue({ id: "sub_1", status: "active" })

    const auth = await resolveToken("mcp_tok_suspended")
    expect(auth).not.toBeNull()
    expect(auth!.isPaid).toBe(false)
    expect(auth!.isHostingPlanPaid).toBe(false)
    expect(auth!.paymentError).toMatch(/Suspended/i)
  })

  it("fails closed when MCP token permissions is malformed non-array object", async () => {
    mockDb.apiToken.findFirst.mockResolvedValue({
      id: "tok_bad",
      tenantId: "t1",
      permissions: { admin: true },
      expiresAt: null,
      tenant: { id: "t1", slug: "acme", name: "Acme", plan: "pro", status: "active", hostingStatus: null },
    })
    mockDb.subscription.findFirst.mockResolvedValue({ id: "sub_1", status: "active" })

    const auth = await resolveToken("mcp_tok_bad_perms")
    expect(auth!.permissions).toEqual([])
  })

  it("clamps limit <= 0 to 1 and redacts password fields in queryContentForTenant", async () => {
    mockTenantDb.contentType.findFirst.mockResolvedValue({
      id: "ct_1",
      slug: "users",
      schemaFields: [
        { slug: "name", type: "text", options: null },
        { slug: "secret_pin", type: "password", options: null },
      ],
    })
    mockTenantDb.contentEntry.findMany.mockResolvedValue([
      {
        id: "e_1",
        status: "PUBLISHED",
        createdAt: new Date(),
        publishedAt: new Date(),
        data: { name: "Alice", secret_pin: "$2b$12$secret" },
      },
    ])
    mockTenantDb.contentEntry.count.mockResolvedValue(1)

    const res = await queryContentForTenant(mockTenantDb as never, "t1", {
      contentTypeSlug: "users",
      limit: -5,
      page: 1,
    })
    expect(res?.pagination.limit).toBe(1)
    expect(res?.pagination.totalPages).toBe(1)
    expect(res?.data[0]).toMatchObject({ _id: "e_1", name: "Alice" })
    expect(res?.data[0]).not.toHaveProperty("secret_pin")
  })

  it("reads vercelProjectId/vercelDeploymentUrl from master db (not tenantDb) in loadWorkspaceFacts", async () => {
    mockTenantDb.contentType.count.mockResolvedValue(2)
    mockTenantDb.singleType.count.mockResolvedValue(1)
    mockTenantDb.component.count.mockResolvedValue(1)
    mockTenantDb.contentEntry.count.mockResolvedValue(5)
    mockTenantDb.tenant.findUnique.mockResolvedValue(null) // dedicated DB has no hosting metadata
    mockDb.tenant.findUnique.mockResolvedValue({
      vercelProjectId: "prj_dedicated",
      vercelDeploymentUrl: "https://dedicated.sites.sacms.cloud",
    })

    const facts = await loadWorkspaceFacts("t_dedicated", "dedicated")
    expect(facts.hasSite).toBe(true)
    expect(mockDb.tenant.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "t_dedicated" } }),
    )
    expect(mockTenantDb.tenant.findUnique).not.toHaveBeenCalled()
  })

  it("rejects indexed array syntax for non-array filter operators and honors $null=false", () => {
    const allowed = new Set(["title", "category"])
    const parsed = parseFilters(new URLSearchParams("filters[title][$eq][0]=a&filters[title][$eq][1]=b"), allowed)
    expect(parsed.conditions).toHaveLength(0)
    expect(parsed.rejected).toHaveLength(2)

    const nullFalse = buildFilterSQL([{ field: "title", operator: "$null", value: "false" }], [])
    expect(nullFalse.fragments[0]).toBe('"data"->>\'title\' IS NOT NULL')

    const notNullFalse = buildFilterSQL([{ field: "title", operator: "$notNull", value: "false" }], [])
    expect(notNullFalse.fragments[0]).toBe('"data"->>\'title\' IS NULL')
  })

  it("parses boolean 'false' as false, blocks javascript: URLs, and enforces required password/markdown", async () => {
    const fields = [
      { slug: "featured", name: "Featured", type: "boolean", required: true },
      { slug: "website", name: "Website", type: "url", required: false },
      { slug: "secret", name: "Secret", type: "password", required: true },
      { slug: "body_md", name: "Body", type: "markdown", required: true },
    ]

    const badUrl = await validateContentEntry(
      fields,
      { featured: "false", website: "javascript:alert(1)", secret: "abc", body_md: "# hi" },
      { enforceRequired: true },
    )
    expect(badUrl.success).toBe(false)
    expect(badUrl.errors).toHaveProperty("website")

    const missingPassword = await validateContentEntry(
      fields,
      { featured: "false", website: "https://sacms.cloud", secret: "", body_md: "# hi" },
      { enforceRequired: true },
    )
    expect(missingPassword.success).toBe(false)
    expect(missingPassword.errors).toHaveProperty("secret")

    const valid = await validateContentEntry(
      fields,
      { featured: "false", website: "https://sacms.cloud", secret: "pass123", body_md: "# ok" },
      { enforceRequired: true },
    )
    expect(valid.success).toBe(true)
    expect(valid.data?.featured).toBe(false)
  })

  it("prevents an entry with a rejected review assignment from ever returning allApproved: true", async () => {
    mockDb.contentReviewAssignment.findUnique.mockResolvedValueOnce({
      id: "a2",
      contentEntryId: "e1",
      reviewerId: "u2",
      order: 1,
      status: "pending",
    })
    mockDb.contentReviewAssignment.findFirst.mockResolvedValueOnce({
      id: "a2",
      contentEntryId: "e1",
      reviewerId: "u2",
      order: 1,
      status: "pending",
    })
    mockDb.contentReviewAssignment.updateMany.mockResolvedValueOnce({ count: 1 })
    // 1 rejected assignment still exists on entry
    mockDb.contentReviewAssignment.count.mockResolvedValueOnce(1)

    const res = await submitReview("e1", "u2", "approved", "ok", mockDb as never)
    expect(res).toEqual({ allApproved: false, rejected: false })
    expect(mockDb.contentReviewAssignment.count).toHaveBeenCalledWith({
      where: { contentEntryId: "e1", status: { in: ["pending", "rejected"] } },
    })
  })

  it("enforces PUBLISHED-only on relations when includeUnpublished is omitted (fail-closed)", async () => {
    mockTenantDb.component.findMany.mockResolvedValue([])
    mockTenantDb.contentEntry.findFirst.mockResolvedValue(null)

    await resolveContentData(
      "t1",
      { author: "entry-draft-1" },
      [{ slug: "author", type: "relation", relationSlug: "authors", options: { targetModel: "content-type" } }],
      { client: mockTenantDb as never },
    )

    expect(mockTenantDb.contentEntry.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "PUBLISHED" }),
      }),
    )
  })

  it("validates field slug/type & http(s) docxTemplateUrl in admin schema, allows role:* in OAuth, and fails closed on typo global profile", () => {
    const badDocx = createContentTypeSchema.safeParse({
      name: "Surat",
      slug: "surat",
      docxTemplateUrl: "javascript:alert(1)",
    })
    expect(badDocx.success).toBe(false)

    const badFieldType = createContentTypeSchema.safeParse({
      name: "Surat",
      slug: "surat",
      fields: [{ name: "X", slug: "x", type: "not_a_real_type" }],
    })
    expect(badFieldType.success).toBe(false)

    expect(parseMcpResource("https://sacms.cloud", "https://sacms.cloud/api/mcp/w/acme?profile=role:qa")).toEqual({
      workspaceSlug: "acme",
    })
    expect(resolveGlobalProfile("role:typo-profile")).toBe("catalog")
  })

  it("does not infinite-loop in serializeTenantSchema when ContentTypeGroup parentId has a cycle", async () => {
    const fakeTx = {
      contentType: {
        findMany: vi.fn().mockResolvedValue([
          { id: "ct1", name: "Posts", slug: "posts", description: "", groupId: "g1", schemaFields: [] },
        ]),
      },
      singleType: { findMany: vi.fn().mockResolvedValue([]) },
      component: { findMany: vi.fn().mockResolvedValue([]) },
      contentTypeGroup: {
        findMany: vi.fn().mockResolvedValue([
          { id: "g1", name: "A", parentId: "g2", order: 0 },
          { id: "g2", name: "B", parentId: "g1", order: 1 },
        ]),
      },
    }

    const out = await serializeTenantSchema(fakeTx as never, { tenantId: "t1" })
    expect(out.groups).toHaveLength(2)
  })

  it("caps response bytes cleanly in readResponseBytesBounded", async () => {
    const bigBody = "x".repeat(500)
    const res = new Response(bigBody)
    const { bytes, truncated } = await readResponseBytesBounded(res, 100)
    expect(truncated).toBe(true)
    expect(bytes.length).toBe(100)
  })
})
