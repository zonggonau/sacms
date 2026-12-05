import { describe, it, expect } from "vitest"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import {
  WORKSPACE_MCP_TOOLS,
  WORKSPACE_PROMPT_RECIPES,
  MCP_CLIENT_PLATFORMS,
  buildWorkspaceMcpUrl,
} from "@/app/docs/workspace-mcp-catalog"

describe("/docs Workspace MCP catalog sync", () => {
  const registeredNames = Object.keys(WORKSPACE_TOOL_SCOPES).sort()
  const documentedNames = WORKSPACE_MCP_TOOLS.map((t) => t.name).sort()

  it("documents every registered Workspace MCP tool with no missing, duplicate, or invented names", () => {
    expect(new Set(documentedNames).size).toBe(documentedNames.length)
    expect(documentedNames).toEqual(registeredNames)
  })

  it("assigns the exact server scope to every documented tool", () => {
    for (const tool of WORKSPACE_MCP_TOOLS) {
      expect(tool.scope).toBe(WORKSPACE_TOOL_SCOPES[tool.name])
      expect(tool.summary.trim().length).toBeGreaterThan(10)
    }
  })

  it("only references real Workspace MCP tool names inside prompt recipes", () => {
    const validSet = new Set(registeredNames)
    for (const recipe of WORKSPACE_PROMPT_RECIPES) {
      const matches = recipe.prompt.matchAll(/`([a-z][a-z0-9_]+)`/g)
      for (const m of matches) {
        const token = m[1]
        if (token.includes("_")) {
          expect(validSet.has(token), `Unknown tool "${token}" in recipe "${recipe.title}"`).toBe(true)
        }
      }
    }
  })

  it("builds workspace-scoped MCP URLs with optional profile", () => {
    expect(buildWorkspaceMcpUrl("https://sacms.cloud", "klinik-gigi", "builder")).toBe(
      "https://sacms.cloud/api/mcp/w/klinik-gigi?profile=builder",
    )
    expect(buildWorkspaceMcpUrl("https://sacms.cloud", "klinik-gigi", "full")).toBe(
      "https://sacms.cloud/api/mcp/w/klinik-gigi",
    )
    expect(buildWorkspaceMcpUrl("https://sacms.cloud", "  ", "content")).toBe(
      "https://sacms.cloud/api/mcp/w/my-workspace?profile=content",
    )
  })

  it("generates non-empty configs for all 7 supported AI clients", () => {
    expect(MCP_CLIENT_PLATFORMS.length).toBe(7)
    const sampleUrl = buildWorkspaceMcpUrl("https://sacms.cloud", "demo", "builder")
    for (const platform of MCP_CLIENT_PLATFORMS) {
      const cfg = platform.getConfig(sampleUrl)
      expect(cfg).toContain(sampleUrl)
    }
  })
})
