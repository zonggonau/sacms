// Server-Driven Guided Workflow Orchestrator for SaCMS Global MCP & Workspace MCP.
// Acts as the Single Source of Truth for embedded Agent Skill rules and step-by-step
// `_workflow` next-action envelopes across Claude, ChatGPT, Antigravity, and VS Code.

import { SCHEMA_ORDER_RULE } from "./main-single-types"

export type WorkflowScope = "global" | "workspace"

export interface WorkflowPhaseSpec {
  id: string
  title: string
  tools: string[]
  goal: string
}

export interface WorkflowEnvelope {
  scope: WorkflowScope
  phase: string
  completedAction: string
  nextRequiredTools: string[]
  instruction: string
  skillRules: string[]
}

export const EMBEDDED_SKILL_RULES: Record<WorkflowScope, string[]> = {
  workspace: [
    SCHEMA_ORDER_RULE,
    "Default frontend stack: Next.js 16 App Router + TypeScript + Tailwind CSS v4 + shadcn/ui + Lucide Icons.",
    "Always inspect actual schema via `get_full_schema` and `list_field_types` before creating/updating fields or writing fetchers — never guess field slugs or options.",
    "Use `get_starter_template` as the base; only the core SaCMS bridge and security code is locked (the `@sacms/sdk/next` package (never remove, replace or downgrade `@sacms/sdk` in `package.json`), the revalidate route, `src/instrumentation.ts`, `tsconfig.json`, and on starters that still carry them `src/lib/sacms/(client|webhook|cache).ts` and `src/lib/sanitize.ts`) — customize UI, layout, header, footer, `globals.css`, and `package.json` freely.",
    "Populate real imagery via `import_media_from_url` and pass `mediaIds` to `seed_sample_content`; sync brand colors from `get_design_presets` into `site-settings`.",
    "Render `richText` as sanitized HTML (`dangerouslySetInnerHTML`) and `markdown` with a Markdown renderer; never use placeholder copy (`Lorem ipsum`) or hardcoded `bg-white`/`text-gray-*`.",
    "Iterate in Sandbox (`start_preview` → `apply_preview_changes`), then pass `verify_preview_build` (`visualClean: true`) and `audit_website_quality` (Grade A/B) before `save_preview_changes` and `tag_system_release`. Never call `promote_deployment` yourself.",
  ],
  global: [
    SCHEMA_ORDER_RULE,
    "Default Website Template stack: Next.js 16 App Router + TypeScript + Tailwind CSS v4 + shadcn/ui + Lucide Icons themed via `get_design_presets`.",
    "Analyze the brief and check existing catalog (`list_schema_templates` / `list_website_templates`) before creating a new Schema Template (`create_schema_template` with `published: false`, no `schema`) or Website Template (`create_website_template` with `starter: true`).",
    "Always read `get_schema_template(includeDemoSchema: true)` and `list_field_types` before editing schema or frontend code; use `dryRun: true` on non-trivial template mutations.",
    "Import real photography via `import_demo_media_from_url` and pass `mediaIds` to `seed_demo_sample_content`; populate `site-settings` with the chosen preset's colors.",
    "Iterate in Sandbox (`start_website_template_preview` → `list_preview_files` → `run_preview_command(shadcn_add)` → `apply_preview_changes`), then pass `verify_preview_build` (`visualClean: true`) and `audit_website_quality` (Grade A/B) before `save_preview_changes`.",
    "Keep `SACMS_API_KEY` and secrets server-side only; sanitize `richText` HTML; treat preview URLs as public and use synthetic non-PII demo data.",
  ],
}

export const WORKFLOW_PHASES: Record<WorkflowScope, WorkflowPhaseSpec[]> = {
  workspace: [
    {
      id: "plan_and_design",
      title: "Plan, Design System & Discovery",
      tools: ["begin_website_project", "get_design_presets", "save_build_plan"],
      goal: "Register build run, select OKLCH Light/Dark palette + fonts, and save architecture blueprint.",
    },
    {
      id: "schema_analysis",
      title: "Schema Analysis & Safe Evolution",
      tools: ["get_full_schema", "list_field_types", "plan_schema_migration", "create_content_type", "create_single_type", "create_component"],
      goal: "Inspect live schema, dry-run migrations, and align Content Types, Single Types, and Components.",
    },
    {
      id: "content_and_media",
      title: "Real Media & Content Seeding",
      tools: ["import_media_from_url", "update_single_type_content", "seed_sample_content", "query_content"],
      goal: "Sync `site-settings`, import real photography, and seed realistic content records.",
    },
    {
      id: "starter_and_sandbox",
      title: "Next.js Starter & Sandbox Build",
      tools: ["get_starter_template", "start_preview", "list_preview_files", "run_preview_command", "apply_preview_changes"],
      goal: "Customize the Next.js 16 + shadcn/ui frontend inside Sandbox connected to real CMS models.",
    },
    {
      id: "qa_and_release",
      title: "Verification, Quality Audit & Save",
      tools: ["verify_preview_build", "audit_website_quality", "save_preview_changes", "tag_system_release", "run_release_readiness_check"],
      goal: "Verify build/visual quality (Grade A/B), save source version, tag release, and hand off to Hosting.",
    },
  ],
  global: [
    {
      id: "brief_and_catalog",
      title: "Brief Analysis & Catalog Check",
      tools: ["begin_website_project", "get_design_presets", "list_schema_templates", "list_website_templates"],
      goal: "Analyze brief, check existing templates, and pick an OKLCH Light/Dark design preset.",
    },
    {
      id: "demo_schema_setup",
      title: "Demo Workspace & Schema Contract",
      tools: ["list_field_types", "get_starter_template", "create_schema_template", "get_schema_template", "update_schema_template"],
      goal: "Provision or reuse demo workspace, verify `includeDemoSchema: true`, and lock exact field slugs.",
    },
    {
      id: "demo_content_and_media",
      title: "Demo Media & Realistic Content",
      tools: ["import_demo_media_from_url", "update_demo_single_type_entry", "seed_demo_sample_content", "verify_demo_sample_batch"],
      goal: "Import real photos, update `site-settings`, and seed verified demo entries.",
    },
    {
      id: "starter_and_sandbox",
      title: "Website Template & Sandbox Build",
      tools: ["create_website_template", "start_website_template_preview", "list_preview_files", "run_preview_command", "apply_preview_changes"],
      goal: "Build bespoke Next.js 16 + shadcn/ui template pages wired to the verified demo schema.",
    },
    {
      id: "qa_and_save",
      title: "Quality Gate & Save Version",
      tools: ["verify_preview_build", "audit_website_quality", "save_preview_changes", "get_website_template_preview"],
      goal: "Pass TypeScript + visual + Grade A/B quality audit, save template version, and report preview URL.",
    },
  ],
}

interface TransitionSpec {
  phase: string
  nextRequiredTools: string[]
  instruction: string
}

const WORKSPACE_TRANSITIONS: Record<string, TransitionSpec> = {
  begin_website_project: {
    phase: "plan_and_design",
    nextRequiredTools: ["get_full_schema", "list_field_types", "save_build_plan"],
    instruction:
      "Start from `coreModels`: plan how the existing Single Types and Components are used and filled before any Content Type. Inspect the live schema (`get_full_schema`) and field options (`list_field_types`), pick one of the recommended design presets, then persist the full architecture + designSpec via `save_build_plan`.",
  },
  start_website_build: {
    phase: "plan_and_design",
    nextRequiredTools: ["get_design_presets", "get_full_schema", "save_build_plan"],
    instruction: "Choose a curated design preset, inspect existing schema, and save your build blueprint via `save_build_plan`.",
  },
  save_build_plan: {
    phase: "schema_analysis",
    nextRequiredTools: ["get_full_schema", "list_field_types", "plan_schema_migration"],
    instruction:
      "Analyze the existing Single Types and Components first and fill `site-settings`, app settings and `homepage` with `update_single_type_content`. Then call `plan_schema_migration` before modifying existing models and create only the Content Types still missing.",
  },
  get_full_schema: {
    phase: "schema_analysis",
    nextRequiredTools: ["list_field_types", "plan_schema_migration", "get_starter_template"],
    instruction:
      "Map every planned route and section to exact model/field slugs. If schema changes are needed, dry-run with `plan_schema_migration`; otherwise proceed to media/content and `get_starter_template`.",
  },
  create_content_type: {
    phase: "content_and_media",
    nextRequiredTools: ["import_media_from_url", "seed_sample_content", "update_single_type_content"],
    instruction:
      "Once all required Content Types/Single Types exist, import real photography via `import_media_from_url`, sync `site-settings`, and seed realistic content with `seed_sample_content(mediaIds: [...])`.",
  },
  seed_sample_content: {
    phase: "starter_and_sandbox",
    nextRequiredTools: ["get_starter_template", "start_preview", "list_preview_files"],
    instruction:
      "Content is seeded. Read `get_starter_template` (respecting locked bridge files), launch Sandbox with `start_preview`, and customize the Next.js 16 + shadcn/ui frontend.",
  },
  start_preview: {
    phase: "starter_and_sandbox",
    nextRequiredTools: ["list_preview_files", "run_preview_command", "apply_preview_changes"],
    instruction:
      "Inspect Sandbox files (`list_preview_files`), add needed shadcn/ui components via `run_preview_command({ action: 'shadcn_add', components: [...] })`, and apply your Next.js UI & data-fetching changes with `apply_preview_changes`.",
  },
  apply_preview_changes: {
    phase: "qa_and_release",
    nextRequiredTools: ["verify_preview_build", "audit_website_quality"],
    instruction:
      "Run `verify_preview_build` (ensure `visualClean: true`) and `audit_website_quality` (target Grade A/B). Fix any blockers before saving.",
  },
  verify_preview_build: {
    phase: "qa_and_release",
    nextRequiredTools: ["audit_website_quality", "save_preview_changes"],
    instruction:
      "If `visualClean` is true, run `audit_website_quality` and then persist source via `save_preview_changes` with `expectedSourceVersion`.",
  },
  audit_website_quality: {
    phase: "qa_and_release",
    nextRequiredTools: ["save_preview_changes", "tag_system_release", "run_release_readiness_check"],
    instruction:
      "Once Grade A/B is achieved, save changes via `save_preview_changes`, tag a semantic release (`tag_system_release`), and run `run_release_readiness_check` before handing off to Infrastructure → Hosting.",
  },
  save_preview_changes: {
    phase: "qa_and_release",
    nextRequiredTools: ["tag_system_release", "run_release_readiness_check"],
    instruction:
      "Tag the saved revision with `tag_system_release` and verify `run_release_readiness_check`. Hand off the Hosting URL to an administrator for production release.",
  },
}

const GLOBAL_TRANSITIONS: Record<string, TransitionSpec> = {
  begin_website_project: {
    phase: "brief_and_catalog",
    nextRequiredTools: ["list_field_types", "get_starter_template", "create_schema_template"],
    instruction:
      "Analyze `coreModels` (default Single Types and Components) and review matching catalog templates. For a new website, call `list_field_types` and `get_starter_template`, then create a draft Schema Template (`create_schema_template` with `published: false`, no `schema`) or inspect an existing one with `get_schema_template(includeDemoSchema: true)`.",
  },
  create_schema_template: {
    phase: "demo_schema_setup",
    nextRequiredTools: ["get_schema_template", "list_field_types", "update_schema_template"],
    instruction:
      "Inspect the demo schema via `get_schema_template(includeDemoSchema: true)`, fill `site-settings`, app settings and `homepage` with `update_demo_single_type_entry`, then add the Content Types still missing with `update_schema_template(add, expectedVersion)`.",
  },
  get_schema_template: {
    phase: "demo_content_and_media",
    nextRequiredTools: ["import_demo_media_from_url", "update_demo_single_type_entry", "seed_demo_sample_content"],
    instruction:
      "Import real licensed imagery via `import_demo_media_from_url`, sync chosen preset colors into `site-settings`, and populate realistic demo content via `seed_demo_sample_content(mediaIds: [...])`.",
  },
  seed_demo_sample_content: {
    phase: "starter_and_sandbox",
    nextRequiredTools: ["verify_demo_sample_batch", "create_website_template", "start_website_template_preview"],
    instruction:
      "Verify the seeded demo batch (`verify_demo_sample_batch`), then create or open the Website Template (`create_website_template` with `starter: true` & `dryRun: true` first) and start Sandbox via `start_website_template_preview`.",
  },
  create_website_template: {
    phase: "starter_and_sandbox",
    nextRequiredTools: ["start_website_template_preview", "list_preview_files"],
    instruction:
      "Launch the Sandbox preview with `start_website_template_preview` to build and verify the bespoke Next.js 16 + shadcn/ui template pages.",
  },
  start_website_template_preview: {
    phase: "starter_and_sandbox",
    nextRequiredTools: ["list_preview_files", "run_preview_command", "apply_preview_changes"],
    instruction:
      "Inspect Sandbox files (`list_preview_files`), install needed shadcn/ui components via `run_preview_command({ action: 'shadcn_add', components: [...] })`, and apply your template changes via `apply_preview_changes`.",
  },
  apply_preview_changes: {
    phase: "qa_and_save",
    nextRequiredTools: ["verify_preview_build", "audit_website_quality"],
    instruction:
      "Run `verify_preview_build` (ensure `visualClean: true`) and `audit_website_quality` (target Grade A/B) before saving the template version.",
  },
  verify_preview_build: {
    phase: "qa_and_save",
    nextRequiredTools: ["audit_website_quality", "save_preview_changes"],
    instruction:
      "If `visualClean` is true, run `audit_website_quality` and save the reviewed template via `save_preview_changes` with `expectedSourceVersion`.",
  },
  audit_website_quality: {
    phase: "qa_and_save",
    nextRequiredTools: ["save_preview_changes", "get_website_template_preview"],
    instruction:
      "Once Grade A/B is reached, persist the template with `save_preview_changes` and report `accessUrl` / `previewUrl` from `get_website_template_preview`.",
  },
  save_preview_changes: {
    phase: "qa_and_save",
    nextRequiredTools: ["get_website_template_preview", "get_project_status"],
    instruction:
      "Fetch the final preview links via `get_website_template_preview` and report completion. Only set `published: true` when explicitly requested by the user.",
  },
}

export function buildWorkflowEnvelope(scope: WorkflowScope, toolName: string): WorkflowEnvelope | null {
  const table = scope === "global" ? GLOBAL_TRANSITIONS : WORKSPACE_TRANSITIONS
  const transition = table[toolName]
  if (!transition) return null
  return {
    scope,
    phase: transition.phase,
    completedAction: toolName,
    nextRequiredTools: transition.nextRequiredTools,
    instruction: transition.instruction,
    skillRules: EMBEDDED_SKILL_RULES[scope].slice(0, 3),
  }
}

/**
 * Non-breakingly appends a compact `_workflow` guidance block as a second text content item
 * on successful responses for key workflow tools. Leaves `content[0].text` and
 * `structuredContent` untouched so strict `outputSchema` validators and JSON parsers never break.
 */
export function attachWorkflowEnvelope<T>(result: T, scope: WorkflowScope, toolName: string): T {
  if (!result || typeof result !== "object") return result
  const res = result as { isError?: boolean; content?: Array<{ type: string; text?: string }> }
  if (res.isError || !Array.isArray(res.content)) return result
  // `begin_website_project` already embeds the full workflow payload directly in its response.
  if (toolName === "begin_website_project") return result

  const envelope = buildWorkflowEnvelope(scope, toolName)
  if (!envelope) return result

  return {
    ...result,
    content: [
      ...res.content,
      {
        type: "text" as const,
        text: JSON.stringify({ _workflow: envelope }),
      },
    ],
  }
}
