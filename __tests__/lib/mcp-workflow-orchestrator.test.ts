import { describe, expect, it, vi } from "vitest"
vi.mock("server-only", () => ({}))
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  attachWorkflowEnvelope,
  buildWorkflowEnvelope,
  EMBEDDED_SKILL_RULES,
  WORKFLOW_PHASES,
} from "@/lib/mcp/workflow-orchestrator"
import { GLOBAL_MCP_INSTRUCTIONS } from "@/lib/mcp/global-guidance"
import { WORKSPACE_MCP_INSTRUCTIONS } from "@/lib/mcp/workspace-guidance"
import { isGlobalToolInProfile } from "@/lib/mcp/global/tool-profiles"
import { isToolInProfile } from "@/lib/mcp/workspace/tool-profiles"
import { requiredScopeForTool } from "@/lib/mcp-global-scopes"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import { SchemaFieldOptionsSchema } from "@/lib/mcp/workspace/context"

const ROOT = process.cwd()

describe("Server-Driven Guided Workflow Orchestrator (Global & Workspace MCP)", () => {
  it("provides ordered phases and embedded skill rules for both MCP scopes", () => {
    expect(WORKFLOW_PHASES.workspace.length).toBeGreaterThanOrEqual(5)
    expect(WORKFLOW_PHASES.global.length).toBeGreaterThanOrEqual(5)
    expect(EMBEDDED_SKILL_RULES.workspace.length).toBeGreaterThanOrEqual(5)
    expect(EMBEDDED_SKILL_RULES.global.length).toBeGreaterThanOrEqual(5)
  })

  it("builds next-step envelopes for key workflow tools in both scopes", () => {
    const wsStart = buildWorkflowEnvelope("workspace", "begin_website_project")
    expect(wsStart?.nextRequiredTools).toContain("get_full_schema")
    expect(wsStart?.nextRequiredTools).toContain("save_build_plan")

    const wsSandbox = buildWorkflowEnvelope("workspace", "start_preview")
    expect(wsSandbox?.nextRequiredTools).toContain("apply_preview_changes")

    const globalStart = buildWorkflowEnvelope("global", "begin_website_project")
    expect(globalStart?.nextRequiredTools).toContain("list_field_types")
    expect(globalStart?.nextRequiredTools).toContain("create_schema_template")

    const globalAudit = buildWorkflowEnvelope("global", "audit_website_quality")
    expect(globalAudit?.nextRequiredTools).toContain("save_preview_changes")
  })

  it("attaches _workflow as a second content item without mutating content[0] JSON or error results", () => {
    const original = {
      structuredContent: { ok: true },
      content: [{ type: "text" as const, text: JSON.stringify({ ok: true }) }],
    }
    const enriched = attachWorkflowEnvelope(original, "workspace", "start_preview")
    expect(enriched.content).toHaveLength(2)
    expect(JSON.parse(enriched.content[0].text)).toEqual({ ok: true })
    const second = JSON.parse(enriched.content[1].text)
    expect(second._workflow.phase).toBe("starter_and_sandbox")
    expect(second._workflow.nextRequiredTools).toContain("apply_preview_changes")

    // Never mutates error responses
    const errRes = { isError: true, content: [{ type: "text" as const, text: "boom" }] }
    expect(attachWorkflowEnvelope(errRes, "workspace", "start_preview")).toBe(errRes)

    // begin_website_project already embeds workflow directly
    expect(attachWorkflowEnvelope(original, "workspace", "begin_website_project")).toBe(original)
  })

  it("registers begin_website_project in builder profiles, scopes, guidance, and thin local skills", () => {
    expect(isGlobalToolInProfile("begin_website_project", "builder")).toBe(true)
    expect(isToolInProfile("begin_website_project", "builder")).toBe(true)
    expect(requiredScopeForTool("begin_website_project")).toBe("read")
    expect(WORKSPACE_TOOL_SCOPES.begin_website_project).toBe("write")

    expect(GLOBAL_MCP_INSTRUCTIONS).toContain("begin_website_project")
    expect(WORKSPACE_MCP_INSTRUCTIONS).toContain("begin_website_project")

    const globalSkill = readFileSync(join(ROOT, ".agents/skills/sacms-global-website/SKILL.md"), "utf8")
    const workspaceSkill = readFileSync(join(ROOT, ".agents/skills/sacms-workspace-website/SKILL.md"), "utf8")
    expect(globalSkill).toContain("begin_website_project")
    expect(workspaceSkill).toContain("begin_website_project")
  })

  it("emits explicit properties on SchemaFieldOptionsSchema for Gemini / Android Studio MCP compatibility", () => {
    const parsed = SchemaFieldOptionsSchema.parse({
      targetModel: "member",
      relationType: "oneToOne",
      choices: [{ label: "Email", value: "EMAIL" }],
    })
    expect(parsed.targetModel).toBe("member")
    expect(parsed.relationType).toBe("oneToOne")
    expect((parsed as Record<string, unknown>).choices).toEqual([{ label: "Email", value: "EMAIL" }])
    expect(Object.keys(SchemaFieldOptionsSchema.shape)).toContain("targetModel")
    expect(Object.keys(SchemaFieldOptionsSchema.shape)).toContain("relationType")
  })
})
