// Tool profiles for Workspace MCP (`/api/mcp/w/<slug>?profile=builder|content|ops|full|role:<role>`).
// Keeps `tools/list` lean and enforces least-privilege tool sets for the 8-role Multi-AI Agent Team
// while preserving full backward-compatibility when `profile` is omitted (`full`).

import { AGENT_ROLE_DEFINITIONS } from "@/lib/mcp/agent-team/roles"
import { AGENT_TEAM_ROLES, type AgentTeamRole } from "@/lib/mcp/agent-team/types"

export const WORKSPACE_ROLE_PROFILES = AGENT_TEAM_ROLES.map((r) => `role:${r}` as const)
export type WorkspaceRoleProfile = `role:${AgentTeamRole}`

export const WORKSPACE_MCP_PROFILES = ["full", "builder", "content", "ops", ...WORKSPACE_ROLE_PROFILES] as const
export type WorkspaceMcpProfile = (typeof WORKSPACE_MCP_PROFILES)[number]

const AGENT_TEAM_TOOLS = [
  "start_agent_team_session",
  "get_agent_team_status",
  "claim_agent_task",
  "submit_agent_handoff",
  "reset_or_abort_agent_team",
] as const

const ROLE_PROFILE_SET = new Set<string>(WORKSPACE_ROLE_PROFILES)

export function resolveWorkspaceProfile(raw: string | null | undefined): WorkspaceMcpProfile {
  const normalized = (raw || "").trim().toLowerCase()
  if (normalized === "builder" || normalized === "content" || normalized === "ops") {
    return normalized
  }
  if (ROLE_PROFILE_SET.has(normalized)) {
    return normalized as WorkspaceRoleProfile
  }
  return "full"
}

const BUILDER_TOOLS = new Set([
  // Planning, Entrypoint & Discovery
  "begin_website_project",
  "get_agent_playbook",
  "get_project_status",
  "get_infrastructure_status",
  "start_website_build",
  "get_build_run",
  "save_build_plan",
  "get_build_plan",
  "list_catalog_templates",
  "apply_website_template",
  "inspect_member_roles",
  "request_member_changes",
  "get_api_info",
  "get_openapi_spec",
  // Multi-Agent Team Orchestration
  ...AGENT_TEAM_TOOLS,
  // Schema & Safety
  "get_full_schema",
  "list_field_types",
  "get_typescript_types",
  "get_frontend_scaffold",
  "capture_preview_screenshot",
  "send_preview_request",
  "plan_schema_migration",
  "create_content_type",
  "update_content_type",
  "create_single_type",
  "update_single_type",
  "update_single_type_content",
  "get_single_type",
  "list_global_components",
  "get_global_component",
  "create_component",
  "update_component",
  // Content & Media
  "query_content",
  "create_content_entry",
  "update_content_entry",
  "plan_sample_content",
  "seed_sample_content",
  "list_media",
  "upload_media",
  "import_media_from_url",
  // Live Sandbox Preview & Verification
  "start_preview",
  "get_preview_url",
  "list_preview_files",
  "read_preview_file",
  "apply_preview_changes",
  "run_preview_command",
  "get_preview_logs",
  "verify_preview_build",
  "audit_website_quality",
  "extend_preview",
  "save_preview_changes",
  // API, Readiness & Semantic Versioning / Upgrades
  "get_api_info",
  "list_deployment_env",
  "run_release_readiness_check",
  "tag_system_release",
  "list_system_releases",
  "diff_website_versions",
  "check_upstream_updates",
  // Webhooks (still gated by the token's webhook scopes)
  "list_webhooks",
  "get_webhook",
  "create_webhook",
  "update_webhook",
  "delete_webhook",
  "test_webhook",
])

const CONTENT_TOOLS = new Set([
  "get_agent_playbook",
  "get_project_status",
  "inspect_api_capabilities",
  "get_full_schema",
  "list_field_types",
  "get_typescript_types",
  "get_frontend_scaffold",
  "capture_preview_screenshot",
  "send_preview_request",
  "list_content_types",
  "get_content_type",
  "list_single_types",
  "get_single_type",
  "update_single_type_content",
  "query_content",
  "get_content_entry",
  "create_content_entry",
  "update_content_entry",
  "delete_content_entry",
  "plan_sample_content",
  "seed_sample_content",
  "list_sample_batches",
  "verify_sample_batch",
  "clear_sample_batch",
  "list_media",
  "upload_media",
  "import_media_from_url",
  "delete_media",
  "get_content_preview_url",
])

const OPS_TOOLS = new Set([
  "get_project_status",
  "get_next_step",
  "inspect_api_capabilities",
  "get_infrastructure_status",
  "get_api_info",
  "get_or_create_api_key",
  "sync_dev_env",
  "list_deployment_env",
  "add_deployment_env",
  "call_external_api",
  "configure_deployment_domain",
  "make_deployment_public",
  "get_deployment_status",
  "get_deployment_build_logs",
  "get_deployment_runtime_logs",
  "verify_deployment_url",
  "list_website_versions",
  "rollback_website",
  "audit_website_quality",
  "run_release_readiness_check",
  "tag_system_release",
  "list_system_releases",
  "diff_website_versions",
  "check_upstream_updates",
  "list_webhooks",
  "get_webhook",
  "create_webhook",
  "update_webhook",
  "delete_webhook",
  "test_webhook",
])

const WORKSPACE_ROLE_TOOL_SETS: Record<AgentTeamRole, Set<string>> = Object.fromEntries(
  AGENT_TEAM_ROLES.map((role) => [
    role,
    new Set([
      "get_project_status",
      "get_agent_team_status",
      "claim_agent_task",
      "submit_agent_handoff",
      ...(role === "pm" ? ["start_agent_team_session", "reset_or_abort_agent_team"] : []),
      ...AGENT_ROLE_DEFINITIONS[role].recommendedTools.workspace,
    ]),
  ]),
) as Record<AgentTeamRole, Set<string>>

export function isToolInProfile(toolName: string, profile: WorkspaceMcpProfile): boolean {
  if (profile === "full") return true
  if (profile === "builder") return BUILDER_TOOLS.has(toolName)
  if (profile === "content") return CONTENT_TOOLS.has(toolName)
  if (profile === "ops") return OPS_TOOLS.has(toolName)
  if (profile.startsWith("role:")) {
    const role = profile.slice(5) as AgentTeamRole
    return WORKSPACE_ROLE_TOOL_SETS[role]?.has(toolName) ?? false
  }
  return true
}
