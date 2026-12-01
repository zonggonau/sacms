// Tool profiles for Global MCP (`/api/mcp/global-schema?profile=builder|catalog|full`).
// Keeps `tools/list` lean for chat-based agents (ChatGPT, Claude.ai) and removes
// duplicate preview aliases (`start_preview`/`get_preview_url`) plus IDE-only
// `sync_dev_env` from the default `builder` profile to avoid collisions when
// connected alongside a Workspace MCP server.

export const GLOBAL_MCP_PROFILES = ["full", "builder", "catalog"] as const
export type GlobalMcpProfile = (typeof GLOBAL_MCP_PROFILES)[number]

export function resolveGlobalProfile(raw: string | null | undefined): GlobalMcpProfile {
  const normalized = (raw || "").trim().toLowerCase()
  if (normalized === "builder" || normalized === "catalog") {
    return normalized
  }
  return "full"
}

const GLOBAL_BUILDER_TOOLS = new Set([
  // Identity, Guides & Design System
  "whoami",
  "get_builder_guide",
  "get_website_agent_workflow",
  "get_design_presets",
  "list_field_types",
  "get_starter_template",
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
  "get_starter_template",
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

export function isGlobalToolInProfile(toolName: string, profile: GlobalMcpProfile): boolean {
  if (profile === "full") return true
  if (profile === "builder") return GLOBAL_BUILDER_TOOLS.has(toolName)
  if (profile === "catalog") return GLOBAL_CATALOG_TOOLS.has(toolName)
  return true
}
