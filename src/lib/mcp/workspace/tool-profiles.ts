// Tool profiles for Workspace MCP (`/api/mcp/w/<slug>?profile=builder|content|ops|full`).
// Keeps `tools/list` lean and focused for chat-based agents (ChatGPT, Claude Desktop)
// while preserving full backward-compatibility when `profile` is omitted (`full`).

export const WORKSPACE_MCP_PROFILES = ["full", "builder", "content", "ops"] as const
export type WorkspaceMcpProfile = (typeof WORKSPACE_MCP_PROFILES)[number]

export function resolveWorkspaceProfile(raw: string | null | undefined): WorkspaceMcpProfile {
  const normalized = (raw || "").trim().toLowerCase()
  if (normalized === "builder" || normalized === "content" || normalized === "ops") {
    return normalized
  }
  return "full"
}

const BUILDER_TOOLS = new Set([
  // Planning & Discovery
  "get_agent_playbook",
  "get_project_status",
  "get_infrastructure_status",
  "get_design_presets",
  "start_website_build",
  "get_build_run",
  "save_build_plan",
  "get_build_plan",
  "get_starter_template",
  "list_catalog_templates",
  "apply_website_template",
  "inspect_member_roles",
  // Schema & Safety
  "get_full_schema",
  "list_field_types",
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
  "plan_system_upgrade",
])

const CONTENT_TOOLS = new Set([
  "get_agent_playbook",
  "get_project_status",
  "inspect_api_capabilities",
  "get_full_schema",
  "list_field_types",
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
  "plan_system_upgrade",
  "list_webhooks",
  "get_webhook",
  "create_webhook",
  "update_webhook",
  "delete_webhook",
  "test_webhook",
])

export function isToolInProfile(toolName: string, profile: WorkspaceMcpProfile): boolean {
  if (profile === "full") return true
  if (profile === "builder") return BUILDER_TOOLS.has(toolName)
  if (profile === "content") return CONTENT_TOOLS.has(toolName)
  if (profile === "ops") return OPS_TOOLS.has(toolName)
  return true
}
