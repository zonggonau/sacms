import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { buildSchema } from "graphql"

const mocks = vi.hoisted(() => ({
  getTransactionStatus: vi.fn(),
  applyPaymentOutcome: vi.fn(),
  isPaymentAwaitingFulfillment: vi.fn().mockReturnValue(false),
  getDynamicWorkspacePrices: vi.fn().mockResolvedValue({
    free: { monthly: 0, yearly: 0 },
    pro: { monthly: 249000, yearly: 1490000 },
  }),
  getDynamicAccountPrices: vi.fn().mockResolvedValue({
    free: { monthly: 0, yearly: 0 },
  }),
  getPlatformSettings: vi.fn().mockResolvedValue({ vercelAccessToken: "vtok_test", vercelTeamId: "" }),
  checkVercelProjectExists: vi.fn(),
  ensureBrandedSubdomain: vi.fn(),
  getProjectPrimaryDomain: vi.fn(),
}))

vi.mock("@/lib/payment", () => ({
  getPaymentProvider: () => ({
    getTransactionStatus: mocks.getTransactionStatus,
  }),
}))

vi.mock("@/lib/billing/payment-success", () => ({
  applyPaymentOutcome: mocks.applyPaymentOutcome,
  isPaymentAwaitingFulfillment: mocks.isPaymentAwaitingFulfillment,
}))

vi.mock("@/lib/settings", () => ({
  getPlatformSettings: mocks.getPlatformSettings,
}))

vi.mock("@/lib/redis", () => ({
  getRedis: vi.fn().mockReturnValue(null),
  isRedisAvailable: vi.fn().mockReturnValue(false),
  redis: null,
}))

import { db } from "@/lib/database"
import { resolvePurchaseLabel } from "@/lib/billing/purchase-label"
import { syncPaymentStatus } from "@/lib/billing/sync-payment"
import { isPricingRecordUsed } from "@/lib/billing/pricing-audit"
import { generateUniqueContentSlug } from "@/lib/slug"
import { buildOpenApiSpec } from "@/lib/openapi-generator"
import { STARTER_KITS } from "@/lib/starter-kits"
import { buildSamplePlan } from "@/lib/sample-content/plan"
import { runSamplePlan, type SeedLedger, type SeedRecord } from "@/lib/sample-content/run"
import { serializeSchemaFieldOptions } from "@/lib/schema-field-serializer"
import { buildTenantGraphQL } from "@/lib/graphql-schema"
import { reparentContentTypeGroup } from "@/lib/content-type-group-service"
import { isGlobalToolInProfile, type GlobalMcpProfile } from "@/lib/mcp/global/tool-profiles"
import {
  clearInMemoryAgentTeamStore,
  startAgentTeamSession,
  claimAgentTask,
  submitAgentHandoff,
  getReadyRoles,
} from "@/lib/mcp/agent-team/orchestrator"
import { loadGlobalProjectFacts } from "@/lib/project-status-facts"
import { getDeploymentFiles } from "@/lib/vercel-client"
import { calculateLiveFinancialReports } from "@/lib/billing/financial-engine"

const mockDb = db as unknown as Record<string, unknown>

describe("Batch 6 — P2/P3 Hygiene, Performance & Reliability", () => {
  const originalFetch = global.fetch

  beforeEach(() => {
    vi.clearAllMocks()
    clearInMemoryAgentTeamStore()
    mocks.isPaymentAwaitingFulfillment.mockReturnValue(false)
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("1. purchase-label labels DOM- / DOMAIN_REGISTRATION orders accurately instead of as workspace plans", async () => {
    const withDomain = await resolvePurchaseLabel({
      orderId: "DOM-20261215-abcd",
      rawResponse: { type: "DOMAIN_REGISTRATION", domain: "papuakopi.id" },
      fallbackPlanSlug: "free",
    })
    expect(withDomain).toEqual({
      purchasedId: "papuakopi.id",
      purchasedLabel: "Registrasi Domain: papuakopi.id",
    })

    const prefixOnly = await resolvePurchaseLabel({
      orderId: "DOM-20261215-efgh",
      rawResponse: {},
      fallbackPlanSlug: "free",
    })
    expect(prefixOnly.purchasedLabel).toBe("Registrasi Domain")
  })

  it("2. syncPaymentStatus reconciles expired rows if provider settled, without turning expired rows into failed invoices", async () => {
    mocks.getTransactionStatus.mockResolvedValueOnce({
      orderId: "SUB-late",
      status: "success",
      grossAmount: 249000,
      currency: "IDR",
      raw: { transaction_status: "settlement", gross_amount: "249000", currency: "IDR" },
    })

    await syncPaymentStatus({ orderId: "SUB-late", status: "expired", fulfillmentStatus: null })
    expect(mocks.applyPaymentOutcome).toHaveBeenCalledWith(
      "SUB-late",
      "success",
      expect.objectContaining({ grossAmount: 249000, currency: "IDR" }),
    )

    mocks.applyPaymentOutcome.mockClear()
    mocks.getTransactionStatus.mockResolvedValueOnce({
      orderId: "SUB-still-expired",
      status: "expired",
      raw: { transaction_status: "expire" },
    })

    await syncPaymentStatus({ orderId: "SUB-still-expired", status: "expired", fulfillmentStatus: null })
    expect(mocks.applyPaymentOutcome).not.toHaveBeenCalled()
  })

  it("3. financial-engine excludes expired paid subscriptions from live MRR and uses UTC month boundaries", async () => {
    const invoiceAgg = vi.fn().mockResolvedValue({ _sum: { amount: 0 } })
    const invoiceFindMany = vi.fn().mockResolvedValue([])
    const subFindMany = vi.fn().mockResolvedValue([])

    mockDb.invoice = { aggregate: invoiceAgg, findMany: invoiceFindMany }
    mockDb.subscription = { findMany: subFindMany }
    mockDb.accountPlan = { findMany: vi.fn().mockResolvedValue([]) }
    mockDb.workspacePlan = { findMany: vi.fn().mockResolvedValue([]) }
    mockDb.paymentTransaction = { findMany: vi.fn().mockResolvedValue([]) }

    await calculateLiveFinancialReports()

    const subWhere = subFindMany.mock.calls[0][0].where
    expect(subWhere.AND).toContainEqual({
      OR: [{ currentPeriodEnd: { gt: expect.any(Date) } }, { plan: "free" }],
    })
    const monthStart: Date = invoiceAgg.mock.calls[1][0].where.paidAt.gte
    expect(monthStart.getUTCHours()).toBe(0)
    expect(monthStart.getUTCDate()).toBe(1)
  })

  it("4. pricing-audit short-circuits before scanning paymentTransaction JSONB when a plan is already assigned", async () => {
    const paymentFindFirst = vi.fn()
    const tx = {
      user: { findFirst: vi.fn().mockResolvedValue({ id: "u1" }) },
      tenant: { findFirst: vi.fn() },
      subscription: { findFirst: vi.fn().mockResolvedValue(null) },
      paymentTransaction: { findFirst: paymentFindFirst },
    }

    const used = await isPricingRecordUsed(tx as never, "accountPlan", {
      id: "plan-1",
      slug: "pro",
      price: 129000,
      isActive: true,
    })

    expect(used).toBe(true)
    expect(paymentFindFirst).not.toHaveBeenCalled()
  })

  it("5. generateUniqueContentSlug ignores soft-deleted entries and scopes by locale when given", async () => {
    const findFirst = vi.fn().mockResolvedValue(null)
    const prisma = { contentEntry: { findFirst } }

    const slug = await generateUniqueContentSlug("t1", "ct1", "slug", "Kopi Nabire", undefined, prisma as never, "en")
    expect(slug).toBe("kopi-nabire")
    expect(findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        tenantId: "t1",
        contentTypeId: "ct1",
        deletedAt: null,
        locale: "en",
      }),
    })
  })

  it("6. OpenAPI generator omits password fields from response schemas while keeping writeOnly in input schemas", () => {
    const spec = buildOpenApiSpec({
      tenantName: "Acme",
      tenantSlug: "acme",
      apiOrigin: "https://sacms.cloud",
      contentTypes: [
        {
          slug: "members",
          name: "Members",
          fields: [
            { slug: "name", name: "Name", type: "text", required: true },
            { slug: "secret_pass", name: "Secret Password", type: "password", required: true },
          ],
        },
      ],
      singleTypes: [
        {
          slug: "portal-config",
          name: "Portal Config",
          fields: [
            { slug: "title", name: "Title", type: "text" },
            { slug: "api_pass", name: "API Pass", type: "password" },
          ],
        },
      ],
    }) as { components: { schemas: Record<string, { properties?: Record<string, unknown> }> } }

    const schemas = spec.components.schemas
    expect(schemas.MembersInput.properties).toHaveProperty("secret_pass")
    expect(schemas.MembersInput.properties?.secret_pass).toMatchObject({
      type: "string",
      format: "password",
      writeOnly: true,
    })
    expect(schemas.MembersEntry.properties).not.toHaveProperty("secret_pass")
    expect(schemas.MembersEntry.properties).toHaveProperty("name")
    expect(schemas.PortalConfigSingle.properties).not.toHaveProperty("api_pass")
    expect(schemas.PortalConfigSingle.properties).toHaveProperty("title")
  })

  it("7. starter-kits uses canonical slug & number field types instead of obsolete uid & integer", () => {
    const allFields = Object.values(STARTER_KITS).flatMap((kit) => [
      ...kit.contentTypes.flatMap((c) => c.fields),
      ...kit.singleTypes.flatMap((s) => s.fields),
      ...kit.components.flatMap((c) => c.fields),
    ])
    const types = allFields.map((f) => f.type)
    expect(types).not.toContain("uid")
    expect(types).not.toContain("integer")
    expect(types).toContain("slug")
    expect(types).toContain("number")
  })

  it("8. runSamplePlan allows re-seeding a cleared batch with fresh ids and resets cleared=false", async () => {
    const schema = {
      contentTypes: [{ name: "Authors", slug: "authors", fields: [{ name: "Name", slug: "name", type: "text", required: true }] }],
      singleTypes: [],
      components: [],
    }
    const plan = buildSamplePlan(schema, { perType: 2 })
    const store = new Map<string, SeedRecord>()
    store.set("batch-1", {
      batchKey: plan.batchKey,
      createdAt: "2026-01-01T00:00:00.000Z",
      complete: true,
      cleared: true,
      ids: { authors: ["old-1", "old-2"] },
    })
    const ledger: SeedLedger = {
      load: async (k) => store.get(k) ?? null,
      save: async (k, r) => {
        store.set(k, JSON.parse(JSON.stringify(r)))
      },
    }
    let seq = 0
    const create = vi.fn(async () => ({ ok: true as const, id: `fresh-${++seq}` }))
    const res = await runSamplePlan({
      schema,
      plan,
      writer: { create, upsertSingle: async () => ({ ok: true, id: "s1" }), existingIds: async () => [] },
      ledger,
      ledgerKey: "batch-1",
    })

    expect(res.ok).toBe(true)
    expect(res.alreadySeeded).toBe(false)
    expect(res.created).toBe(2)
    expect(res.ids.authors).toEqual(["fresh-1", "fresh-2"])
    expect(store.get("batch-1")?.cleared).toBe(false)
  })

  it("9. serializeSchemaFieldOptions preserves slug autoGenerate/sourceField from options", () => {
    const preserved = serializeSchemaFieldOptions({
      type: "slug",
      options: { autoGenerate: true, sourceField: "headline" },
    })
    expect(preserved.autoGenerate).toBe(true)
    expect(preserved.sourceField).toBe("headline")

    const disabled = serializeSchemaFieldOptions({
      type: "slug",
      autoGenerate: false,
      options: { autoGenerate: true, sourceField: "headline" },
    })
    expect(disabled.autoGenerate).toBe(false)
    expect(disabled.sourceField).toBe("")
  })

  it("10. GraphQL SDL generator handles digit-leading slugs and colliding - vs _ field names without crashing", async () => {
    const fakeClient = {
      tenantContentTypeAssignment: {
        findMany: vi.fn().mockResolvedValue([
          {
            contentType: {
              id: "ct-1",
              slug: "3d-models",
              schemaFields: [
                { slug: "2fa-code", type: "text", required: false },
                { slug: "first-name", type: "text", required: true },
                { slug: "first_name", type: "text", required: false },
                { slug: "secret", type: "password", required: false },
              ],
            },
          },
        ]),
      },
      tenantSingleTypeAssignment: {
        findMany: vi.fn().mockResolvedValue([
          {
            singleType: {
              id: "st-1",
              slug: "404-page",
              schemaFields: [
                { slug: "1st-heading", type: "text", required: false },
                { slug: "hero-title", type: "text", required: false },
                { slug: "hero_title", type: "text", required: false },
              ],
            },
          },
        ]),
      },
    }

    const { typeDefs } = await buildTenantGraphQL("t1", { includeMutations: false }, fakeClient as never)
    expect(() => buildSchema(typeDefs)).not.toThrow()
    expect(typeDefs).toContain("type T_3dModels")
    expect(typeDefs).toContain("_2fa_code: String")
    expect(typeDefs).toContain("type T_404PageSingle")
    expect(typeDefs).toContain("_1st_heading: String")
  })

  it("11. loadGlobalProjectFacts omits the files JSONB blob and computes file stats via $queryRaw", async () => {
    const findFirst = vi.fn().mockResolvedValue({
      id: "tpl-1",
      slug: "coffee-shop",
      published: false,
      description: "Coffee site",
      sourceVersion: new Date("2026-12-01T00:00:00.000Z"),
      demoUrl: null,
      demoSourceVersion: null,
      schemaTemplate: { schema: { contentTypes: [{ slug: "menu" }], singleTypes: [], components: [] } },
    })
    const queryRaw = vi.fn().mockResolvedValue([{ fileCount: 14, hasPackageJson: true }])
    mockDb.websiteTemplate = { findFirst }
    mockDb.$queryRaw = queryRaw
    mockDb.mcpPreviewSession = { findUnique: vi.fn().mockResolvedValue(null) }
    mockDb.mcpApprovalRequest = { findFirst: vi.fn().mockResolvedValue(null) }
    mockDb.setting = { findUnique: vi.fn().mockResolvedValue(null) }

    const facts = await loadGlobalProjectFacts("tpl-1")

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.not.objectContaining({ files: true }),
      }),
    )
    expect(queryRaw).toHaveBeenCalledTimes(1)
    expect(facts.fileCount).toBe(14)
    expect(facts.hasPackageJson).toBe(true)
  })

  it("12. reparentContentTypeGroup executes inside $transaction and breaks on cyclic ancestor chains", async () => {
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce({ id: "g1", tenantId: "t1", parentId: null })
      .mockResolvedValueOnce({ id: "g2", tenantId: "t1", parentId: "g1" })
    // Simulate a pre-existing corrupted cycle g2 -> g3 -> g2 -> ...
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce({ parentId: "g3" })
      .mockResolvedValueOnce({ parentId: "g2" })
    const findMany = vi.fn().mockResolvedValue([
      { id: "g1", name: "G1", parentId: null, order: 0 },
      { id: "g2", name: "G2", parentId: "g3", order: 1 },
      { id: "g3", name: "G3", parentId: "g2", order: 2 },
    ])
    const aggregate = vi.fn().mockResolvedValue({ _max: { order: 0 } })
    const update = vi.fn().mockResolvedValue({ id: "g1", parentId: "g2", order: 1 })
    const tx = { contentTypeGroup: { findFirst, findUnique, findMany, aggregate, update } }
    const tenantDb = {
      contentTypeGroup: tx.contentTypeGroup,
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    }

    const res = await reparentContentTypeGroup(tenantDb, "t1", "g1", "g2")
    expect(tenantDb.$transaction).toHaveBeenCalledTimes(1)
    // Stopped immediately on visited g2 rather than looping 10 times
    expect(findUnique).toHaveBeenCalledTimes(2)
    expect(res).toHaveProperty("group")
  })

  it("13. isGlobalToolInProfile fails closed for unknown profiles", () => {
    expect(isGlobalToolInProfile("delete_website_template", "bogus" as GlobalMcpProfile)).toBe(false)
  })

  it("14. Agent Team orchestrator preserves strict DAG order on QA FAIL with multiple target roles", async () => {
    const session = await startAgentTeamSession({
      scope: "workspace",
      namespaceKey: "dag-test",
      goal: "Build a shop",
    })

    await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "dag-test",
      sessionId: session.id,
      role: "pm",
      payload: { systemGoal: "Shop", sitemap: [{ route: "/", purpose: "Home" }], acceptanceCriteria: ["Works"] },
    })
    await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "dag-test",
      sessionId: session.id,
      role: "architect",
      payload: { contentTypes: ["products"], singleTypes: ["site-settings"] },
    })
    await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "dag-test",
      sessionId: session.id,
      role: "designer",
      payload: {
        presetId: "modern",
        fontDisplay: "Inter",
        fontBody: "Inter",
        primaryHex: "#000000",
        homepageSections: ["hero", "products", "story", "contact"],
      },
    })
    await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "dag-test",
      sessionId: session.id,
      role: "content",
      payload: { entriesSeeded: 3 },
    })
    await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "dag-test",
      sessionId: session.id,
      role: "backend",
      payload: { verifiedEndpoints: ["/api/public/shop/content/products"] },
    })
    await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "dag-test",
      sessionId: session.id,
      role: "frontend",
      payload: { routesImplemented: ["/"] },
    })

    await claimAgentTask({ scope: "workspace", namespaceKey: "dag-test", sessionId: session.id, role: "qa" })
    const qaFail = await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "dag-test",
      sessionId: session.id,
      role: "qa",
      payload: {
        status: "FAIL",
        visualClean: false,
        issues: [
          { targetRole: "architect", severity: "high", summary: "Missing price field" },
          { targetRole: "frontend", severity: "high", summary: "Render price field" },
        ],
      },
    })

    expect(qaFail.ok).toBe(true)
    if (qaFail.ok) {
      // Only architect should be ready immediately — backend, content, frontend, and qa must wait on DAG dependencies!
      expect(getReadyRoles(qaFail.session)).toEqual(["architect"])
      expect(qaFail.session.tasks.frontend.status).toBe("pending")
      expect(qaFail.session.tasks.backend.status).toBe("pending")
      expect(qaFail.session.tasks.qa.status).toBe("pending")
    }
  })

  it("15. getDeploymentFiles enforces post-decode byte cap and passes AbortSignal timeout to fetch", async () => {
    const oversizedPayload = Buffer.alloc(2 * 1024 * 1024 + 64, "a").toString("base64")
    const smallPayload = Buffer.from('{"name":"demo"}').toString("base64")

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          { name: "package.json", type: "file", uid: "uid_pkg" },
          { name: "huge.txt", type: "file", uid: "uid_huge" }, // size intentionally omitted
        ],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ encoding: "base64", data: smallPayload }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ encoding: "base64", data: oversizedPayload }),
      })
    global.fetch = fetchMock as unknown as typeof fetch

    const res = await getDeploymentFiles("dpl_123", 10)
    expect(res.files.map((f) => f.name)).toEqual(["package.json"])
    expect(res.skipped).toContain("huge.txt")
    // Verify AbortSignal timeout was attached to fetch calls
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  })
})
