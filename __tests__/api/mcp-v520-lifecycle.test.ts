import { describe, it, expect, vi } from "vitest"
import { readFileSync } from "fs"
import { join } from "path"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import { withWorkspaceScopeGate } from "@/lib/mcp/workspace/scope-gate"
import { resolveWorkspaceProfile, isToolInProfile } from "@/lib/mcp/workspace/tool-profiles"
import { WORKSPACE_MCP_VERSION } from "@/lib/mcp/workspace-guidance"
import {
  classifyStarterFileZone,
  computeStarterUpgradePlan,
  starterLockFor,
  type StarterSnapshot,
} from "@/lib/infrastructure/starter-template"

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
      "get_starter_template",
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
      "plan_system_upgrade",
    ]
    for (const tool of newWorkspaceTools) {
      expect(manifest.workspace, `${tool} should be in workspace manifest`).toContain(tool)
      expect(WORKSPACE_TOOL_SCOPES[tool], `${tool} should have a scope`).toBeDefined()
    }
    expect(manifest.global).toContain("verify_preview_build")
    expect(WORKSPACE_MCP_VERSION).toBe("5.5.0")
  })

  it("Tahap 3: classifies starter extension zones (locked / mergeable / open) and computes accurate 3-way upgrade plan", () => {
    expect(classifyStarterFileZone("src/lib/sacms.ts")).toBe("locked")
    expect(classifyStarterFileZone("sacms/schema.json")).toBe("mergeable")
    expect(classifyStarterFileZone("package.json")).toBe("mergeable")
    expect(classifyStarterFileZone("src/app/globals.css")).toBe("mergeable")
    expect(classifyStarterFileZone("src/app/booking/page.tsx")).toBe("open")

    const baseSnapshot: StarterSnapshot = {
      repo: "zonggonau/sacms-starter-template-site",
      commit: "a".repeat(40),
      files: [
        { path: "src/lib/sacms.ts", content: "// v1 client", encoding: "utf-8" },
        { path: "package.json", content: '{"name":"starter","version":"1.0.0"}', encoding: "utf-8" },
        { path: "src/app/old.tsx", content: "old", encoding: "utf-8" },
      ],
      schema: { groups: [], contentTypes: [], singleTypes: [], components: [] },
    }
    const lock = starterLockFor(baseSnapshot)

    const latestSnapshot: StarterSnapshot = {
      repo: "zonggonau/sacms-starter-template-site",
      commit: "b".repeat(40),
      files: [
        { path: "src/lib/sacms.ts", content: "// v2 client", encoding: "utf-8" },
        { path: "package.json", content: '{"name":"starter","version":"2.0.0"}', encoding: "utf-8" },
        { path: "src/lib/new-helper.ts", content: "export const x = 1", encoding: "utf-8" },
      ],
      schema: { groups: [], contentTypes: [], singleTypes: [], components: [] },
    }

    const currentWorkspaceFiles = [
      { path: "src/lib/sacms.ts", content: "// v1 client" }, // untouched -> autoUpdatable
      { path: "package.json", content: '{"name":"client-app","version":"1.0.0"}' }, // edited locally & upstream -> conflict
      { path: "src/app/booking/page.tsx", content: "custom page" },
    ]

    const plan = computeStarterUpgradePlan(lock, latestSnapshot, currentWorkspaceFiles)
    expect(plan.upToDate).toBe(false)
    expect(plan.autoUpdatable.map((f) => f.path)).toEqual(["src/lib/sacms.ts"])
    expect(plan.addedUpstream.map((f) => f.path)).toEqual(["src/lib/new-helper.ts"])
    expect(plan.conflicts.map((f) => f.path)).toEqual(["package.json"])
    expect(plan.removedUpstream.map((f) => f.path)).toEqual(["src/app/old.tsx"])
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
