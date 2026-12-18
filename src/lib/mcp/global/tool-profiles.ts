// Tool profiles for Global MCP (`/api/mcp/global-schema?profile=builder|catalog|full|role:<role>`).
// Keeps `tools/list` lean for chat-based agents and enforces least-privilege tool sets
// when running the 8-role Multi-AI Agent Team.

import { AGENT_ROLE_DEFINITIONS } from "@/lib/mcp/agent-team/roles"
import { AGENT_TEAM_ROLES, type AgentTeamRole } from "@/lib/mcp/agent-team/types"

export const GLOBAL_ROLE_PROFILES = AGENT_TEAM_ROLES.map((r) => `role:${r}` as const)
export type GlobalRoleProfile = `role:${AgentTeamRole}`

export const GLOBAL_MCP_PROFILES = ["full", "builder", "catalog", ...GLOBAL_ROLE_PROFILES] as const
export type GlobalMcpProfile = (typeof GLOBAL_MCP_PROFILES)[number]

const AGENT_TEAM_TOOLS = [
  "start_agent_team_session",
  "get_agent_team_status",
  "claim_agent_task",
  "submit_agent_handoff",
  "reset_or_abort_agent_team",
] as const

const ROLE_PROFILE_SET = new Set<string>(GLOBAL_ROLE_PROFILES)

export function resolveGlobalProfile(raw: string | null | undefined): GlobalMcpProfile {
  const normalized = (raw || "").trim().toLowerCase()
  if (!normalized || normalized === "full") {
    return "full"
  }
  if (normalized === "builder" || normalized === "catalog") {
    return normalized
  }
  if (ROLE_PROFILE_SET.has(normalized)) {
    return normalized as GlobalRoleProfile
  }
  // Fail-closed to least-privilege non-destructive/narrow catalog profile on unknown/typo profile values.
  return "catalog"
}

const GLOBAL_BUILDER_TOOLS = new Set([
  // Identity, Entrypoint, Guides & Design System
  "begin_website_project",
  "whoami",
  "get_builder_guide",
  "get_website_agent_workflow",
  "list_field_types",
  "get_typescript_types",
  "get_frontend_scaffold",
  // Multi-Agent Team Orchestration
  ...AGENT_TEAM_TOOLS,
  // Catalog Discovery & Authoring
  "list_schema_templates",
  "get_schema_template",
  "create_schema_template",
  "update_schema_template",
  "list_website_templates",
  "get_website_template",
  "create_website_template",
  "update_website_template",
  "list_global_components",
  "get_global_component",
  "create_global_component",
  // Demo Media & Content
  "import_demo_media_from_url",
  "upload_demo_media",
  "plan_demo_sample_content",
  "seed_demo_sample_content",
  "verify_demo_sample_batch",
  "list_demo_sample_batches",
  "list_demo_content_entries",
  "get_demo_single_type_entry",
  "save_demo_content_entry",
  "update_demo_single_type_entry",
  // Sandbox Preview & Quality Gate (uses website_template_preview names — no Workspace alias collision)
  "start_website_template_preview",
  "get_website_template_preview",
  "list_preview_files",
  "read_preview_file",
  "run_preview_command",
  "apply_preview_changes",
  "get_preview_logs",
  "extend_preview",
  "verify_preview_build",
  "audit_website_quality",
  "save_preview_changes",
  "stop_preview",
  "capture_preview_screenshot",
  "send_preview_request",
  // Status, Demo Redeploy & Async/Approvals
  "get_project_status",
  "get_website_template_demo_status",
  "redeploy_website_template_demo",
  "get_global_operation_status",
  "get_approval_status",
])

const GLOBAL_CATALOG_TOOLS = new Set([
  "whoami",
  "get_builder_guide",
  "list_field_types",
  "list_schema_templates",
  "get_schema_template",
  "create_schema_template",
  "update_schema_template",
  "delete_schema_template",
  "list_website_templates",
  "get_website_template",
  "create_website_template",
  "update_website_template",
  "delete_website_template",
  "list_template_versions",
  "get_template_version",
  "list_global_components",
  "get_global_component",
  "create_global_component",
  "update_global_component",
  "delete_global_component",
  "get_project_status",
  "get_website_template_demo_status",
  "redeploy_website_template_demo",
  "audit_website_quality",
  "get_global_operation_status",
  "get_approval_status",
  "clear_demo_sample_batch",
  "reset_demo_content",
])

const GLOBAL_ROLE_TOOL_SETS: Record<AgentTeamRole, Set<string>> = Object.fromEntries(
  AGENT_TEAM_ROLES.map((role) => [
    role,
    new Set([
      "whoami",
      "get_agent_team_status",
      "claim_agent_task",
      "submit_agent_handoff",
      ...(role === "pm" ? ["start_agent_team_session", "reset_or_abort_agent_team"] : []),
      ...AGENT_ROLE_DEFINITIONS[role].recommendedTools.global,
    ]),
  ]),
) as Record<AgentTeamRole, Set<string>>

export function isGlobalToolInProfile(toolName: string, profile: GlobalMcpProfile): boolean {
  if (profile === "full") return true
  if (profile === "builder") return GLOBAL_BUILDER_TOOLS.has(toolName)
  if (profile === "catalog") return GLOBAL_CATALOG_TOOLS.has(toolName)
  if (profile.startsWith("role:")) {
    const role = profile.slice(5) as AgentTeamRole
    return GLOBAL_ROLE_TOOL_SETS[role]?.has(toolName) ?? false
  }
  return false
}
