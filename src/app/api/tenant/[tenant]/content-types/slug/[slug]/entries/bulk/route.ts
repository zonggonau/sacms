import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { getTenantDb } from "@/lib/database"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import {
  deleteContentEntry,
  transitionContentEntryStatus,
  type ContentActor,
  type EntryWriteContext,
} from "@/lib/content/entry-service"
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

  const uniqueIds = [...new Set(ids)]
  const permission =
    action === "delete" ? PERMISSIONS.CONTENT_DELETE : PERMISSIONS.CONTENT_PUBLISH
  const rbac = await checkPermission(access.tenant.slug, permission)
  const ownRbac =
    !rbac.allowed && action === "delete"
      ? await checkPermission(access.tenant.slug, PERMISSIONS.CONTENT_DELETE_OWN)
      : rbac
  if (!ownRbac.allowed) return apiError("forbidden", { message: `Missing ${permission} permission` })

  const tenantDb = await getTenantDb(access.tenant.slug)
  const ctx: EntryWriteContext = {
    client: tenantDb,
    tenantId: access.tenantId,
    tenantSlug: access.tenant.slug,
    enforcePlan: true,
    studio: true,
  }
  const actor: ContentActor = {
    kind: "staff",
    userId: session.user.id,
    role: access.role,
    customPermissions: access.customPermissions ?? null,
  }

  let successCount = 0
  const failures: Array<{ entryId: string; error: string }> = []

  for (const entryId of uniqueIds) {
    const result =
      action === "delete"
        ? await deleteContentEntry(ctx, actor, { contentTypeSlug, entryId })
        : await transitionContentEntryStatus(ctx, actor, {
            contentTypeSlug,
            entryId,
            status: action === "publish" ? "PUBLISHED" : "DRAFT",
          })
    if (result.ok) {
      successCount++
    } else {
      failures.push({ entryId, error: result.message })
    }
  }

  logAudit({
    tenantId: access.tenantId,
    userId: session.user.id,
    action: action === "delete" ? AuditAction.CONTENT_DELETED : AuditAction.CONTENT_UPDATED,
    entity: "content_entry",
    data: { count: successCount, failed: failures.length, ids: uniqueIds, action, bulk: true },
  })

  return NextResponse.json(
    {
      success: failures.length === 0,
      count: successCount,
      failed: failures.length,
      failures: failures.slice(0, 50),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  )
})
