// Agent-facing guidance for the per-workspace MCP server (`/api/mcp`).
// One module feeds the server's `instructions` field, get_agent_playbook, and
// docs/mcp/workspace.md, so the three cannot drift apart. Bump
// WORKSPACE_MCP_VERSION whenever a tool or a rule here changes.

import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import { HONEST_UI_RULES } from "@/lib/infrastructure/honest-ui"
import { FRONTEND_HOSTING, FRONTEND_PRINCIPLES } from "@/lib/mcp/frontend-principles"

export const WORKSPACE_MCP_VERSION = "6.3.0"

const TOOL_MENTION = /`([a-z]+(?:_[a-z]+)+)\b/g

/** Fits guidance to one connection: drops steps that only name tools this
 *  connection does not have, and lists any other such tool it still mentions. */
export function fitGuidanceToTools(text: string, isActive: (tool: string) => boolean): string {
  const inactiveIn = (line: string) => {
    const tools = [...line.matchAll(TOOL_MENTION)].map((m) => m[1]).filter((t) => t in WORKSPACE_TOOL_SCOPES)
    return { tools, inactive: tools.filter((t) => !isActive(t)) }
  }
  const kept = text.split("\n").filter((line) => {
    if (!/^(\d+[a-z]?\.|-) /.test(line)) return true
    const { tools, inactive } = inactiveIn(line)
    return tools.length === 0 || inactive.length < tools.length
  })
  const missing = [...new Set(kept.flatMap((line) => inactiveIn(line).inactive))]
  if (missing.length === 0) return kept.join("\n")
  return `${kept.join("\n")}\n\nNot available on this connection (tool profile or token scope), so do not call: ${missing.join(", ")}.`
}

export const WORKSPACE_MCP_INSTRUCTIONS =
      "Workspace MCP builds, verifies, and upgrades a production website across versions. ALWAYS call begin_website_project FIRST when asked to build, redesign, or upgrade a website — it initializes the build run, summarizes live schema, embeds Agent Skill rules, and drives each next step via _workflow. Follow _workflow.nextRequiredTools: save architecture + designSpec via save_build_plan, validate schema changes with plan_schema_migration, import real imagery via import_media_from_url (passing mediaIds to seed_sample_content), optionally browse list_catalog_templates, then write the frontend in the stack you or the user choose and iterate in Sandbox (start_preview → list_preview_files → apply_preview_changes → verify_preview_build → audit_website_quality → save_preview_changes). Tag semantic versions with tag_system_release and run run_release_readiness_check before an administrator releases from Infrastructure → Hosting. A richText field's value is raw HTML; follow _renderHints and sanitize before rendering. Call check_sdk_availability before recommending the SDK."

/** Ordered workflow returned by get_agent_playbook. Canonical release path:
 *  start_preview → save_preview_changes → administrator releases from Hosting. */
export function buildWorkspacePlaybook(tenantName: string): string {
  return `# SaCMS Agent Playbook — Workspace: ${tenantName}

You are connected to a live, real headless CMS workspace via MCP. Follow these phases IN ORDER — do not invent Content Types, fields, or data; everything must come from these tools.

## Phase 0 — Plan, Design Direction & Discovery (Build/Upgrade requests)
0. If the user asks you to build, create, or upgrade this workspace's website/system, ALWAYS call \`begin_website_project({ brief })\` first (registers a resumable \`runId\`, summarizes live schema, embeds Agent Skill rules, and returns server-driven \`_workflow\` next steps). Inspect workspace readiness via \`get_infrastructure_status\`, and persist a structured blueprint via \`save_build_plan\` (sitemap, access levels, schema evolution plan, \`designSpec\`, integrations, acceptance criteria). To start from a catalog Website Template, browse with \`list_catalog_templates\`, then call \`apply_website_template\` with \`dryRun: true\` first on an empty workspace. Continue at Phase 4 to verify, audit UI quality, and tag a release.

Not sure what comes next, or finished a step and want to know the next one? Call \`get_project_status\`. It reports each phase (schema → content → frontend base → preview → staging → promote → live) as done, in progress, pending or blocked, lists the blockers with a fix each, and names the single tool to call next. \`get_next_step\` gives the same \`next\` plus dashboard pages.

## Phase 1 — Discover & Safely Evolve the Schema (Default → Production)
1. Call \`get_full_schema\` (or \`get_openapi_spec\`) and \`inspect_member_roles\` to understand existing Content Types, Single Types, Components, and Member RBAC. If the site needs extra member fields, roles or permissions, propose them with \`request_member_changes\`; a workspace admin approves them in the dashboard.
2. Call \`list_field_types\` BEFORE picking a field type or writing its \`options\` — it gives the real \`options\`/\`relationSlug\` shape and the entry-value shape per type, and flags several options that are silently ignored at render time instead of erroring (so guessing them wastes a turn, it doesn't fail loudly). Needing a small FIXED set of choices → \`select\`/\`multiselect\` with \`options.choices\`; needing an open-ended or separately-managed set of records → \`relation\` with \`relationSlug\`. Never guess an options shape instead of calling this tool. A relation can also point at this workspace's end-user **Members** (\`options.targetModel: 'member'\`, no \`relationSlug\`) — use it when content belongs to an account (author, owner, subscriber), not to another Content Type. Populated, public and member callers get only id, name, and avatar; an API token gets the full record without credentials. A relation to a Content Type the caller may not read stays a raw id. Which Member roles may read or write each Content Type is set in the dashboard under Users & Permissions → Roles, not by this tool.
3. Before modifying an existing production schema, call \`plan_schema_migration\` to dry-run and detect breaking changes (field removal/type change/broken relations/frontend contract drift). Then extend the schema using \`create_content_type\` / \`update_content_type\` / \`create_component\` / \`create_single_type\`. Call \`list_global_components\` / \`get_global_component\` before building generic components from scratch.
4. If the workspace has many Content Types, organize them into sidebar folders with \`list_content_type_groups\` / \`create_content_type_group\` / \`assign_content_type_to_group\` (up to 3 levels deep) — Single Types have no grouping concept in SaCMS, don't invent one for them.

## Phase 2 — Explore real content & import real photography before writing UI
5. Call \`query_content\` (or \`get_single_type\`) for each relevant type to see ACTUAL records — real field values, not assumptions. Use \`import_media_from_url\` (preferred for real licensed photography from e.g. Unsplash/Pexels — SSRF-safe, auto-optimized to WebP, no base64 overhead), \`upload_media\`, \`list_media\`, and \`delete_media\` to populate real images in the workspace's Media Library (works seamlessly with both platform storage and client BYOS MinIO). When seeding initial sample entries via \`seed_sample_content\`, pass the returned \`mediaIds\` array so \`media\` and \`mediaMultiple\` fields are automatically populated instead of left blank.
6. Never hardcode placeholder text (\`Lorem ipsum\`, \`Coming soon\`) or broken/empty image placeholders in the frontend for anything that has a schema field — render from real CMS records and real uploaded media instead.

## Phase 3 — Build the frontend
${FRONTEND_PRINCIPLES}

${FRONTEND_HOSTING}
7. Cover what the brief needs: typically a list and a detail page for each Content Type, a page for each Single Type, site-settings feeding the identity, and handling for not-found and failed requests.
7b. Every workspace has a \`site-settings\` Single Type. It is auto-provisioned with default field slugs unless a Website Template defines its own. Before writing any field, call \`get_single_type\` with slug \`site-settings\` and use the exact slugs returned. Defaults: \`brand-name\`, \`tagline\`, \`logo\` (media), \`favicon\` (media), \`default-color-mode\` (\`system\`/\`light\`/\`dark\`), \`primary-color-light\`/\`primary-color-dark\`, \`secondary-color-light\`/\`secondary-color-dark\`, \`text-color-light\`/\`text-color-dark\`. Sync your chosen brand colors into \`site-settings\` via \`update_single_type_content\` so the dashboard (Konten → Pengaturan Site) and frontend theme stay in sync. To browse and apply catalog templates through MCP, call \`list_catalog_templates\`, then \`apply_website_template\` with \`dryRun: true\` first on an empty workspace (the default \`site-settings\` Single Type is excluded from that check). For workspaces that already have a schema/frontend, iterate in Sandbox (\`start_preview\` → \`apply_preview_changes\` → \`save_preview_changes\`).
7c. Honest UI and copy (the quality audit reports some of these as warnings):
${HONEST_UI_RULES}
8. Map every field type to the right UI primitive: \`media\`→image/file, \`mediaMultiple\`→gallery, \`richText\`→sanitized dangerouslySetInnerHTML (its value is REAL HTML from the dashboard's WYSIWYG editor — rendering it as plain text shows the literal <p>/<strong>/<ul> tags to visitors, confirmed live), \`markdown\`→a Markdown renderer (its value is raw Markdown source, not HTML), \`relation\`→linked record, \`component\`/\`repeater\`→nested group, \`seo\`→meta tags, \`color\`→theme token, \`currency\`/\`percent\`/\`rating\`→formatted number.
9. Fetch data either by calling these MCP tools directly during generation, OR from the generated app's own runtime via the REST/GraphQL API — call \`get_api_info\` for the base URL, auth header, filtering/pagination syntax, and a ready-to-paste sample, or \`check_sdk_availability\` for a typed \`@sacms/sdk\` client instead of hand-written \`fetch()\` calls (it live-checks the package is actually published before suggesting it). Call \`get_or_create_api_key\` if the generated app needs its own long-lived token.
9b. Give each integration only the access it needs. A catalog frontend (menus, products, articles) only reads: use the public content API, which needs no secret. A reservation or contact form that writes data must send its write through a server-side route (a route handler, server action or serverless function) that holds a write-scoped key in the deployment's environment. Never put a write-scoped key in browser code. Customer data (names, phone numbers, booking details) is read only by the server route that needs it, never exposed by a public endpoint.
10. If the frontend needs a third-party API key (e.g. a payment, print-on-demand, or maps provider), call \`list_deployment_env\` FIRST to check whether it's already configured — if the key name is already there, just reference \`process.env.<KEY>\` in your code; do not ask the user to paste the secret into chat, and do not invent an env var name without checking. If it's missing, tell the user the exact variable name to set (via the dashboard's Environment tab or \`add_deployment_env\`) before the code can work end to end.
11. Need REAL data from that third-party API right now (e.g. to see its actual response shape, or to populate a catalog while scaffolding) instead of just referencing the key in generated code? Call \`call_external_api\` with \`{{ENV_KEY}}\` in place of the secret (e.g. \`headers: { "Authorization": "Bearer {{PRINTFUL_API_KEY}}" }\`) — SaCMS substitutes the real value server-side and returns the response. Never try to call the third-party API directly from your own sandbox/runtime; it has no access to this workspace's secrets.

## Phase 4 — Verify, Audit UI Quality, Release Readiness & Semantic Versioning
12. For every new site, applied template, or revision, open \`start_preview\` (an empty site starts as a blank placeholder; replace it with your own files, including a \`dev\` script in \`package.json\` that serves port 3000) or \`get_preview_url\` if already running. Explore files via \`list_preview_files\` and \`read_preview_file\`, and patch/delete files via \`apply_preview_changes\` (supports \`deletedFiles\` and automatically runs \`npm install\` + server restart when \`package.json\` changes).
13. Run \`verify_preview_build\` (TypeScript check + live route HTTP smoke test + DOM/visual audit: stylesheet loaded, semantic header/main/footer, section count, no raw HTML leaks, no placeholder copy, no broken images) AND \`audit_website_quality\` (automated UI/UX grade A–D covering placeholder copy, dead buttons, unproven claims, media coverage, and security). Fix every blocker until \`verify_preview_build.visualClean\` is true and \`audit_website_quality\` achieves Grade A or B. Read \`get_preview_logs\` if any route fails; call \`extend_preview\` before \`expiresAt\`.
14. Save the reviewed source with \`save_preview_changes\` and \`expectedSourceVersion\`, tag a semantic release with \`tag_system_release\` (e.g. \`1.0.0\`, \`1.1.0\`) including changelog notes, and run \`run_release_readiness_check\` to verify schema contract, UI quality, env vars, security, and branding before handing off the Hosting link. Only a workspace administrator releases production, from Infrastructure → Hosting (Deploy Production or Redeploy Production). Never call \`promote_deployment\` yourself.
15. For future upgrades (\`v1.0.0\` → \`v1.1.0\` / \`v2.0.0\`), inspect \`list_system_releases\`, \`diff_website_versions\`, and \`check_upstream_updates\`, then dry-run schema updates via \`plan_schema_migration\` before applying changes in Sandbox.
16. Verify with \`get_deployment_status\` and \`verify_deployment_url\` only for builds that already exist. \`deploy_to_sacms\`, \`deploy_website_patch\`, \`deploy_site_version\`, and \`rollback_website\` create STAGING candidates. They are not the normal release path. Use them only when the user explicitly asks for a one-shot staging deploy, and say that it is staging until an administrator releases it.

## Rules that apply throughout
- Never guess a base URL, token, or domain — every tool above resolves the real one for this workspace automatically. The env var a deployed frontend reads to call the SaCMS API is \`SACMS_API_KEY\` (confirm via \`get_api_info\`/\`list_deployment_env\`, never assume a name).
- Content Entry mutations (\`create_content_entry\`/\`update_content_entry\`/\`delete_content_entry\`) go through the same validation/RBAC as the dashboard — they will reject invalid data, that's expected.
- Webhooks (\`list_webhooks\`/\`create_webhook\`/\`test_webhook\`) exist if the user wants this workspace to notify an external system on content changes — unrelated to frontend scaffolding.
- This playbook applies to every connection — re-read it any time you're unsure what to do next, instead of guessing the shape of this workspace's data.`
}
