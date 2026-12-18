import { describe, it, expect, vi } from "vitest"
import { readFileSync } from "fs"
import { join } from "path"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import { withWorkspaceScopeGate } from "@/lib/mcp/workspace/scope-gate"
import { resolveWorkspaceProfile, isToolInProfile } from "@/lib/mcp/workspace/tool-profiles"
import { WORKSPACE_MCP_VERSION } from "@/lib/mcp/workspace-guidance"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/database", () => ({ db: {}, getTenantDb: vi.fn() }))
vi.mock("@/lib/infrastructure/global-mcp-operations", () => ({ startBackgroundOperation: vi.fn() }))
vi.mock("@/lib/vercel-client", () => ({ getDeploymentStatus: vi.fn(), getLatestDeployment: vi.fn() }))
vi.mock("@/lib/infrastructure/mcp-build-run", () => ({ findOrClaimByIdempotencyKey: vi.fn(), isIdempotencyClaimStillInFlight: vi.fn() }))
vi.mock("@/lib/infrastructure/deployment-source-guard", () => ({ matchesSignature: vi.fn() }))
vi.mock("@/lib/safe-url", () => ({ safeFetch: vi.fn() }))
vi.mock("@/lib/infrastructure/hosting-plan", () => ({ isTenantPlanPaid: vi.fn() }))

const root = join(__dirname, "../..")
const read = (rel: string) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n")
const manifest = JSON.parse(read("docs/mcp/tool-manifest.json")) as {
  global: string[]
  workspace: string[]
  sharedPreview: string[]
}

describe("Workspace MCP v5.2.0 — End-to-End Professional System Lifecycle", () => {
  it("Tahap 1-3: registers all planning, schema-safety, readiness, and semantic release/upgrade tools", () => {
    const newWorkspaceTools = [
      "save_build_plan",
      "get_build_plan",
      "list_catalog_templates",
      "get_infrastructure_status",
      "plan_schema_migration",
      "inspect_member_roles",
      "verify_preview_build",
      "run_release_readiness_check",
      "tag_system_release",
      "list_system_releases",
      "diff_website_versions",
      "check_upstream_updates",
    ]
    for (const tool of newWorkspaceTools) {
      expect(manifest.workspace, `${tool} should be in workspace manifest`).toContain(tool)
      expect(WORKSPACE_TOOL_SCOPES[tool], `${tool} should have a scope`).toBeDefined()
    }
    expect(manifest.global).toContain("verify_preview_build")
    expect(WORKSPACE_MCP_VERSION).toBe("6.2.0")
  })

  it("Tahap 4: Tool Profiles filter tools cleanly for ChatGPT/IDE (?profile=builder|content|ops|full)", () => {
    expect(resolveWorkspaceProfile(null)).toBe("full")
    expect(resolveWorkspaceProfile("builder")).toBe("builder")
    expect(resolveWorkspaceProfile("CONTENT")).toBe("content")
    expect(resolveWorkspaceProfile("ops")).toBe("ops")
    expect(resolveWorkspaceProfile("unknown")).toBe("full")

    // Builder profile keeps core build/upgrade tools and omits webhooks
    expect(isToolInProfile("save_build_plan", "builder")).toBe(true)
    expect(isToolInProfile("plan_schema_migration", "builder")).toBe(true)
    expect(isToolInProfile("tag_system_release", "builder")).toBe(true)
    expect(isToolInProfile("create_webhook", "builder")).toBe(true)

    // Content profile keeps media/content CRUD and omits deploy/preview
    expect(isToolInProfile("upload_media", "content")).toBe(true)
    expect(isToolInProfile("query_content", "content")).toBe(true)
    expect(isToolInProfile("start_preview", "content")).toBe(false)

    // Scope gate skips registering out-of-profile tools
    const registered: string[] = []
    const fakeServer = {
      registerTool: vi.fn((name: string) => {
        registered.push(name)
      }),
    }
    const gated = withWorkspaceScopeGate(fakeServer as never, "builder") as unknown as {
      registerTool: (name: string, cfg: unknown, fn: unknown) => unknown
    }
    gated.registerTool("save_build_plan", {}, vi.fn())
    gated.registerTool("delete_content_entry", {}, vi.fn())
    expect(registered).toEqual(["save_build_plan"])
  })

  it("Tahap 4: exposes upgrade-system MCP prompt on Workspace MCP", () => {
    const route = read("src/app/api/mcp/[[...transport]]/route.ts")
    expect(route).toContain('"upgrade-system"')
    expect(route).toContain("resolveWorkspaceProfile")
  })
})
