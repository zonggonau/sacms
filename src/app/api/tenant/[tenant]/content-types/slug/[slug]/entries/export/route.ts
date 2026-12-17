import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { redactPasswordFields } from "@/lib/content/password-redaction"
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit"
import { logAudit, AuditAction } from "@/lib/audit-log"

const MAX_EXPORT_ENTRIES = 2000

/**
 * GET /api/tenant/[tenant]/content-types/slug/[slug]/entries/export
 *
 * Exports active entries of a content type as a single JSON document. Distinct
 * from ai-builder/export-schema, which exports the schema (field
 * definitions) — this exports the actual data rows, so tenants can back up,
 * migrate, or bulk-seed a workspace's real content, not just its structure.
 *
 * JSON only (not CSV) — several field types (relation, component, repeater,
 * media, json) hold structured values that would lose fidelity or require
 * lossy flattening in a flat CSV, and the import side needs the exact same
 * shape back to round-trip safely.
 */
export const GET = withStaffAuth(async (_request, context, { access, session }) => {
  const { tenant: tenantSlug, slug: contentTypeSlug } = await context.params

  const rl = await rateLimit(`entries:export:${access.tenantId}:${session.user.id}`, RATE_LIMITS.api)
  if (rl && !rl.success) {
    return apiError("rate_limited", { message: "Terlalu banyak permintaan ekspor. Coba lagi nanti." })
  }

  const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
  if (!rbac.allowed) return apiError("forbidden", { message: "Missing content.read permission" })

  const tenantDb = await getTenantDb(tenantSlug)
  const contentType = await tenantDb.contentType.findFirst({
    where: {
      slug: contentTypeSlug,
      draftTemplateId: null,
      OR: [
        { tenantId: access.tenantId },
        { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
      ],
    },
    include: { schemaFields: { orderBy: { order: "asc" } } },
  })
  if (!contentType) return apiError("not_found", { message: "Content type not found" })

  const entries = await tenantDb.contentEntry.findMany({
    where: { contentTypeId: contentType.id, tenantId: access.tenantId, deletedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: MAX_EXPORT_ENTRIES,
  })

  const exportedEntries = entries.map((e) => {
    let parsedData: unknown = e.data
    if (typeof e.data === "string") {
      try {
        parsedData = JSON.parse(e.data)
      } catch {
        parsedData = {}
      }
    }
    return {
      // Import uses the source document ID to group translations under a new ID.
      sourceId: e.id,
      documentId: e.documentId,
      locale: e.locale,
      status: e.status,
      data: redactPasswordFields(parsedData, contentType.schemaFields),
      publishedAt: e.publishedAt,
      createdAt: e.createdAt,
    }
  })

  logAudit({
    tenantId: access.tenantId,
    userId: session.user.id,
    action: AuditAction.CONTENT_UPDATED,
    entity: "content_entry_export",
    entityId: contentType.id,
    data: { contentType: contentTypeSlug, count: exportedEntries.length },
  })

  return NextResponse.json(
    {
      contentType: {
        slug: contentType.slug,
        name: contentType.name,
        fields: contentType.schemaFields.map((f) => ({ slug: f.slug, name: f.name, type: f.type })),
      },
      exportedAt: new Date().toISOString(),
      count: exportedEntries.length,
      truncated: entries.length === MAX_EXPORT_ENTRIES,
      entries: exportedEntries,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  )
})
