import { describe, expect, it, vi, beforeEach } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/tenant-access", () => ({ getTenantAccess: vi.fn() }))
vi.mock("@/lib/audit-log", () => ({ logAudit: vi.fn(), AuditAction: { SETTINGS_UPDATED: "SETTINGS_UPDATED" } }))
vi.mock("@/lib/infrastructure/frontend-env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/infrastructure/frontend-env")>()
  return {
    ...actual,
    getTenantCustomEnvVarList: vi.fn(),
    getTenantCustomEnvVars: vi.fn(),
    setTenantCustomEnvVars: vi.fn(),
  }
})

import { getServerSession } from "next-auth"
import { getTenantAccess } from "@/lib/tenant-access"
import {
  getTenantCustomEnvVarList,
  getTenantCustomEnvVars,
  setTenantCustomEnvVars,
} from "@/lib/infrastructure/frontend-env"
import { GET as getEnv, PUT as putEnv, ENV_SECRET_MASK } from "@/app/api/tenant/[tenant]/environment/route"

const ROOT = process.cwd()
const ctx = (tenant = "demo") => ({ params: Promise.resolve({ tenant }) })

describe("Infrastructure Page & 4-Tab Hardening (P0-P2)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1", role: "user" } } as any)
    vi.mocked(getTenantAccess).mockResolvedValue({
      tenantId: "t1",
      userId: "u1",
      role: "owner",
      tenant: { id: "t1", slug: "demo", plan: "pro" },
    } as any)
  })

  describe("Environment Variables API Secret Masking & Validation", () => {
    it("masks server-only secrets on GET while keeping NEXT_PUBLIC_* values readable", async () => {
      vi.mocked(getTenantCustomEnvVarList).mockResolvedValue([
        { key: "NEXT_PUBLIC_SITE_URL", value: "https://acme.id" },
        { key: "MIDTRANS_SERVER_KEY", value: "SB-Mid-server-secret-123" },
      ])

      const res = await getEnv(new Request("https://api.test/env") as any, ctx())
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.customVars).toEqual([
        { key: "NEXT_PUBLIC_SITE_URL", value: "https://acme.id", isSecret: false, hasValue: true },
        { key: "MIDTRANS_SERVER_KEY", value: ENV_SECRET_MASK, isSecret: true, hasValue: true },
      ])
    })

    it("preserves existing secret values when PUT receives ENV_SECRET_MASK and never echoes plaintext back", async () => {
      vi.mocked(getTenantCustomEnvVars).mockResolvedValue({
        MIDTRANS_SERVER_KEY: "SB-Mid-server-secret-123",
      })
      vi.mocked(setTenantCustomEnvVars).mockResolvedValue(undefined)

      const req = new Request("https://api.test/env", {
        method: "PUT",
        body: JSON.stringify({
          vars: [
            { key: "MIDTRANS_SERVER_KEY", value: ENV_SECRET_MASK },
            { key: "NEXT_PUBLIC_GA_ID", value: "G-12345" },
          ],
        }),
      })
      const res = await putEnv(req as any, ctx())
      expect(res.status).toBe(200)
      expect(setTenantCustomEnvVars).toHaveBeenCalledWith("t1", [
        { key: "MIDTRANS_SERVER_KEY", value: "SB-Mid-server-secret-123" },
        { key: "NEXT_PUBLIC_GA_ID", value: "G-12345" },
      ])
      const body = await res.json()
      expect(body.customVars.find((v: any) => v.key === "MIDTRANS_SERVER_KEY")?.value).toBe(ENV_SECRET_MASK)
    })

    it("rejects duplicate env variable keys and masked values for brand-new secret keys", async () => {
      vi.mocked(getTenantCustomEnvVars).mockResolvedValue({})

      const dupReq = new Request("https://api.test/env", {
        method: "PUT",
        body: JSON.stringify({
          vars: [
            { key: "API_TOKEN", value: "aaa" },
            { key: "API_TOKEN", value: "bbb" },
          ],
        }),
      })
      const dupRes = await putEnv(dupReq as any, ctx())
      expect(dupRes.status).toBe(400)
      expect(setTenantCustomEnvVars).not.toHaveBeenCalled()

      const newMaskedReq = new Request("https://api.test/env", {
        method: "PUT",
        body: JSON.stringify({ vars: [{ key: "NEW_SECRET", value: ENV_SECRET_MASK }] }),
      })
      const maskedRes = await putEnv(newMaskedReq as any, ctx())
      expect(maskedRes.status).toBe(400)
      expect(setTenantCustomEnvVars).not.toHaveBeenCalled()
    })
  })

  describe("Static Regression Guards for Infrastructure Shell & 4 Tabs", () => {
    it("mounts HostingDeploymentsView only once and fixes telemetry API response keys", () => {
      const shell = readFileSync(
        join(ROOT, "src/app/(workspace)/dashboard/[tenant]/(dashboard)/infrastructure/page.tsx"),
        "utf8",
      )
      const mountMatches = shell.match(/<HostingDeploymentsView\b/g) || []
      expect(mountMatches).toHaveLength(1)
      expect(shell).not.toContain("envData?.variables")
      expect(shell).not.toContain("infraData?.deployment")
      expect(shell).not.toContain("infraData?.domains")
      expect(shell).toContain("envData?.customVars")
    })

    it("removes hardcoded kabnabire.vercel.app fallback and fake monitoring metrics", () => {
      const deployRoute = readFileSync(
        join(ROOT, "src/app/api/tenant/[tenant]/ai-builder/deploy/route.ts"),
        "utf8",
      )
      const hostingView = readFileSync(
        join(ROOT, "src/app/(workspace)/dashboard/[tenant]/(dashboard)/infrastructure/hosting-deployments-view.tsx"),
        "utf8",
      )
      expect(deployRoute).not.toContain("kabnabire.vercel.app")
      expect(deployRoute).toContain('action === "build-logs"')
      expect(hostingView).not.toContain("?? 269")
      expect(hostingView).not.toContain("SIN1 (Singapore)")
      expect(hostingView).toContain("1. Domain Website Publik")
      expect(hostingView).toContain("2. Domain Portal Admin White-Label")
    })

    it("removes deadlocked bothTenantTestsPassed switch gate and shows dynamic Object Storage", () => {
      const dbView = readFileSync(
        join(ROOT, "src/app/(workspace)/dashboard/[tenant]/(dashboard)/infrastructure/database-storage-view.tsx"),
        "utf8",
      )
      expect(dbView).not.toContain("bothTenantTestsPassed")
      expect(dbView).toContain("isCustomStorageConfigured")
      expect(dbView).toContain("Pemakaian Storage Media")
    })
  })
})
