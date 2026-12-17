// registerSampleContentTools — Workspace MCP: plan and seed schema-driven sample entries.
// The plan is read-only. The seed writes through the same createContentEntry path as
// create_content_entry, so validation and plan limits apply unchanged.
import { z } from "zod"
import { revalidatePath } from "next/cache"
import { db, getTenantDb } from "@/lib/database"
import { createContentEntry, contentRevalidatePaths } from "@/lib/content/entry-service"
import { serializeTenantSchema } from "@/lib/schema-template-sync"
import { isGlobalWorkspace } from "@/lib/global-workspace"
import { singleTypeContentWrite, invalidateSingleTypePublication } from "@/lib/single-type-publication"
import { buildSamplePlan, MAX_PER_TYPE, type SampleSchema, type PlanOptions } from "@/lib/sample-content/plan"
import { runSamplePlan, isFormSinkSlug, type EntryWriter, type SeedLedger, type SeedRecord } from "@/lib/sample-content/run"
import { McpServer, authContext, UNAUTHORIZED, hasScope, permissionDenied, mcpEntryContext, writeFailureMessage } from "./context"
import { registerSampleBatchTools } from "./sample-batch-tools"

const sampleInputShape = {
  perType: z.number().int().min(1).max(MAX_PER_TYPE).default(3).describe(`Entries per Content Type (1–${MAX_PER_TYPE}).`),
  contentTypes: z.array(z.string()).optional().describe("Only these Content Type slugs. Omit for all."),
  mediaIds: z.array(z.string().trim().min(1).max(150)).max(50).optional().describe(
    "Optional uploaded Media IDs (from import_media_from_url or upload_media). When supplied, `media` and `mediaMultiple` fields are automatically populated by rotating through these IDs instead of being left empty.",
  ),
}

async function loadWorkspaceSample(tenantId: string, tenantSlug: string) {
  const tenantDb = await getTenantDb(tenantSlug)
  const bundle = await serializeTenantSchema(tenantDb, { tenantId, draftTemplateId: null } as any)
  const schema: SampleSchema = {
    contentTypes: bundle.contentTypes,
    singleTypes: bundle.singleTypes,
    components: bundle.components,
  }
  const [types, grouped] = await Promise.all([
    tenantDb.contentType.findMany({ where: { tenantId, draftTemplateId: null }, select: { id: true, slug: true } }),
    tenantDb.contentEntry.groupBy({ by: ["contentTypeId"], where: { tenantId, deletedAt: null }, _count: { _all: true } }),
  ])
  const slugById = new Map(types.map((t) => [t.id, t.slug]))
  const existingCounts: Record<string, number> = {}
  for (const row of grouped) {
    const slug = slugById.get(row.contentTypeId)
    if (slug) existingCounts[slug] = row._count._all
  }
  // A Single Type counts as populated when it already has content.
  const assigned = await tenantDb.tenantSingleTypeAssignment.findMany({
    where: { tenantId: tenantId, singleType: { draftTemplateId: null } },
    select: { data: true, draftData: true, singleType: { select: { slug: true } } },
  })
  for (const a of assigned) {
    if (a.data != null || a.draftData != null) existingCounts[`single:${a.singleType.slug}`] = 1
  }
  return { tenantDb, schema, existingCounts }
}

const textResult = (value: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  ...(isError ? { isError: true } : {}),
})

export function registerSampleContentTools(server: McpServer) {
  // ── plan_sample_content ──────────────────────────────────────────────────
  server.registerTool(
    "plan_sample_content",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Plan Sample Content",
      description: "Read-only. Analyzes this workspace's schema and returns the sample entries that would be created: order (relation targets first), entries per Content Type, Content Types left out and why, and optional fields that cannot be filled automatically (Member relations, or media fields when `mediaIds` is omitted — pass `mediaIds` from import_media_from_url/upload_media to fill media automatically). Writes nothing. Call before seed_sample_content.",
      inputSchema: sampleInputShape,
    },
    async ({ perType, contentTypes, mediaIds }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const { schema, existingCounts } = await loadWorkspaceSample(auth.tenantId, auth.tenantSlug)
      const options: PlanOptions = { perType, contentTypes, existingCounts, mediaIds }
      return textResult(buildSamplePlan(schema, options))
    },
  )

  // ── seed_sample_content ──────────────────────────────────────────────────
  server.registerTool(
    "seed_sample_content",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      title: "Seed Sample Content",
      description: "Creates sample entries from the workspace schema, in dependency order, so relations point at real entries. Content Types that already have entries are skipped, so running it again does not duplicate data. Returns batchId (the plan's batchKey) and every created id by Content Type, for cleanup. Entries are DRAFT unless status says otherwise. Not available on the SaCMS Global workspace.",
      inputSchema: {
        ...sampleInputShape,
        status: z.enum(["DRAFT", "PUBLISHED"]).default("DRAFT").describe("Status for created entries. Use PUBLISHED only in a demo or staging workspace whose data may be public. Form inbox types (contact messages, newsletter, leads) always stay DRAFT."),
      },
    },
    async ({ perType, contentTypes, mediaIds, status }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "write")) return permissionDenied("write")
      if (await isGlobalWorkspace({ id: auth.tenantId, slug: auth.tenantSlug })) {
        return textResult({ ok: false, code: "FORBIDDEN", message: "Sample content cannot be seeded into the SaCMS Global workspace." }, true)
      }

      const tenantDb = await getTenantDb(auth.tenantSlug)
      const { schema, existingCounts } = await loadWorkspaceSample(auth.tenantId, auth.tenantSlug)
      const plan = buildSamplePlan(schema, { perType, contentTypes, existingCounts, mediaIds })
      const { ctx, actor } = await mcpEntryContext(auth, tenantDb)

      // Form inbox types (contact messages, newsletter sign-ups) stay DRAFT: the public API serves PUBLISHED rows without a token.
      const forcedDraft = new Set<string>()
      const writer: EntryWriter = {
        create: async (slug, data) => {
          const entryStatus = status === "PUBLISHED" && isFormSinkSlug(slug) ? "DRAFT" : status
          if (entryStatus !== status) forcedDraft.add(slug)
          const result = await createContentEntry(ctx, actor, { contentTypeSlug: slug, data, status: entryStatus })
          return result.ok ? { ok: true, id: result.data.id } : { ok: false, message: writeFailureMessage(result) }
        },
        upsertSingle: async (slug, data) => {
          const st = await tenantDb.singleType.findFirst({
            where: { tenantId: auth.tenantId, slug, draftTemplateId: null },
            select: { id: true },
          })
          if (!st) return { ok: false as const, message: `Single Type "${slug}" tidak ditemukan.` }
          const publish = status === "PUBLISHED"
          const content = singleTypeContentWrite(data, publish)
          const assignment = await tenantDb.tenantSingleTypeAssignment.upsert({
            where: { tenantId_singleTypeId_locale: { tenantId: auth.tenantId, singleTypeId: st.id, locale: "id" } },
            update: content,
            create: { tenantId: auth.tenantId, singleTypeId: st.id, locale: "id", ...content },
          })
          if (publish) await invalidateSingleTypePublication(auth.tenantId, slug)
          return { ok: true as const, id: assignment.id }
        },
        existingIds: async (slug) => {
          const rows = await tenantDb.contentEntry.findMany({
            where: { tenantId: auth.tenantId, deletedAt: null, contentType: { slug } },
            select: { id: true },
            orderBy: { createdAt: "asc" },
            take: 50,
          })
          return rows.map((r) => r.id)
        },
      }
      const ledger: SeedLedger = {
        load: async (key) => {
          const row = await db.setting.findUnique({ where: { key } })
          return row ? (JSON.parse(row.value) as SeedRecord) : null
        },
        save: async (key, record) => {
          const value = JSON.stringify(record)
          await db.setting.upsert({ where: { key }, create: { key, value, tenantId: auth.tenantId }, update: { value } })
        },
      }

      const result = await runSamplePlan({
        schema,
        plan,
        writer,
        ledger,
        ledgerKey: `sample-batch:${auth.tenantId}:${plan.batchKey}`,
        mediaIds,
      })

      for (const slug of Object.keys(result.ids)) {
        for (const path of contentRevalidatePaths(auth.tenantSlug, slug)) revalidatePath(path)
      }

      return textResult({
        ok: result.ok,
        batchId: plan.batchKey,
        alreadySeeded: result.alreadySeeded,
        created: result.created,
        ids: result.ids,
        skipped: result.skipped,
        unfillable: result.unfillable,
        // One entry per Content Type whose write failed. Other types were still seeded; re-run to fill in the rest.
        failures: result.failures,
        // Content Types kept DRAFT although PUBLISHED was requested (form inboxes).
        forcedDraft: [...forcedDraft],
        ...(result.error ? { error: result.error } : {}),
      }, !result.ok)
    },
  )
  registerSampleBatchTools(server)
}
