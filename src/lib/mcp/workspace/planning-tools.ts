// Workspace MCP — Planning, Starter/Catalog Discovery, Infrastructure Status,
// Schema Migration Safety, Member RBAC Introspection & Release Readiness Gate.
import { auditDependencies, type SourceFile } from "@/lib/infrastructure/dependency-audit"
import { coreSchemaOutline } from "@/lib/mcp/global/schema-parts"
import { requiredSingleTypes, unfilledMainSingleTypes } from "@/lib/mcp/main-single-types"
import { z } from "zod"
import { db, getTenantDb, getOwnerMasterInfra } from "@/lib/database"
import {
  loadStarterSnapshot,
  readStarterLock,
  workspaceLockKey,
  classifyStarterFileZone,
} from "@/lib/infrastructure/starter-template"
import { activeSchema, compareSchema } from "@/lib/infrastructure/site-schema-contract"
import { getLatestDeploymentSource } from "@/lib/infrastructure/mcp-deployment-source"
import { getTenantCustomEnvVarList, resolveApiOrigin } from "@/lib/infrastructure/frontend-env"
import { listDesignPresets, getDesignPreset } from "@/lib/mcp/design-presets"
import { EMBEDDED_SKILL_RULES, WORKFLOW_PHASES, buildWorkflowEnvelope } from "@/lib/mcp/workflow-orchestrator"
import { WORKSPACE_MCP_VERSION } from "@/lib/mcp/workspace-guidance"
import { auditWebsiteQuality, type AuditSourceFile, type AuditMediaCoverage } from "@/lib/infrastructure/website-quality-audit"
import { reportable } from "@/lib/infrastructure/mcp-preview"
import { authContext, hasScope, permissionDenied, UNAUTHORIZED, type McpServer } from "./context"

const BuildPlanSchema = z.object({
  systemGoal: z.string().min(1).max(1000).describe("Primary goal of the website/system being built or upgraded."),
  targetUsers: z.array(z.string()).default([]).describe("Target audience or user personas (e.g. 'visitors', 'logged-in customers', 'editors')."),
  targetVersion: z.string().max(40).optional().describe("Target semantic version, e.g. '1.0.0' or '1.1.0'."),
  sitemap: z
    .array(
      z.object({
        route: z.string().describe("Route path, e.g. '/', '/articles/[slug]', '/portal'"),
        purpose: z.string().describe("What this route renders or enables."),
        access: z.enum(["public", "member_authenticated", "admin_only"]).default("public"),
        models: z.array(z.string()).default([]).describe("Content Type or Single Type slugs backing this route."),
      })
    )
    .default([]),
  schemaPlan: z
    .object({
      keepDefault: z.array(z.string()).default([]),
      addOrUpdateContentTypes: z.array(z.string()).default([]),
      addOrUpdateSingleTypes: z.array(z.string()).default([]),
      addOrUpdateComponents: z.array(z.string()).default([]),
      relations: z.array(z.string()).default([]),
    })
    .optional(),
  designSpec: z
    .object({
      presetId: z.string().max(80).optional().describe("Preset ID from get_design_presets, e.g. 'corporate-editorial' or 'artisan-fnb'."),
      fontDisplay: z.string().max(80).optional().describe("Display font family loaded via next/font, e.g. 'Plus Jakarta Sans'."),
      fontBody: z.string().max(80).optional().describe("Body font family loaded via next/font, e.g. 'Inter'."),
      primaryHex: z.string().max(20).optional().describe("Primary brand hex color synced to site-settings."),
      layoutStyle: z.string().max(120).optional().describe("High-level visual direction, e.g. 'editorial split hero + bento services'."),
      homepageSections: z.array(z.string().max(160)).max(12).default([]).describe("Ordered homepage section plan (aim for 5-7 distinct sections)."),
    })
    .optional()
    .describe("Explicit design system & visual direction chosen from get_design_presets before scaffolding UI."),
  integrations: z.array(z.string()).default([]).describe("External APIs or env var names required (e.g. 'MIDTRANS_SERVER_KEY')."),
  acceptanceCriteria: z.array(z.string()).default([]).describe("Verifiable criteria required before release."),
  notes: z.string().max(2000).optional(),
})

const ProposedFieldSchema = z.object({
  slug: z.string().min(1),
  type: z.string().min(1),
  required: z.boolean().optional(),
  relationSlug: z.string().nullable().optional(),
})

const ProposedModelSchema = z.object({
  slug: z.string().min(1),
  action: z.enum(["upsert", "delete"]).default("upsert"),
  fields: z.array(ProposedFieldSchema).optional(),
})

export function registerPlanningTools(server: McpServer) {
  // ── begin_website_project ────────────────────────────────────────────────
  server.registerTool(
    "begin_website_project",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      title: "Begin Website Project (Recommended Entrypoint)",
      description:
        "Recommended entrypoint whenever the user asks to build, create, redesign, or upgrade this workspace's website. In a single call it initializes/resumes a build run, summarizes the workspace's live schema, matches curated OKLCH Light/Dark design presets, embeds the SaCMS Agent Skill rules, and returns the exact server-driven next steps.",
      inputSchema: {
        brief: z.string().min(3).max(2000).describe("User's prompt or website brief (e.g. 'buatkan website klinik gigi modern lengkap dengan jadwal dokter dan artikel')."),
        intent: z.enum(["create", "update"]).default("create").describe("Whether building a new website or upgrading an existing one."),
        industryHint: z.string().max(80).optional().describe("Optional industry/mood keyword for preset matching (e.g. 'clinic', 'coffee', 'corporate', 'saas')."),
        targetVersion: z.string().max(40).optional().describe("Optional target semantic version, e.g. '1.0.0' or '1.1.0'."),
      },
      outputSchema: {
        scope: z.literal("workspace"),
        runId: z.string(),
        intent: z.enum(["create", "update"]),
        tenantSlug: z.string(),
        brief: z.string(),
        schemaSummary: z.object({
          contentTypes: z.array(z.string()),
          singleTypes: z.array(z.string()),
          components: z.array(z.string()),
        }),
        coreModels: z.object({
          singleTypes: z.array(z.object({ slug: z.string(), fields: z.array(z.string()) })),
          components: z.array(z.object({ slug: z.string(), fields: z.array(z.string()) })),
          otherComponents: z.array(z.string()),
          unfilled: z.array(z.string()),
        }),
        recommendedPresets: z.array(z.object({ id: z.string(), name: z.string(), category: z.string(), summary: z.string() })),
        embeddedSkillRules: z.array(z.string()),
        phases: z.array(z.object({ id: z.string(), title: z.string(), tools: z.array(z.string()), goal: z.string() })),
        workflow: z.object({
          scope: z.literal("workspace"),
          phase: z.string(),
          completedAction: z.string(),
          nextRequiredTools: z.array(z.string()),
          instruction: z.string(),
          skillRules: z.array(z.string()),
        }),
      },
    },
    async ({ brief, intent, industryHint, targetVersion }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "write")) return permissionDenied("write")

      const tenantDb = await getTenantDb(auth.tenantSlug)
      const [existingSource, contentTypes, singleTypes, components] = await Promise.all([
        getLatestDeploymentSource(auth.tenantId).catch(() => null),
        tenantDb.contentType.findMany({
          where: {
            draftTemplateId: null,
            OR: [
              { tenantId: auth.tenantId },
              { tenantId: null, tenants: { some: { tenantId: auth.tenantId, enabled: true } } },
            ],
          },
          select: { slug: true },
          take: 50,
        }),
        tenantDb.singleType.findMany({
          where: {
            draftTemplateId: null,
            OR: [
              { tenantId: auth.tenantId },
              { tenantId: null, tenants: { some: { tenantId: auth.tenantId, enabled: true } } },
            ],
          },
          select: { slug: true, schemaFields: { select: { slug: true, type: true, options: true }, orderBy: { order: "asc" } } },
          take: 50,
        }),
        tenantDb.component.findMany({
          where: {
            draftTemplateId: null,
            OR: [{ tenantId: auth.tenantId }, { tenantId: null }],
          },
          select: { slug: true, schemaFields: { select: { slug: true, type: true, options: true }, orderBy: { order: "asc" } } },
          take: 500,
        }),
      ])

      const resolvedIntent: "create" | "update" = existingSource ? "update" : intent
      const run = await db.mcpBuildRun.create({
        data: {
          tenantId: auth.tenantId,
          intent: resolvedIntent,
          stage: "discover",
          plan: {
            systemGoal: brief,
            ...(targetVersion ? { targetVersion } : {}),
            startedVia: "begin_website_project",
            savedAt: new Date().toISOString(),
            mcpVersion: WORKSPACE_MCP_VERSION,
          },
        },
      })

      const matchedPresets = listDesignPresets(industryHint || brief.slice(0, 80)).slice(0, 3)
      const recommendedPresets = (matchedPresets.length > 0 ? matchedPresets : listDesignPresets().slice(0, 3)).map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        summary: p.mood,
      }))

      const workflow = buildWorkflowEnvelope("workspace", "begin_website_project")!
      const unfilled = requiredSingleTypes(await unfilledMainSingleTypes(tenantDb, auth.tenantId), brief)
      const structured = {
        scope: "workspace" as const,
        runId: run.id,
        intent: resolvedIntent,
        tenantSlug: auth.tenantSlug,
        brief,
        schemaSummary: {
          contentTypes: [...new Set(contentTypes.map((c) => c.slug))],
          singleTypes: [...new Set(singleTypes.map((s) => s.slug))],
          components: [...new Set(components.map((c) => c.slug))],
        },
        coreModels: {
          ...coreSchemaOutline(
            singleTypes.map((s: any) => ({ slug: s.slug, fields: s.schemaFields })),
            components.map((c: any) => ({ slug: c.slug, fields: c.schemaFields })),
          ),
          unfilled,
        },
        recommendedPresets,
        embeddedSkillRules: EMBEDDED_SKILL_RULES.workspace,
        phases: WORKFLOW_PHASES.workspace,
        workflow: { ...workflow, scope: "workspace" as const },
      }

      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── get_design_presets ───────────────────────────────────────────────────
  server.registerTool(
    "get_design_presets",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Get Curated Design System Presets",
      description:
        "Return curated, WCAG-tested OKLCH Light/Dark design system presets (typography pairs via next/font, CSS tokens for globals.css, hex values for site-settings, homepage section rhythm, and anti-patterns) matched to a website's industry or mood. Call this BEFORE scaffolding UI and save the chosen direction in save_build_plan.designSpec.",
      inputSchema: {
        presetId: z.string().max(80).optional().describe("Fetch one exact preset by ID, e.g. 'corporate-editorial', 'modern-saas', 'artisan-fnb', 'healthcare-trust'."),
        query: z.string().max(100).optional().describe("Filter presets by industry, category, or mood (e.g. 'coffee', 'clinic', 'news', 'hotel', 'saas')."),
      },
      outputSchema: {
        total: z.number(),
        presets: z.array(z.record(z.string(), z.any())),
      },
    },
    async ({ presetId, query }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const exact = presetId ? getDesignPreset(presetId) : null
      const presets = exact ? [exact] : listDesignPresets(query)
      const structured = { total: presets.length, presets }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── save_build_plan ──────────────────────────────────────────────────────
  server.registerTool(
    "save_build_plan",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Save System Architecture Blueprint",
      description:
        "Persist a structured architecture plan (goal, sitemap, access model, schema evolution plan, integrations, acceptance criteria) onto the current build run so it survives across chat turns and IDEs.",
      inputSchema: {
        runId: z.string().optional().describe("Existing build runId from start_website_build. Uses latest active run or creates one if omitted."),
        plan: BuildPlanSchema,
      },
      outputSchema: {
        runId: z.string(),
        stage: z.string(),
        savedAt: z.string(),
        plan: z.record(z.string(), z.any()),
      },
    },
    async ({ runId, plan }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "write")) return permissionDenied("write")

      let run = runId
        ? await db.mcpBuildRun.findFirst({ where: { id: runId, tenantId: auth.tenantId } })
        : await db.mcpBuildRun.findFirst({
            where: { tenantId: auth.tenantId },
            orderBy: { createdAt: "desc" },
          })

      if (!run) {
        const existingSource = await getLatestDeploymentSource(auth.tenantId)
        run = await db.mcpBuildRun.create({
          data: {
            tenantId: auth.tenantId,
            intent: existingSource ? "update" : "create",
            stage: "discover",
            plan: plan as object,
          },
        })
      } else {
        run = await db.mcpBuildRun.update({
          where: { id: run.id },
          data: { plan: plan as object },
        })
      }

      const structured = {
        runId: run.id,
        stage: run.stage,
        savedAt: run.updatedAt.toISOString(),
        plan,
      }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── get_build_plan ───────────────────────────────────────────────────────
  server.registerTool(
    "get_build_plan",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Get Saved System Blueprint",
      description: "Read the persisted architecture plan for a specific build run or the workspace's latest run.",
      inputSchema: {
        runId: z.string().optional().describe("Optional build runId; defaults to the most recent run."),
      },
      outputSchema: {
        runId: z.string().nullable(),
        stage: z.string().nullable(),
        plan: z.record(z.string(), z.any()).nullable(),
        updatedAt: z.string().nullable(),
      },
    },
    async ({ runId }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const run = runId
        ? await db.mcpBuildRun.findFirst({ where: { id: runId, tenantId: auth.tenantId } })
        : await db.mcpBuildRun.findFirst({ where: { tenantId: auth.tenantId }, orderBy: { createdAt: "desc" } })

      const structured = {
        runId: run?.id ?? null,
        stage: run?.stage ?? null,
        plan: (run?.plan as Record<string, unknown> | null) ?? null,
        updatedAt: run?.updatedAt.toISOString() ?? null,
      }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── get_starter_template ─────────────────────────────────────────────────
  server.registerTool(
    "get_starter_template",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      title: "Inspect Official SaCMS Starter Template",
      description:
        "Inspect the official SaCMS starter repository (commit SHA, base schema, file list, and locked/mergeable/open extension zones) before building or planning an upgrade.",
      inputSchema: {
        includeFiles: z.boolean().default(false).describe("Include full file contents (false returns compact manifest + zones only)."),
      },
      outputSchema: {
        repo: z.string(),
        commit: z.string(),
        fileCount: z.number(),
        schema: z.record(z.string(), z.any()),
        manifest: z.array(z.object({ path: z.string(), zone: z.enum(["locked", "mergeable", "open"]), encoding: z.enum(["utf-8", "base64"]) })),
        files: z.array(z.object({ path: z.string(), content: z.string(), encoding: z.enum(["utf-8", "base64"]) })).optional(),
      },
    },
    async ({ includeFiles }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      try {
        const snapshot = await loadStarterSnapshot()
        const structured = {
          repo: snapshot.repo,
          commit: snapshot.commit,
          fileCount: snapshot.files.length,
          schema: snapshot.schema as unknown as Record<string, unknown>,
          manifest: snapshot.files.map((f) => ({
            path: f.path,
            zone: classifyStarterFileZone(f.path),
            encoding: f.encoding,
          })),
          ...(includeFiles ? { files: snapshot.files } : {}),
        }
        return {
          structuredContent: structured,
          content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal memuat starter template."
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "STARTER_UNAVAILABLE", message: msg },
          content: [{ type: "text" as const, text: `❌ ${msg}` }],
        }
      }
    }
  )

  // ── list_catalog_templates ───────────────────────────────────────────────
  server.registerTool(
    "list_catalog_templates",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Browse Published Website Templates",
      description:
        "Browse published Website Templates in the SaCMS catalog (including the official starter) so you can pick the best starting base before calling apply_website_template.",
      inputSchema: {
        category: z.string().max(80).optional().describe("Optional category filter (case-insensitive)."),
        search: z.string().max(100).optional().describe("Optional search on template name or description."),
        limit: z.number().int().min(1).max(50).default(20),
      },
      outputSchema: {
        templates: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            slug: z.string(),
            icon: z.string(),
            description: z.string().nullable(),
            category: z.string().nullable(),
            demoUrl: z.string().nullable(),
            isFree: z.boolean(),
            price: z.number().nullable().describe("IDR. null = not sold separately: only Enterprise workspaces may apply it, free of charge."),
            schemaSummary: z.object({
              contentTypes: z.array(z.string()),
              singleTypes: z.array(z.string()),
              components: z.array(z.string()),
            }),
          })
        ),
        total: z.number(),
      },
    },
    async ({ category, search, limit }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const rows = await db.websiteTemplate.findMany({
        where: {
          published: true,
          deletedAt: null,
          ...(search?.trim()
            ? {
                OR: [
                  { name: { contains: search.trim(), mode: "insensitive" } },
                  { description: { contains: search.trim(), mode: "insensitive" } },
                  { slug: { contains: search.trim(), mode: "insensitive" } },
                ],
              }
            : {}),
          ...(category?.trim()
            ? { schemaTemplate: { category: { contains: category.trim(), mode: "insensitive" } } }
            : {}),
        },
        include: { schemaTemplate: { select: { category: true, schema: true } } },
        orderBy: [{ price: "asc" }, { createdAt: "desc" }],
        take: limit,
      })

      const templates = rows.map((t) => {
        const s = (t.schemaTemplate?.schema as {
          contentTypes?: Array<{ slug: string }>
          singleTypes?: Array<{ slug: string }>
          components?: Array<{ slug: string }>
        } | null) ?? {}
        return {
          id: t.id,
          name: t.name,
          slug: t.slug,
          icon: t.icon,
          description: t.description,
          category: t.schemaTemplate?.category ?? null,
          demoUrl: t.demoUrl,
          isFree: t.price === 0,
          price: t.price,
          schemaSummary: {
            contentTypes: (s.contentTypes ?? []).map((m) => m.slug),
            singleTypes: (s.singleTypes ?? []).map((m) => m.slug),
            components: (s.components ?? []).map((m) => m.slug),
          },
        }
      })

      const structured = { templates, total: templates.length }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── get_infrastructure_status ────────────────────────────────────────────
  server.registerTool(
    "get_infrastructure_status",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Get Workspace Infrastructure Status",
      description:
        "Inspect non-sensitive workspace infrastructure readiness: database mode (shared vs BYODB VPS), storage mode (platform vs BYOS MinIO), hosting plan status, custom domain, configured env var names, starter lock, and active release version.",
      inputSchema: {},
      outputSchema: {
        tenantSlug: z.string(),
        plan: z.string(),
        hostingPlanPaid: z.boolean(),
        databaseMode: z.enum(["shared_pool", "dedicated_byodb"]),
        storageMode: z.enum(["platform_minio", "dedicated_byos"]),
        liveUrl: z.string().nullable(),
        customDomain: z.string().nullable(),
        customDomainStatus: z.string().nullable(),
        configuredEnvKeys: z.array(z.string()),
        starterLock: z.object({ repo: z.string(), commit: z.string(), lockedFileCount: z.number() }).nullable(),
        latestReleaseVersion: z.string().nullable(),
        mcpVersion: z.string(),
        activeProfile: z.string(),
        canManageEnv: z.boolean(),
        grantedScopes: z.array(z.string()),
      },
    },
    async () => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const [tenant, ownerInfra, envList, lock, latestRelease] = await Promise.all([
        db.tenant.findUnique({
          where: { id: auth.tenantId },
          select: {
            plan: true,
            databaseUrl: true,
            storageConfig: true,
            vercelDeploymentUrl: true,
            customDomain: true,
            customDomainStatus: true,
          },
        }),
        getOwnerMasterInfra(auth.tenantId),
        getTenantCustomEnvVarList(auth.tenantId),
        readStarterLock(workspaceLockKey(auth.tenantId)),
        db.workspaceRelease.findFirst({
          where: { tenantId: auth.tenantId },
          orderBy: { createdAt: "desc" },
          select: { version: true },
        }),
      ])

      const hasDedicatedDb = Boolean(tenant?.databaseUrl || ownerInfra.databaseUrl)
      const hasDedicatedStorage = Boolean(tenant?.storageConfig || ownerInfra.storageConfig)

      const structured = {
        tenantSlug: auth.tenantSlug,
        plan: tenant?.plan ?? auth.plan,
        hostingPlanPaid: auth.isHostingPlanPaid,
        databaseMode: (hasDedicatedDb ? "dedicated_byodb" : "shared_pool") as "shared_pool" | "dedicated_byodb",
        storageMode: (hasDedicatedStorage ? "dedicated_byos" : "platform_minio") as "platform_minio" | "dedicated_byos",
        liveUrl: tenant?.vercelDeploymentUrl ?? null,
        customDomain: tenant?.customDomain ?? null,
        customDomainStatus: tenant?.customDomainStatus ?? null,
        configuredEnvKeys: envList.map((e) => e.key),
        starterLock: lock
          ? { repo: lock.repo, commit: lock.commit, lockedFileCount: Object.keys(lock.files).length }
          : null,
        latestReleaseVersion: latestRelease?.version ?? null,
        mcpVersion: WORKSPACE_MCP_VERSION,
        activeProfile: auth.profile ?? "full",
        canManageEnv: hasScope(auth, "env"),
        grantedScopes: auth.permissions,
      }

      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── plan_schema_migration ────────────────────────────────────────────────
  server.registerTool(
    "plan_schema_migration",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Dry-Run Schema Migration & Breaking Change Check",
      description:
        "Analyze proposed Content Type, Single Type, or Component changes against the live workspace database and active frontend contract BEFORE mutating the schema. Flags safe additions, warnings (new required fields on populated models), and breaking changes (field type change, field removal, broken relations).",
      inputSchema: {
        contentTypes: z.array(ProposedModelSchema).default([]),
        singleTypes: z.array(ProposedModelSchema).default([]),
        components: z.array(ProposedModelSchema).default([]),
      },
      outputSchema: {
        safe: z.boolean(),
        summary: z.string(),
        safeChanges: z.array(z.string()),
        warnings: z.array(z.string()),
        breakingChanges: z.array(z.string()),
      },
    },
    async ({ contentTypes, singleTypes, components }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const tenantDb = await getTenantDb(auth.tenantSlug)
      const [currentSchema, existingCTs, latestSource] = await Promise.all([
        activeSchema(auth.tenantId, auth.tenantSlug),
        tenantDb.contentType.findMany({
          where: { tenantId: auth.tenantId, draftTemplateId: null },
          select: { id: true, slug: true, _count: { select: { entries: true } } },
        }),
        getLatestDeploymentSource(auth.tenantId),
      ])

      const entryCountBySlug = new Map(existingCTs.map((c) => [c.slug, c._count.entries]))
      const safeChanges: string[] = []
      const warnings: string[] = []
      const breakingChanges: string[] = []

      const groups: Array<{
        kind: "contentTypes" | "singleTypes" | "components"
        proposed: z.infer<typeof ProposedModelSchema>[]
      }> = [
        { kind: "contentTypes", proposed: contentTypes },
        { kind: "singleTypes", proposed: singleTypes },
        { kind: "components", proposed: components },
      ]

      // Build simulated post-migration schema to check frontend contract compatibility
      const simulated = currentSchema.map((m) => ({
        kind: m.kind,
        slug: m.slug,
        fields: [...m.fields],
      }))

      for (const { kind, proposed } of groups) {
        for (const item of proposed) {
          const idx = simulated.findIndex((m) => m.kind === kind && m.slug === item.slug)
          const existing = idx >= 0 ? simulated[idx] : undefined
          const entriesCount = kind === "contentTypes" ? (entryCountBySlug.get(item.slug) ?? 0) : 0

          if (item.action === "delete") {
            if (!existing) {
              warnings.push(`${kind}/${item.slug}: tidak ditemukan (skip delete).`)
            } else {
              if (entriesCount > 0) {
                breakingChanges.push(
                  `BREAKING: Menghapus ${kind}/${item.slug} akan menghilangkan akses ke ${entriesCount} entri data existing.`
                )
              } else {
                warnings.push(`Hapus ${kind}/${item.slug} (0 entri data).`)
              }
              // Check if any other model has a relation pointing to this slug
              if (kind === "contentTypes") {
                for (const other of currentSchema) {
                  if (other.slug === item.slug) continue
                  if (other.fields.some((f) => f.relationSlug === item.slug)) {
                    breakingChanges.push(
                      `BREAKING: ${other.kind}/${other.slug} memiliki relasi ke '${item.slug}' yang akan dihapus.`
                    )
                  }
                }
              }
              simulated.splice(idx, 1)
            }
            continue
          }

          if (!existing) {
            safeChanges.push(`Tambah model baru: ${kind}/${item.slug} (${item.fields?.length ?? 0} field).`)
            simulated.push({
              kind,
              slug: item.slug,
              fields: (item.fields ?? []).map((f) => ({
                slug: f.slug,
                type: f.type,
                required: Boolean(f.required),
                relationSlug: f.relationSlug ?? null,
              })),
            })
            continue
          }

          if (!item.fields) {
            safeChanges.push(`Update metadata ${kind}/${item.slug} (tanpa perubahan field).`)
            continue
          }

          const nextBySlug = new Map(item.fields.map((f) => [f.slug, f]))
          const oldBySlug = new Map(existing.fields.map((f) => [f.slug, f]))

          for (const [slug, oldField] of oldBySlug) {
            const nextField = nextBySlug.get(slug)
            if (!nextField) {
              if (entriesCount > 0) {
                breakingChanges.push(
                  `BREAKING: Field '${slug}' pada ${kind}/${item.slug} dihapus padahal ada ${entriesCount} entri existing.`
                )
              } else {
                warnings.push(`Field '${slug}' pada ${kind}/${item.slug} dihapus (0 entri existing).`)
              }
            } else if (nextField.type !== oldField.type) {
              breakingChanges.push(
                `BREAKING: Tipe field '${slug}' pada ${kind}/${item.slug} berubah dari '${oldField.type}' ke '${nextField.type}'.`
              )
            } else if (oldField.relationSlug && nextField.relationSlug && oldField.relationSlug !== nextField.relationSlug) {
              breakingChanges.push(
                `BREAKING: Target relasi '${slug}' pada ${kind}/${item.slug} berubah dari '${oldField.relationSlug}' ke '${nextField.relationSlug}'.`
              )
            }
          }

          for (const [slug, nextField] of nextBySlug) {
            if (!oldBySlug.has(slug)) {
              if (nextField.required && entriesCount > 0) {
                warnings.push(
                  `Field baru wajib '${slug}' pada ${kind}/${item.slug} ditambahkan saat sudah ada ${entriesCount} entri — pastikan backfill nilai default.`
                )
              } else {
                safeChanges.push(`Tambah field '${slug}' (${nextField.type}) pada ${kind}/${item.slug}.`)
              }
            }
          }

          simulated[idx] = {
            kind,
            slug: item.slug,
            fields: item.fields.map((f) => ({
              slug: f.slug,
              type: f.type,
              required: Boolean(f.required),
              relationSlug: f.relationSlug ?? null,
            })),
          }
        }
      }

      // Cross-check simulated schema against active deployed frontend contract
      if (latestSource?.schemaSnapshot) {
        const contractCheck = compareSchema(latestSource.schemaSnapshot, simulated)
        if (contractCheck.status === "schema_changed" && contractCheck.issues) {
          for (const issue of contractCheck.issues) {
            breakingChanges.push(`FRONTEND CONTRACT: ${issue}`)
          }
        }
      }

      const safe = breakingChanges.length === 0
      const summary = safe
        ? `Migrasi aman: ${safeChanges.length} perubahan aman, ${warnings.length} peringatan, 0 breaking change.`
        : `Ditemukan ${breakingChanges.length} breaking change yang berpotensi merusak data atau frontend aktif.`

      const structured = { safe, summary, safeChanges, warnings, breakingChanges }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── inspect_member_roles ─────────────────────────────────────────────────
  server.registerTool(
    "inspect_member_roles",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Inspect End-User Member Roles & Permissions",
      description:
        "Inspect this workspace's end-user Member Roles (e.g. public, authenticated, custom roles) and their Content Type permission matrix (without exposing member PII) so frontend auth and server-side routes match real RBAC rules.",
      inputSchema: {},
      outputSchema: {
        allowMemberRegistration: z.boolean(),
        requireMemberEmailVerification: z.boolean(),
        roles: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            slug: z.string(),
            description: z.string().nullable(),
            isSystem: z.boolean(),
            permissions: z.array(
              z.object({
                contentTypeSlug: z.string(),
                action: z.string(),
                granted: z.boolean(),
              })
            ),
          })
        ),
      },
    },
    async () => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const [tenant, tenantDb] = await Promise.all([
        db.tenant.findUnique({
          where: { id: auth.tenantId },
          select: { allowMemberRegistration: true, requireMemberEmailVerification: true },
        }),
        getTenantDb(auth.tenantSlug),
      ])

      const roles = await tenantDb.memberRole.findMany({
        where: { tenantId: auth.tenantId },
        include: { permissions: true },
        orderBy: [{ isSystem: "desc" }, { name: "asc" }],
      })

      const structured = {
        allowMemberRegistration: Boolean(tenant?.allowMemberRegistration),
        requireMemberEmailVerification: Boolean(tenant?.requireMemberEmailVerification),
        roles: roles.map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          description: r.description,
          isSystem: r.isSystem,
          permissions: r.permissions.map((p) => ({
            contentTypeSlug: p.contentTypeSlug,
            action: p.action,
            granted: p.granted,
          })),
        })),
      }

      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── run_release_readiness_check ──────────────────────────────────────────
  server.registerTool(
    "run_release_readiness_check",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Run Pre-Production Release Readiness Gate",
      description:
        "Comprehensive pre-production audit checking schema contract compatibility, required environment variables from .env.example, vulnerable npm packages (a critical advisory blocks), client-bundle secret leaks, richText sanitization, site-settings branding, and hosting plan status before handing off to an admin for Deploy Production.",
      inputSchema: {
        sourceRevision: z.string().optional().describe("Optional saved sourceRevision ID to inspect; defaults to the latest saved revision."),
      },
      outputSchema: {
        ready: z.boolean(),
        score: z.number(),
        sourceRevision: z.string().nullable(),
        hostingUrl: z.string(),
        blockers: z.array(z.string()),
        warnings: z.array(z.string()),
        checks: z.array(
          z.object({
            name: z.string(),
            status: z.enum(["pass", "warn", "fail"]),
            detail: z.string(),
          })
        ),
      },
    },
    async ({ sourceRevision }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const hostingUrl = `${resolveApiOrigin()}/dashboard/${encodeURIComponent(auth.tenantSlug)}/infrastructure?tab=hosting`
      const checks: Array<{ name: string; status: "pass" | "warn" | "fail"; detail: string }> = []
      const blockers: string[] = []
      const warnings: string[] = []

      const [snapshot, currentSchema, envList, tenantDb] = await Promise.all([
        sourceRevision
          ? db.mcpDeploymentSource.findFirst({ where: { id: sourceRevision, tenantId: auth.tenantId } })
          : getLatestDeploymentSource(auth.tenantId),
        activeSchema(auth.tenantId, auth.tenantSlug),
        getTenantCustomEnvVarList(auth.tenantId),
        getTenantDb(auth.tenantSlug),
      ])

      // 1. Source revision exists
      if (!snapshot) {
        checks.push({ name: "source_revision", status: "fail", detail: "Belum ada revisi frontend tersimpan. Jalankan save_preview_changes terlebih dahulu." })
        blockers.push("Belum ada source revision tersimpan untuk di-deploy.")
      } else {
        checks.push({ name: "source_revision", status: "pass", detail: `Revisi ${snapshot.id} siap (${Array.isArray(snapshot.files) ? snapshot.files.length : 0} file).` })
      }

      // Vulnerable npm packages: a critical advisory holds the release.
      if (snapshot) {
        const audit = await auditDependencies(Array.isArray(snapshot.files) ? (snapshot.files as SourceFile[]) : [])
        checks.push({ name: "dependency_vulnerabilities", status: audit.status, detail: audit.detail })
        if (audit.status === "fail") blockers.push(audit.detail)
        else if (audit.status === "warn") warnings.push(audit.detail)
      }

      // 2. Schema contract match
      if (snapshot?.schemaSnapshot) {
        const cmp = compareSchema(snapshot.schemaSnapshot, currentSchema)
        if (cmp.status === "matches_snapshot") {
          checks.push({ name: "schema_contract", status: "pass", detail: "Skema workspace cocok 100% dengan kontrak revisi frontend." })
        } else {
          const detail = cmp.issues?.join("; ") || cmp.reason || "Skema berubah sejak revisi disimpan."
          checks.push({ name: "schema_contract", status: "fail", detail })
          blockers.push(`Kontrak skema tidak cocok: ${detail}`)
        }
      } else {
        checks.push({ name: "schema_contract", status: "warn", detail: "Revisi tidak memiliki schemaSnapshot (simpan ulang via save_preview_changes untuk merekam kontrak skema)." })
        warnings.push("Revisi belum menyertakan schemaSnapshot.")
      }

      // 3. Static security & env scan on saved files
      const files = Array.isArray(snapshot?.files)
        ? (snapshot.files as Array<{ name?: string; path?: string; content?: string; encoding?: string }>)
        : []

      const configuredKeys = new Set(envList.map((e) => e.key))
      const envExampleFile = files.find((f) => (f.name ?? f.path) === ".env.example")
      if (envExampleFile?.content) {
        const requiredKeys = envExampleFile.content
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line && !line.startsWith("#") && line.includes("="))
          .map((line) => line.split("=")[0].trim())
          .filter((k) => k && !k.startsWith("NEXT_PUBLIC_") && k !== "SACMS_API_KEY" && k !== "SACMS_API_URL" && k !== "SACMS_TENANT_SLUG")

        const missingKeys = requiredKeys.filter((k) => !configuredKeys.has(k))
        if (missingKeys.length > 0) {
          checks.push({ name: "environment_vars", status: "warn", detail: `Env var dari .env.example belum diset di tab Environment: ${missingKeys.join(", ")}` })
          warnings.push(`Env var belum dikonfigurasi: ${missingKeys.join(", ")}`)
        } else {
          checks.push({ name: "environment_vars", status: "pass", detail: "Seluruh env var tambahan dari .env.example sudah dikonfigurasi." })
        }
      } else {
        checks.push({ name: "environment_vars", status: "pass", detail: `${configuredKeys.size} custom env var terkonfigurasi.` })
      }

      const secIssues: string[] = []
      const richTextWarnings: string[] = []
      for (const f of files) {
        if (f.encoding === "base64" || typeof f.content !== "string") continue
        const p = f.name ?? f.path ?? ""
        if (!/\.(tsx?|jsx?|mjs|cjs)$/.test(p)) continue
        const isClient = /^\s*["']use client["']/.test(f.content)
        if (isClient && /\bprocess\.env\.SACMS_API_KEY\b|\bmcp_[a-f0-9]{20,}\b|\bsacms_[a-f0-9]{20,}\b/.test(f.content)) {
          secIssues.push(`Paparan secret/API key di client component: ${p}`)
        }
        if (/dangerouslySetInnerHTML/.test(f.content) && !/(DOMPurify|sanitize|isomorphic-dompurify|sanitizeHtml)/i.test(f.content)) {
          richTextWarnings.push(`dangerouslySetInnerHTML tanpa sanitizer terdeteksi di ${p}`)
        }
        if (/https?:\/\/localhost:\d+/i.test(f.content) && !p.includes("config")) {
          richTextWarnings.push(`Referensi localhost hardcoded ditemukan di ${p}`)
        }
      }

      if (secIssues.length > 0) {
        checks.push({ name: "security_scan", status: "fail", detail: secIssues.join("; ") })
        blockers.push(...secIssues)
      } else if (richTextWarnings.length > 0) {
        checks.push({ name: "security_scan", status: "warn", detail: richTextWarnings.join("; ") })
        warnings.push(...richTextWarnings)
      } else {
        checks.push({ name: "security_scan", status: "pass", detail: "Tidak ditemukan paparan secret client-side atau raw HTML sink tanpa sanitizer." })
      }

      // 4. Site-settings branding check
      const siteSettings = await tenantDb.singleType.findFirst({
        where: { tenantId: auth.tenantId, slug: "site-settings", draftTemplateId: null },
        include: { tenants: { where: { tenantId: auth.tenantId }, take: 1 } },
      })
      const siteData = siteSettings?.tenants?.[0]?.data
      if (siteData && typeof siteData === "object" && Object.keys(siteData as object).length > 0) {
        checks.push({ name: "site_settings", status: "pass", detail: "Single Type 'site-settings' sudah terisi." })
      } else {
        checks.push({ name: "site_settings", status: "warn", detail: "Single Type 'site-settings' masih kosong — pertimbangkan mengisi brand-name/logo/warna sebelum rilis." })
        warnings.push("Single Type 'site-settings' belum diisi.")
      }

      // 5. UI/UX quality gate check
      const uiAudit = auditWebsiteQuality({
        files: files as AuditSourceFile[],
        siteSettingsPopulated: Boolean(siteData && typeof siteData === "object" && Object.keys(siteData as object).length > 0),
      })
      if (uiAudit.blockers.length > 0) {
        checks.push({ name: "ui_quality", status: "fail", detail: `Grade ${uiAudit.grade} (${uiAudit.score}/100): ${uiAudit.blockers.join("; ")}` })
        blockers.push(...uiAudit.blockers)
      } else if (uiAudit.warnings.length > 0) {
        checks.push({ name: "ui_quality", status: "warn", detail: `Grade ${uiAudit.grade} (${uiAudit.score}/100): ${uiAudit.warnings.slice(0, 3).join("; ")}` })
        warnings.push(...uiAudit.warnings.slice(0, 3))
      } else {
        checks.push({ name: "ui_quality", status: "pass", detail: `Grade ${uiAudit.grade} (${uiAudit.score}/100) — tipografi next/font, token semantik shadcn, SEO, dan UX lulus.` })
      }

      // 6. Hosting plan check
      if (auth.isHostingPlanPaid) {
        checks.push({ name: "hosting_plan", status: "pass", detail: `Plan '${auth.plan}' mendukung Deploy Production.` })
      } else {
        checks.push({ name: "hosting_plan", status: "fail", detail: `Plan '${auth.plan}' belum mendukung Deploy Production. Upgrade di tab Subscriptions.` })
        blockers.push("Workspace memerlukan plan berbayar untuk Deploy Production.")
      }

      const passCount = checks.filter((c) => c.status === "pass").length
      const warnCount = checks.filter((c) => c.status === "warn").length
      const score = Math.round(((passCount + warnCount * 0.5) / checks.length) * 100)
      const ready = blockers.length === 0

      const structured = {
        ready,
        score,
        sourceRevision: snapshot?.id ?? null,
        hostingUrl,
        blockers,
        warnings,
        checks,
      }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── audit_website_quality ────────────────────────────────────────────────
  server.registerTool(
    "audit_website_quality",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Audit Website UI/UX & Engineering Quality",
      description:
        "Run an automated UI/UX & engineering quality gate (Grade A–D, score 0–100) against the active Sandbox preview or latest saved source. Verifies next/font loading, Tailwind + shadcn/ui semantic OKLCH tokens (flagging hardcoded bg-white/text-gray-*), next/image remotePatterns, absence of placeholder copy, SEO/responsive/404/error hygiene, security sanitization, site-settings branding, and real media coverage.",
      inputSchema: {
        source: z.enum(["auto", "preview", "saved"]).default("auto").describe("Inspect active Sandbox preview files ('preview'), latest saved deployment source ('saved'), or prefer active preview with fallback to saved ('auto')."),
        sourceRevision: z.string().optional().describe("Optional saved sourceRevision ID when source is 'saved'."),
      },
      outputSchema: {
        sourceKind: z.enum(["preview", "saved", "none"]),
        passed: z.boolean(),
        grade: z.enum(["A", "B", "C", "D"]),
        score: z.number(),
        fileCount: z.number(),
        blockers: z.array(z.string()),
        warnings: z.array(z.string()),
        recommendations: z.array(z.string()),
        checks: z.array(
          z.object({
            name: z.string(),
            status: z.enum(["pass", "warn", "fail"]),
            detail: z.string(),
          })
        ),
      },
    },
    async ({ source, sourceRevision }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const [previewSession, savedSnapshot, tenantDb] = await Promise.all([
        source !== "saved"
          ? db.mcpPreviewSession.findUnique({ where: { scope_targetId: { scope: "workspace", targetId: auth.tenantId } } })
          : Promise.resolve(null),
        source !== "preview"
          ? (sourceRevision
              ? db.mcpDeploymentSource.findFirst({ where: { id: sourceRevision, tenantId: auth.tenantId } })
              : getLatestDeploymentSource(auth.tenantId))
          : Promise.resolve(null),
        getTenantDb(auth.tenantSlug),
      ])

      let sourceKind: "preview" | "saved" | "none" = "none"
      let files: AuditSourceFile[] = []
      if (previewSession && reportable(previewSession) && Array.isArray(previewSession.files)) {
        sourceKind = "preview"
        files = previewSession.files as AuditSourceFile[]
      } else if (savedSnapshot && Array.isArray(savedSnapshot.files)) {
        sourceKind = "saved"
        files = savedSnapshot.files as AuditSourceFile[]
      }

      const [siteSettings, contentTypes, mediaCount] = await Promise.all([
        tenantDb.singleType.findFirst({
          where: { tenantId: auth.tenantId, slug: "site-settings", draftTemplateId: null },
          include: { tenants: { where: { tenantId: auth.tenantId }, take: 1 } },
        }),
        tenantDb.contentType.findMany({
          where: { tenantId: auth.tenantId, draftTemplateId: null },
          include: { schemaFields: { select: { slug: true, type: true, options: true } } },
        }),
        tenantDb.media.count({ where: { tenantId: auth.tenantId } }),
      ])

      const siteRow = siteSettings?.tenants?.[0]
      const siteData = (siteRow?.data ?? siteRow?.draftData) as Record<string, unknown> | null
      const siteSettingsPopulated = Boolean(siteData && typeof siteData === "object" && Object.keys(siteData).length > 0)

      const mediaFieldMap = new Map<string, string[]>()
      for (const ct of contentTypes) {
        const mFields = ct.schemaFields.filter((f) => f.type === "media" || f.type === "mediaMultiple").map((f) => f.slug)
        if (mFields.length > 0) mediaFieldMap.set(ct.id, mFields)
      }

      let totalEntries = 0
      let entriesWithMedia = 0
      if (mediaFieldMap.size > 0) {
        const entries = await tenantDb.contentEntry.findMany({
          where: { tenantId: auth.tenantId, deletedAt: null, contentTypeId: { in: [...mediaFieldMap.keys()] } },
          select: { contentTypeId: true, data: true },
          take: 100,
        })
        totalEntries = entries.length
        for (const e of entries) {
          const mSlugs = mediaFieldMap.get(e.contentTypeId) ?? []
          const d = (e.data && typeof e.data === "object" ? e.data : {}) as Record<string, unknown>
          const hasAny = mSlugs.some((s) => {
            const v = d[s]
            return Array.isArray(v) ? v.length > 0 : Boolean(v)
          })
          if (hasAny) entriesWithMedia++
        }
      }

      const mediaCoverage: AuditMediaCoverage = {
        hasMediaFields: mediaFieldMap.size > 0,
        totalEntries,
        entriesWithMedia,
        mediaLibraryCount: mediaCount,
      }

      const audit = auditWebsiteQuality({ files, siteSettingsPopulated, mediaCoverage })
      const structured = { sourceKind, ...audit }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )
}
