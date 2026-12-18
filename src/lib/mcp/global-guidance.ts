import { FRONTEND_PRINCIPLES } from "@/lib/mcp/frontend-principles"
// Agent-facing guidance for the SaCMS Global MCP server (/api/mcp/global-schema).
// The server's `instructions` field stays short on purpose: Claude Code cuts
// long instructions mid-sentence, so the full workflow lives in get_builder_guide.
// Bump GLOBAL_MCP_VERSION whenever a tool or a rule here changes.

export const GLOBAL_MCP_VERSION = "3.1.0"

export const GLOBAL_MCP_INSTRUCTIONS =
      "This server manages SaCMS's platform-wide template catalog ONLY — Schema Templates and Website " +
      "Templates and their linked internal demo workspaces. Customer workspaces use /api/mcp. " +
      "ALWAYS call begin_website_project FIRST when asked to build or analyze a website template — it returns matching catalog items, embedded Agent Skill rules, and server-driven _workflow next steps. " +
      "Follow _workflow.nextRequiredTools in order: inspect demo schema via get_schema_template(includeDemoSchema: true) + list_field_types, import real photography with import_demo_media_from_url (pass mediaIds to seed_demo_sample_content), write the frontend in the stack you or the user choose, iterate in Sandbox (list_preview_files, run_preview_command, apply_preview_changes), and verify quality via verify_preview_build + audit_website_quality before saving. " +
      "Frontend: " + FRONTEND_PRINCIPLES + " " +
      "Three non-negotiable rules: (1) call list_field_types before writing any schema field — never guess options; " +
      "(2) richText values are real HTML needing sanitized dangerouslySetInnerHTML, and markdown needs a Markdown renderer; " +
      "(3) for anything non-trivial, call create_website_template with dryRun: true first."
