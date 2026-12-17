// registerProjectStatusTools — Global MCP read tools for Website Template progress & UI quality audit.
import { z } from "zod"
import { db } from "@/lib/database"
import { McpServer, authContext, UNAUTHORIZED, notFound } from "./context"
import { deriveGlobalProjectStatus, projectStatusOutputSchema } from "@/lib/project-status"
import { loadGlobalProjectFacts } from "@/lib/project-status-facts"
import { reportable } from "@/lib/infrastructure/mcp-preview"
import { checkQaGate } from "@/lib/mcp/agent-team/qa-gate"
import { auditWebsiteQuality, type AuditSourceFile, type AuditMediaCoverage } from "@/lib/infrastructure/website-quality-audit"

export function registerProjectStatusTools(server: McpServer) {
    server.registerTool(
      "get_project_status",
      {
        title: "Get Website Template Status",
        description: "Read-only progress report for one Website Template, by id or slug: each phase (brief, schema, frontend, preview, demo_deploy, publish) as done, in_progress, pending or blocked with the evidence behind it; the blockers, each with a code and a fix; and `next`, the tool to call now with its arguments. Call it after each step to see what is left. Pass the template's id or slug as websiteTemplateId.",
        inputSchema: {
          websiteTemplateId: z.string().min(1).describe("Website Template id or slug."),
        },
        outputSchema: projectStatusOutputSchema,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async ({ websiteTemplateId }) => {
        const auth = authContext.getStore()
        if (!auth) return UNAUTHORIZED

        const status = deriveGlobalProjectStatus(await loadGlobalProjectFacts(websiteTemplateId), websiteTemplateId)

        const gated = await db.websiteTemplate.findFirst({
          where: { deletedAt: null, OR: [{ id: websiteTemplateId }, { slug: websiteTemplateId }] },
          select: { id: true, slug: true, createdAt: true, files: true },
        })
        const qaBlock = gated ? await checkQaGate(auth.tokenId || "global", gated) : null
        if (qaBlock) {
          status.blockers.push({
            code: "QA_GATE",
            phase: "demo_deploy",
            severity: "blocking",
            message: qaBlock,
            fix: "Jalankan role qa sampai PASS, lalu deploy.",
          })
          if (status.next && ["deploy_to_sacms", "redeploy_website_template_demo", "update_website_template"].includes(status.next.tool)) {
            status.next = { tool: "get_agent_team_status", arguments: {}, reason: "Deploy ditahan sampai QA lulus." }
          }
        }
        return {
          content: [{ type: "text" as const, text: JSON.stringify(status, null, 2) }],
          structuredContent: status,
        }
      },
    )

    server.registerTool(
      "audit_website_quality",
      {
        title: "Audit Website Template UI/UX Quality",
        description:
          "Run an automated UI/UX & engineering quality gate (Grade A–D, score 0–100) on a Website Template's active Sandbox preview or saved bundle, plus its linked demo workspace branding & media coverage. Checks next/font loading, Tailwind + shadcn/ui OKLCH tokens, hardcoded color classes, next/image remotePatterns, placeholder copy, SEO/404/error/security hygiene, and real media coverage.",
        inputSchema: {
          websiteTemplateId: z.string().min(1).describe("Website Template id or slug."),
          source: z.enum(["auto", "preview", "saved"]).default("auto").describe("Inspect active Sandbox preview files ('preview'), saved template bundle ('saved'), or prefer preview with fallback to saved ('auto')."),
        },
        outputSchema: {
          websiteTemplateId: z.string(),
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
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async ({ websiteTemplateId, source }) => {
        const auth = authContext.getStore()
        if (!auth) return UNAUTHORIZED

        const tpl = await db.websiteTemplate.findFirst({
          where: { deletedAt: null, OR: [{ id: websiteTemplateId }, { slug: websiteTemplateId }] },
          include: { schemaTemplate: { select: { demoTenantId: true } } },
        })
        if (!tpl) return notFound("Website Template", websiteTemplateId)

        const previewSession =
          source !== "saved"
            ? await db.mcpPreviewSession.findUnique({ where: { scope_targetId: { scope: "global", targetId: tpl.id } } })
            : null

        let sourceKind: "preview" | "saved" | "none" = "none"
        let files: AuditSourceFile[] = []
        if (previewSession && reportable(previewSession) && Array.isArray(previewSession.files)) {
          sourceKind = "preview"
          files = previewSession.files as AuditSourceFile[]
        } else if (source !== "preview" && Array.isArray(tpl.files)) {
          sourceKind = "saved"
          files = tpl.files as AuditSourceFile[]
        }

        const demoTenantId = tpl.schemaTemplate?.demoTenantId ?? null
        let siteSettingsPopulated: boolean | undefined
        let mediaCoverage: AuditMediaCoverage | undefined

        if (demoTenantId) {
          const [siteSettings, contentTypes, mediaCount] = await Promise.all([
            db.singleType.findFirst({
              where: { tenantId: demoTenantId, slug: "site-settings", draftTemplateId: null },
              include: { tenants: { where: { tenantId: demoTenantId }, take: 1 } },
            }),
            db.contentType.findMany({
              where: { tenantId: demoTenantId, draftTemplateId: null },
              include: { schemaFields: { select: { slug: true, type: true } } },
            }),
            db.media.count({ where: { tenantId: demoTenantId } }),
          ])

          const siteRow = siteSettings?.tenants?.[0]
          const siteData = (siteRow?.data ?? siteRow?.draftData) as Record<string, unknown> | null
          siteSettingsPopulated = Boolean(siteData && typeof siteData === "object" && Object.keys(siteData).length > 0)

          const mediaFieldMap = new Map<string, string[]>()
          for (const ct of contentTypes) {
            const mFields = ct.schemaFields.filter((f) => f.type === "media" || f.type === "mediaMultiple").map((f) => f.slug)
            if (mFields.length > 0) mediaFieldMap.set(ct.id, mFields)
          }

          let totalEntries = 0
          let entriesWithMedia = 0
          if (mediaFieldMap.size > 0) {
            const entries = await db.contentEntry.findMany({
              where: { tenantId: demoTenantId, deletedAt: null, contentTypeId: { in: [...mediaFieldMap.keys()] } },
              select: { contentTypeId: true, data: true },
              take: 100,
            })
            totalEntries = entries.length
            for (const e of entries) {
              const mSlugs = mediaFieldMap.get(e.contentTypeId) ?? []
              const d = (e.data && typeof e.data === "object" ? e.data : {}) as Record<string, unknown>
              if (mSlugs.some((s) => (Array.isArray(d[s]) ? (d[s] as unknown[]).length > 0 : Boolean(d[s])))) {
                entriesWithMedia++
              }
            }
          }

          mediaCoverage = {
            hasMediaFields: mediaFieldMap.size > 0,
            totalEntries,
            entriesWithMedia,
            mediaLibraryCount: mediaCount,
          }
        }

        const audit = auditWebsiteQuality({ files, siteSettingsPopulated, mediaCoverage })
        const structured = { websiteTemplateId: tpl.id, sourceKind, ...audit }
        return {
          content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
          structuredContent: structured,
        }
      },
    )
}
