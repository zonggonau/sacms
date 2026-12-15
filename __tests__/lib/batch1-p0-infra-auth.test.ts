import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("server-only", () => ({}))

const mockDb = vi.hoisted(() => ({
  tenant: { findUnique: vi.fn(), update: vi.fn() },
  setting: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  apiToken: {
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
  webhook: { findMany: vi.fn(), update: vi.fn() },
  webhookLog: { create: vi.fn() },
  mcpDeploymentSource: { create: vi.fn() },
  $transaction: vi.fn(),
}))

const mockTenantDb = vi.hoisted(() => ({
  contentType: { findFirst: vi.fn() },
  singleType: { findFirst: vi.fn() },
  component: { findFirst: vi.fn() },
}))

const mockGetDeploymentStatus = vi.hoisted(() => vi.fn())
const mockGetLatestDeployment = vi.hoisted(() => vi.fn())
const mockSafeFetch = vi.hoisted(() => vi.fn())
const mockWipeTenantSchema = vi.hoisted(() => vi.fn())
const mockMaterializeSchema = vi.hoisted(() => vi.fn())

vi.mock("@/lib/database", () => ({
  db: mockDb,
  getTenantDb: vi.fn().mockResolvedValue(mockTenantDb),
}))

vi.mock("@/lib/vercel-client", () => ({
  getDeploymentStatus: mockGetDeploymentStatus,
  getLatestDeployment: mockGetLatestDeployment,
}))

vi.mock("@/lib/infrastructure/global-mcp-operations", () => ({
  startBackgroundOperation: vi.fn(),
}))

vi.mock("@/lib/infrastructure/mcp-build-run", () => ({
  findOrClaimByIdempotencyKey: vi.fn(),
  isIdempotencyClaimStillInFlight: vi.fn(),
}))

vi.mock("@/lib/infrastructure/deployment-source-guard", () => ({
  matchesSignature: vi.fn(),
}))

vi.mock("@/lib/infrastructure/hosting-plan", () => ({
  isTenantPlanPaid: vi.fn(),
}))

vi.mock("@/lib/safe-url", () => ({
  safeFetch: mockSafeFetch,
}))

vi.mock("@/lib/schema-wipe", () => ({
  wipeTenantSchema: mockWipeTenantSchema,
}))

vi.mock("@/lib/schema-template-sync", () => ({
  materializeSchemaIntoTenant: mockMaterializeSchema,
}))

vi.mock("@/lib/schema-lock", () => ({
  finalizeSchema: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/lib/infrastructure/site-settings", () => ({
  restoreSiteSettingsBrandName: vi.fn().mockResolvedValue(undefined),
}))

import { resolveDeploymentId, type AuthContext } from "@/lib/mcp/workspace/context"
import { getFrontendDeployToken, resolveWebsiteTemplateEnvVars } from "@/lib/infrastructure/frontend-env"
import { executeSyncHooks } from "@/lib/webhooks"
import { applyWebsiteTemplateToTenant } from "@/lib/infrastructure/apply-website-template"

const baseAuth: AuthContext = {
  tenantId: "tenant_a",
  tenantSlug: "acme",
  tenantName: "Acme",
  permissions: ["full_access"],
  plan: "pro",
  isPaid: true,
  isHostingPlanPaid: true,
}

describe("Batch 1 P0 Security Hardening — infra, webhooks & tenant isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.NEXTAUTH_SECRET = "test-secret-key-for-aes-256-gcm-encryption-123456"
  })

  describe("P0-1: resolveDeploymentId fail-closed cross-tenant ownership", () => {
    it("rejects supplied deploymentId when tenant has no vercelProjectId (fail closed)", async () => {
      mockDb.tenant.findUnique.mockResolvedValue({ vercelProjectId: null })
      mockDb.setting.findFirst.mockResolvedValue(null)
      mockGetDeploymentStatus.mockResolvedValue({
        state: "READY",
        deploymentUrl: "https://victim.vercel.app",
        productionUrl: "https://victim.sites.sacms.cloud",
        projectId: "prj_victim",
      })

      const res = await resolveDeploymentId(baseAuth, "dpl_victim_1")
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.response.structuredContent.code).toBe("FORBIDDEN")
      }
    })

    it("rejects supplied deploymentId when Vercel status projectId mismatches or is absent", async () => {
      mockDb.tenant.findUnique.mockResolvedValue({ vercelProjectId: "prj_tenant_a" })
      mockGetDeploymentStatus.mockResolvedValueOnce({
        state: "READY",
        deploymentUrl: "https://victim.vercel.app",
        productionUrl: null,
        projectId: "prj_victim",
      })

      const mismatch = await resolveDeploymentId(baseAuth, "dpl_victim_2")
      expect(mismatch.ok).toBe(false)
      if (!mismatch.ok) {
        expect(mismatch.response.structuredContent.code).toBe("FORBIDDEN")
      }

      mockGetDeploymentStatus.mockResolvedValueOnce({
        state: "READY",
        deploymentUrl: "https://unknown.vercel.app",
        productionUrl: null,
        projectId: undefined,
      })

      const missingProj = await resolveDeploymentId(baseAuth, "dpl_unknown")
      expect(missingProj.ok).toBe(false)
      if (!missingProj.ok) {
        expect(missingProj.response.structuredContent.code).toBe("FORBIDDEN")
      }
    })

    it("succeeds only when ownProjectId matches status.projectId", async () => {
      mockDb.tenant.findUnique.mockResolvedValue({ vercelProjectId: "prj_tenant_a" })
      mockGetDeploymentStatus.mockResolvedValue({
        state: "READY",
        deploymentUrl: "https://acme.vercel.app",
        productionUrl: "https://acme.sites.sacms.cloud",
        projectId: "prj_tenant_a",
      })

      const ok = await resolveDeploymentId(baseAuth, "dpl_own_1")
      expect(ok.ok).toBe(true)
      if (ok.ok) {
        expect(ok.id).toBe("dpl_own_1")
      }
    })
  })

  describe("P0-4: frontend-env encrypts deploy token at rest & uses read-only scope", () => {
    it("mints a read-scoped token and stores its Setting value encrypted (never raw sacms_live_*)", async () => {
      mockDb.apiToken.findFirst.mockResolvedValue(null)
      mockDb.setting.findUnique.mockResolvedValue(null)
      mockDb.apiToken.create.mockResolvedValue({ id: "tok_1" })
      mockDb.setting.upsert.mockResolvedValue({ key: "tenant_a_frontend_deploy_token_plain" })

      const plain = await getFrontendDeployToken("tenant_a", "acme")
      expect(plain).toMatch(/^sacms_live_[a-f0-9]{48}$/)

      expect(mockDb.apiToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            permissions: ["read"],
            type: "service",
          }),
        }),
      )

      const upsertArg = mockDb.setting.upsert.mock.calls[0]?.[0] as { create: { value: string }; update: { value: string } }
      expect(upsertArg.create.value).not.toBe(plain)
      expect(upsertArg.create.value).not.toContain("sacms_live_")
      expect(upsertArg.update.value).toBe(upsertArg.create.value)
    })

    it("never substitutes {{SACMS_API_KEY}} into any NEXT_PUBLIC_* env var", async () => {
      const resolved = await resolveWebsiteTemplateEnvVars("tenant_a", "acme", [
        {
          path: ".env.example",
          content: "NEXT_PUBLIC_API_SECRET={{SACMS_API_KEY}}\nNEXT_PUBLIC_SITE=Acme",
        },
      ])
      expect(resolved).toEqual([{ key: "NEXT_PUBLIC_SITE", value: "Acme" }])
      expect(mockDb.apiToken.create).not.toHaveBeenCalled()
    })
  })

  describe("P0-19: executeSyncHooks does not emit modifiedData unless webhook actually modified it", () => {
    it("returns modifiedData: undefined when a 2xx sync hook responds without a data field", async () => {
      mockDb.webhook.findMany.mockResolvedValue([
        {
          id: "wh_1",
          url: "https://hook.example.com/before-publish",
          secret: null,
          events: ["entry.before_publish"],
          customHeaders: null,
          enabled: true,
          hookType: "SYNC_BEFORE",
        },
      ])
      mockDb.webhookLog.create.mockResolvedValue({ id: "del_1" })
      mockDb.webhook.update.mockResolvedValue({})
      mockSafeFetch.mockResolvedValue(
        new Response(JSON.stringify({ allow: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )

      const result = await executeSyncHooks("tenant_a", "entry.before_publish", {
        id: "entry_1",
        data: { title: "Artikel Penting" },
        currentStatus: "DRAFT",
      })

      expect(result.allowed).toBe(true)
      expect(result.modifiedData).toBeUndefined()
    })

    it("returns modifiedData only when the sync hook explicitly returns a data object", async () => {
      mockDb.webhook.findMany.mockResolvedValue([
        {
          id: "wh_1",
          url: "https://hook.example.com/before-publish",
          secret: null,
          events: ["entry.before_publish"],
          customHeaders: null,
          enabled: true,
          hookType: "SYNC_BEFORE",
        },
      ])
      mockDb.webhookLog.create.mockResolvedValue({ id: "del_1" })
      mockDb.webhook.update.mockResolvedValue({})
      mockSafeFetch.mockResolvedValue(
        new Response(JSON.stringify({ allow: true, data: { title: "Normalized" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )

      const result = await executeSyncHooks("tenant_a", "entry.before_publish", {
        id: "entry_1",
        data: { title: "Raw" },
      })

      expect(result.allowed).toBe(true)
      expect(result.modifiedData).toEqual({ title: "Normalized" })
    })
  })

  describe("P0-20: applyWebsiteTemplateToTenant validates bundle before wiping & recovers corrupt state", () => {
    it("rejects invalid template files with INVALID_TEMPLATE before ever calling wipeTenantSchema", async () => {
      const result = await applyWebsiteTemplateToTenant("tenant_a", "acme", {
        id: "wt_bad",
        files: [{ path: "../escape.ts", content: "evil" }],
        schemaTemplate: { schema: { contentTypes: [], singleTypes: [], components: [] } },
      })

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.code).toBe("INVALID_TEMPLATE")
      }
      expect(mockWipeTenantSchema).not.toHaveBeenCalled()
      expect(mockDb.setting.upsert).not.toHaveBeenCalled()
    })

    it("repairs corrupt JSON in the website-template run lease row instead of throwing SyntaxError", async () => {
      let stored = "{not-valid-json"
      mockDb.setting.findUnique.mockImplementation(async () => ({ value: stored }))
      mockDb.setting.updateMany.mockImplementation(async ({ where, data }: { where: { value: string }; data: { value: string } }) => {
        if (stored !== where.value) return { count: 0 }
        stored = data.value
        return { count: 1 }
      })
      mockDb.setting.deleteMany.mockImplementation(async ({ where }: { where: { value?: string } }) => {
        if (where?.value && stored !== where.value) return { count: 0 }
        stored = ""
        return { count: 1 }
      })
      mockDb.tenant.findUnique.mockResolvedValue({ name: "Acme" })
      mockDb.tenant.update.mockResolvedValue({})
      mockDb.mcpDeploymentSource.create.mockResolvedValue({ id: "rev_repaired" })
      mockDb.$transaction.mockImplementation(async (fn: (tx: typeof mockDb) => Promise<unknown>) => fn(mockDb))
      mockWipeTenantSchema.mockResolvedValue({ contentTypes: 0, singleTypes: 0, components: 0 })
      mockMaterializeSchema.mockResolvedValue({ imported: 1 })

      const res = await applyWebsiteTemplateToTenant("tenant_a", "acme", {
        id: "wt_good",
        files: [{ path: "app/page.tsx", content: "export default function Page() { return null }" }],
        schemaTemplate: { schema: { contentTypes: [], singleTypes: [], components: [] } },
      })

      expect(res.ok).toBe(true)
      if (res.ok) {
        expect(res.sourceRevision).toBe("rev_repaired")
      }
    })
  })
})
