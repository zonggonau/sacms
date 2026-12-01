// Agent-facing guidance for the SaCMS Global MCP server (/api/mcp/global-schema).
// The server's `instructions` field stays short on purpose: Claude Code cuts
// long instructions mid-sentence, so the full workflow lives in get_builder_guide.
// Bump GLOBAL_MCP_VERSION whenever a tool or a rule here changes.

export const GLOBAL_MCP_VERSION = "2.1.0"

export const GLOBAL_MCP_INSTRUCTIONS =
      "This server manages SaCMS's platform-wide template catalog ONLY — Schema Templates and Website " +
      "Templates and their linked internal demo workspaces. Customer workspaces use /api/mcp. " +
      "Call get_website_agent_workflow and get_design_presets when building a website. Analyze the brief before creating or reusing its demo workspace. " +
      "Import real photography with import_demo_media_from_url (pass mediaIds to seed_demo_sample_content), iterate in Sandbox (list_preview_files, run_preview_command, apply_preview_changes), and verify quality via verify_preview_build + audit_website_quality before saving. " +
      "get_builder_guide covers the full workflow (zone-based starter lock, dry-run validation, demo preview contract, error codes, and Global Components). Four " +
      "rules too important to risk missing: (1) default stack for every Website Template " +
      "is Next.js 16 + TypeScript + Tailwind v4 + shadcn/ui themed via get_design_presets (never unstyled defaults); " +
      "(2) call list_field_types before writing any schema field — never guess options; " +
      "(3) richText values are real HTML needing sanitized dangerouslySetInnerHTML, and markdown needs a Markdown renderer; " +
      "(4) for anything non-trivial, call create_website_template with dryRun: true first."
