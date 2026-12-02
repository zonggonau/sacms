import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { getTenantDb } from "@/lib/database"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { invalidateContentCaches } from "@/lib/content/entry-service"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"

const BulkActionSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, "No IDs provided").max(200, "Max 200 entries per bulk request"),
  action: z.enum(["publish", "unpublish", "delete"]),
})

/**
 * POST /api/tenant/[tenant]/content-types/slug/[slug]/entries/bulk
 * Bulk publish / unpublish / soft-delete of entries.
 */
export const POST = withStaffAuth(async (request, context, { access, session }) => {
  const { slug: contentTypeSlug } = await context.params
  const parsed = await readJson(request, BulkActionSchema)
  if (!parsed.ok) return parsed.response
  const { ids, action } = parsed.data

  const permission =
    action === "delete" ? PERMISSIONS.CONTENT_DELETE : PERMISSIONS.CONTENT_PUBLISH
  const rbac = await checkPermission(access.tenant.slug, permission)
  if (!rbac.allowed) return apiError("forbidden", { message: `Missing ${permission} permission` })

  const tenantDb = await getTenantDb(access.tenant.slug)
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

  const where = {
    id: { in: ids },
    tenantId: access.tenantId,
    contentTypeId: contentType.id,
    deletedAt: null,
  }
  let result: { count: number }

  switch (action) {
    case "publish":
      result = await tenantDb.contentEntry.updateMany({
        where,
        data: { status: "PUBLISHED", publishedAt: new Date(), updatedBy: session.user.id },
      })
      break
    case "unpublish":
      result = await tenantDb.contentEntry.updateMany({
        where,
        data: { status: "DRAFT", publishedAt: null, updatedBy: session.user.id },
      })
      break
    case "delete":
      result = await tenantDb.contentEntry.updateMany({
        where,
        data: { deletedAt: new Date(), updatedBy: session.user.id },
      })
      break
  }

  await invalidateContentCaches(access.tenant.slug, contentTypeSlug, access.tenantId)
  logAudit({
    tenantId: access.tenantId,
    userId: session.user.id,
    action: action === "delete" ? AuditAction.CONTENT_DELETED : AuditAction.CONTENT_UPDATED,
    entity: "content_entry",
    data: { count: result.count, ids, action, bulk: true },
  })

  return NextResponse.json({ success: true, count: result.count })
})
