import { describe, expect, it, vi, beforeEach } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"

vi.mock("server-only", () => ({}))

import { isGlobalToolInProfile, resolveGlobalProfile } from "@/lib/mcp/global/tool-profiles"
import { isToolInProfile } from "@/lib/mcp/workspace/tool-profiles"
import { permissionDenied } from "@/lib/mcp/workspace/context"

const { db } = vi.hoisted(() => ({
  db: {
    oAuthClient: { findUnique: vi.fn() },
    oAuthToken: { findFirst: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
    apiToken: { create: vi.fn(), deleteMany: vi.fn() },
    tenantMember: { findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))
vi.mock("@/lib/database", () => ({ db }))

import { clearRefreshGraceCacheForTests, refreshConnection } from "@/lib/mcp/oauth/service"

const ROOT = process.cwd()
const sha = (v: string) => createHash("sha256").update(v).digest("hex")

describe("MCP Runbook Anti-Drift, Tool Profiles & OAuth Concurrency (P0-P2)", () => {
  it("keeps Runbook-SaCMS-MCP-Global-dan-Workspace.md 100% synced with tool-manifest.json", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "docs/mcp/tool-manifest.json"), "utf8")) as {
      global: string[]
      workspace: string[]
    }
    const runbook = readFileSync(join(ROOT, "Runbook-SaCMS-MCP-Global-dan-Workspace.md"), "utf8")
    const [globalSection, workspaceSection] = runbook.split("### MCP Workspace")

    const extract = (section: string) =>
      [...section.matchAll(/^\|\s*`([a-z_]+)`\s*\|/gm)].map((m) => m[1])

    const globalInRunbook = extract(globalSection)
    const workspaceInRunbook = extract(workspaceSection ?? "")

    expect(manifest.global.filter((t) => !globalInRunbook.includes(t))).toEqual([])
    expect(manifest.workspace.filter((t) => !workspaceInRunbook.includes(t))).toEqual([])
    expect(globalInRunbook.length).toBe(manifest.global.length)
    expect(workspaceInRunbook.length).toBe(manifest.workspace.length)
  })

  it("removes all 5 stale/contradictory tool descriptions from source files", () => {
    const buildTools = readFileSync(join(ROOT, "src/lib/mcp/workspace/build-tools.ts"), "utf8")
    const websiteTplTools = readFileSync(join(ROOT, "src/lib/mcp/global/website-template-tools.ts"), "utf8")
    const wsSample = readFileSync(join(ROOT, "src/lib/mcp/workspace/sample-content-tools.ts"), "utf8")

    expect(buildTools).not.toContain("Applying REPLACES this workspace's schema")
    expect(buildTools).not.toContain("This server has no catalog-browsing tool of its own")
    expect(buildTools).toContain("WORKSPACE_NOT_EMPTY")
    expect(websiteTplTools).not.toContain("text/code only, no")
    expect(websiteTplTools).not.toContain("every file that create_website_template { starter: true } locks")
    expect(wsSample).toContain("mediaIds")
  })

  it("filters Global and Workspace builder profiles cleanly without alias collisions or ChatGPT secret leaks", () => {
    expect(resolveGlobalProfile("builder")).toBe("builder")
    expect(resolveGlobalProfile("catalog")).toBe("catalog")
    expect(resolveGlobalProfile(undefined)).toBe("full")

    // Global builder avoids duplicate preview aliases and IDE-only sync_dev_env
    expect(isGlobalToolInProfile("start_website_template_preview", "builder")).toBe(true)
    expect(isGlobalToolInProfile("get_website_template_preview", "builder")).toBe(true)
    expect(isGlobalToolInProfile("start_preview", "builder")).toBe(false)
    expect(isGlobalToolInProfile("get_preview_url", "builder")).toBe(false)
    expect(isGlobalToolInProfile("sync_dev_env", "builder")).toBe(false)
    expect(isGlobalToolInProfile("delete_website_template", "builder")).toBe(false)
    expect(isGlobalToolInProfile("get_design_presets", "builder")).toBe(true)
    expect(isGlobalToolInProfile("audit_website_quality", "builder")).toBe(true)

    // Workspace builder excludes promote_deployment and IDE-only sync_dev_env
    expect(isToolInProfile("promote_deployment", "builder")).toBe(false)
    expect(isToolInProfile("sync_dev_env", "builder")).toBe(false)
    expect(isToolInProfile("get_design_presets", "builder")).toBe(true)
    expect(isToolInProfile("audit_website_quality", "builder")).toBe(true)
  })

  it("gives clear OAuth vs IDE remediation when env scope is denied", () => {
    const res = permissionDenied("env")
    expect(res.isError).toBe(true)
    expect(res.structuredContent.code).toBe("FORBIDDEN_SCOPE")
    expect(res.content[0].text).toContain("OAuth")
    expect(res.content[0].text).toContain("Infrastructure")
  })

  describe("OAuth concurrent refresh grace window", () => {
    beforeEach(() => {
      vi.clearAllMocks()
      clearRefreshGraceCacheForTests()
      db.oAuthClient.findUnique.mockResolvedValue({ clientId: "mcpc_chatgpt", name: "ChatGPT" })
      db.tenantMember.findFirst.mockResolvedValue({ id: "m1" })
      db.user.findUnique.mockResolvedValue({ role: "user" })
      db.apiToken.create.mockResolvedValue({ id: "api-new" })
      db.apiToken.deleteMany.mockResolvedValue({ count: 1 })
      db.oAuthToken.findFirst.mockResolvedValue({
        id: "conn-1",
        refreshTokenHash: sha("rt-1"),
        clientId: "mcpc_chatgpt",
        tenantId: "t1",
        userId: "u1",
        accessTokenId: "api-old",
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      db.oAuthToken.updateMany.mockResolvedValue({ count: 1 })
    })

    it("coalesces simultaneous parallel refresh requests and serves same-client retries within 60s without revoking", async () => {
      const [r1, r2] = await Promise.all([
        refreshConnection({ refreshToken: "rt-1", clientId: "mcpc_chatgpt" }),
        refreshConnection({ refreshToken: "rt-1", clientId: "mcpc_chatgpt" }),
      ])
      expect(r1.ok).toBe(true)
      expect(r2.ok).toBe(true)
      if (!r1.ok || !r2.ok) return
      expect(r1.value.access_token).toBe(r2.value.access_token)
      expect(r1.value.refresh_token).toBe(r2.value.refresh_token)
      expect(db.oAuthToken.updateMany).toHaveBeenCalledTimes(1)

      // Subsequent retry within 60s grace window still succeeds without revoking
      const r3 = await refreshConnection({ refreshToken: "rt-1", clientId: "mcpc_chatgpt" })
      expect(r3.ok).toBe(true)
      if (r3.ok) expect(r3.value.access_token).toBe(r1.value.access_token)
      expect(db.oAuthToken.deleteMany).not.toHaveBeenCalled()
    })
  })
})
