import { NextResponse } from "next/server"
import { db, getTenantDb } from "@/lib/database"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { createContentEntry, type EntryWriteContext, type ContentActor } from "@/lib/content/entry-service"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { normalizeWorldLocale } from "@/lib/world-locales"
import { z } from "zod/v4"

const MAX_IMPORT_ENTRIES = 500

const importBodySchema = z.object({
  entries: z
    .array(z.unknown())
    .min(1, "No entries to import")
    .max(MAX_IMPORT_ENTRIES, `Cannot import more than ${MAX_IMPORT_ENTRIES} entries at once`),
})

/**
 * POST /api/tenant/[tenant]/content-types/slug/[slug]/entries/import
 *
 * Imports entries from the JSON shape produced by the sibling `export`
 * route (`{ entries: [{ data, status }, ...] }`). Every entry is
 * created fresh via createContentEntry — the same write path every other
 * entry mutation in the app goes through — so schema validation, auto-slug,
 * webhooks, versioning, and audit logging all run exactly as they would for
 * a normal create. Rows are never matched/overwritten by id: importing
 * always adds new entries, so re-running an import (or importing into a
 * different tenant) can't silently clobber existing data.
 */
export const POST = withStaffAuth(async (request, context, { access, session }) => {
  const { tenant: tenantSlug, slug: contentTypeSlug } = await context.params
  const canonicalSlug = access.tenant?.slug ?? tenantSlug

  const rl = await rateLimit(`entries:import:${access.tenantId}:${session.user.id}`, RATE_LIMITS.api)
  if (rl && !rl.success) {
    return apiError("rate_limited", { message: "Terlalu banyak permintaan impor. Coba lagi nanti." })
  }

  const rbac = await checkPermission(canonicalSlug, PERMISSIONS.CONTENT_CREATE)
  if (!rbac.allowed) return apiError("forbidden", { message: "Missing content.create permission" })

  const parsed = await readJson(request, importBodySchema)
  if (!parsed.ok) return parsed.response
  const entries = parsed.data.entries

  const tenantDb = await getTenantDb(canonicalSlug)
  const contentType = await tenantDb.contentType.findFirst({
    where: {
      slug: contentTypeSlug,
      draftTemplateId: null,
      OR: [
        { tenantId: access.tenantId },
        { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
      ],
    },
  })
  if (!contentType) return apiError("not_found", { message: "Content type not found" })

  const ctx: EntryWriteContext = {
    client: tenantDb,
    tenantId: access.tenantId,
    tenantSlug: canonicalSlug,
    enforcePlan: true,
  }
  const actor: ContentActor = {
    kind: "staff",
    userId: session.user.id,
    role: access.role,
    customPermissions: access.customPermissions ?? null,
  }

  let imported = 0
  const failures: Array<{ index: number; error: string }> = []
  // Source documentId -> destination documentId created during THIS import, so
  // locale variants of the same source document stay grouped as translations
  // without ever reusing a source ID in the destination workspace.
  const documentIdMap = new Map<string, string>()
  const usedDocumentLocales = new Set<string>()

  for (let i = 0; i < entries.length; i++) {
    const row = entries[i] as Record<string, any>
    if (!row || typeof row !== "object" || !row.data || typeof row.data !== "object" || Array.isArray(row.data)) {
      failures.push({ index: i, error: "Missing or invalid 'data' object" })
      continue
    }
    if (row.deletedAt) {
      failures.push({ index: i, error: "Deleted entries cannot be imported" })
      continue
    }

    const locale = normalizeWorldLocale(typeof row.locale === "string" ? row.locale : undefined, "id")
    const sourceDocumentId = typeof row.documentId === "string" && row.documentId ? row.documentId : null
    const mappedDocumentId = sourceDocumentId ? documentIdMap.get(sourceDocumentId) : undefined
    // A second row with the same source document + locale would violate the
    // (documentId, locale) pairing — import it as its own document instead.
    const importDocumentId =
      mappedDocumentId && !usedDocumentLocales.has(`${mappedDocumentId}:${locale}`) ? mappedDocumentId : undefined

    // Imported content always lands as DRAFT regardless of the source's
    // recorded status — an imported row hasn't been reviewed in this
    // workspace, so it shouldn't silently appear as published.
    try {
      const result = await createContentEntry(ctx, actor, {
        contentTypeSlug,
        data: row.data,
        status: "DRAFT",
        locale,
        ...(importDocumentId ? { importDocumentId } : {}),
      })
      if (!result.ok) {
        const details = result.details ? Object.values(result.details).join(", ") : ""
        failures.push({ index: i, error: details ? `${result.message} (${details})` : result.message })
        continue
      }

      const createdDocumentId = (result.data as { documentId?: string | null }).documentId || result.data.id
      if (sourceDocumentId && !documentIdMap.has(sourceDocumentId)) {
        documentIdMap.set(sourceDocumentId, createdDocumentId)
      }
      usedDocumentLocales.add(`${createdDocumentId}:${locale}`)
      imported++
    } catch (error) {
      console.error("[entries import] Row creation failed:", error)
      failures.push({ index: i, error: "Could not create entry" })
    }
  }

  return NextResponse.json(
    {
      success: failures.length === 0,
      imported,
      failed: failures.length,
      failures: failures.slice(0, 50), // cap payload size on large failed batches
    },
    { headers: { "Cache-Control": "private, no-store" } },
  )
})
