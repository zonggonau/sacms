import { describe, it, expect, vi } from "vitest"
import { readFileSync } from "fs"
import { join } from "path"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import { UNAUTHORIZED, permissionDenied } from "@/lib/mcp/workspace/context"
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

describe("Workspace MCP v5.1.0 — P0, P1, P2 improvements", () => {
  it("P0: UNAUTHORIZED and permissionDenied return isError: true with structuredContent", () => {
    expect(UNAUTHORIZED.isError).toBe(true)
    expect(UNAUTHORIZED.structuredContent).toMatchObject({ ok: false, code: "UNAUTHORIZED" })

    const denied = permissionDenied("schema")
    expect(denied.isError).toBe(true)
    expect(denied.structuredContent).toMatchObject({ ok: false, code: "FORBIDDEN_SCOPE", requiredScope: "schema" })
  })

  it("P0: enforces granular schema, webhooks, and env scopes instead of lumping all under write", () => {
    for (const tool of [
      "create_content_type",
      "update_content_type",
      "create_content_type_group",
      "rename_content_type_group",
      "reparent_content_type_group",
      "reorder_content_type_groups",
      "assign_content_type_to_group",
      "create_single_type",
      "update_single_type",
      "create_component",
      "update_component",
    ]) {
      expect(WORKSPACE_TOOL_SCOPES[tool], `${tool} should require schema scope`).toBe("schema")
    }

    for (const tool of ["create_webhook", "update_webhook", "test_webhook"]) {
      expect(WORKSPACE_TOOL_SCOPES[tool], `${tool} should require webhooks scope`).toBe("webhooks")
    }

    expect(WORKSPACE_TOOL_SCOPES.add_deployment_env).toBe("env")
    expect(WORKSPACE_TOOL_SCOPES.update_single_type_content).toBe("write")
  })

  it("P1: registers workspace media tools (list_media, upload_media, delete_media) with matching scopes", () => {
    expect(manifest.workspace).toContain("list_media")
    expect(manifest.workspace).toContain("upload_media")
    expect(manifest.workspace).toContain("delete_media")

    expect(WORKSPACE_TOOL_SCOPES.list_media).toBe("read")
    expect(WORKSPACE_TOOL_SCOPES.upload_media).toBe("write")
    expect(WORKSPACE_TOOL_SCOPES.delete_media).toBe("delete")
  })

  it("P1: excludes global-only template preview aliases from workspace manifest and scope table", () => {
    expect(manifest.workspace).not.toContain("start_website_template_preview")
    expect(manifest.workspace).not.toContain("get_website_template_preview")
    expect(WORKSPACE_TOOL_SCOPES.start_website_template_preview).toBeUndefined()
    expect(WORKSPACE_TOOL_SCOPES.get_website_template_preview).toBeUndefined()
    expect(manifest.global).toContain("start_website_template_preview")
    expect(manifest.global).toContain("get_website_template_preview")
  })

  it("P2: exposes MCP Resources, Prompts, and standard Retry-After headers on Workspace MCP", () => {
    const route = read("src/app/api/mcp/[[...transport]]/route.ts")
    expect(route).toContain('"sacms://workspace/playbook"')
    expect(route).toContain('"sacms://workspace/schema"')
    expect(route).toContain('"sacms://workspace/field-types"')
    expect(route).toContain('server.registerPrompt(\n      "build-website"')
    expect(route).toContain('server.registerPrompt(\n      "seed-content"')
    expect(route).toContain('"Retry-After"')
    expect(route).toContain('"RateLimit-Limit"')
    expect(WORKSPACE_MCP_VERSION).toMatch(/^5\.\d+\.\d+$/)
  })

  it("P2: declares outputSchema on content, webhook, media, and capability tools", () => {
    const content = read("src/lib/mcp/workspace/content-tools.ts")
    const webhooks = read("src/lib/mcp/workspace/webhook-tools.ts")
    const media = read("src/lib/mcp/workspace/media-tools.ts")
    const platform = read("src/lib/mcp/workspace/platform-tools.ts")

    expect((content.match(/outputSchema:/g) || []).length).toBeGreaterThanOrEqual(4)
    expect((webhooks.match(/outputSchema:/g) || []).length).toBe(6)
    expect((media.match(/outputSchema:/g) || []).length).toBeGreaterThanOrEqual(4)
    expect(platform).toContain("canManageEnv")
  })
})
