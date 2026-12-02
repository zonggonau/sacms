import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { findEntryInTenant } from "@/lib/content/entry-access"
import { invalidateContentCaches } from "@/lib/content/entry-service"
import { z } from "zod"

const RestoreSchema = z.object({ versionId: z.string().min(1) })

export const POST = withStaffAuth(
  async (request, context, { session, access }) => {
    const { tenant: tenantSlug, slug, entryId } = await context.params
    const body = await readJson(request, RestoreSchema)
    if (!body.ok) return body.response

    const tenantDb = await getTenantDb(tenantSlug)

    const entry = await findEntryInTenant(tenantDb, {
      entryId,
      tenantId: access.tenantId,
      contentTypeSlug: slug,
    })
    if (!entry) return apiError("not_found", { message: "Entry not found" })

    const targetVersion = await tenantDb.contentVersion.findFirst({
      where: { id: body.data.versionId, contentEntryId: entryId },
    })
    if (!targetVersion) {
      return apiError("not_found", { message: "Target version not found" })
    }

    const { updatedEntry, newVersionNumber } = await tenantDb.$transaction(async (tx) => {
      const entry = await tx.contentEntry.update({
        where: { id: entryId },
        data: { data: targetVersion.data as any, updatedBy: session.user.id },
      })
      const lastVersion = await tx.contentVersion.findFirst({
        where: { contentEntryId: entryId },
        orderBy: { version: "desc" },
      })
      const newVersionNumber = (lastVersion?.version || 0) + 1
      await tx.contentVersion.create({
        data: {
          contentEntryId: entryId,
          version: newVersionNumber,
          data: targetVersion.data as any,
          publishedAt: entry.status === "PUBLISHED" ? new Date() : null,
          changeType: "restored",
          changedBy: session.user.id,
          changeSummary: `Restored from version ${targetVersion.version}`,
        },
      })
      return { updatedEntry: entry, newVersionNumber }
    })

    logAudit({
      action: AuditAction.CONTENT_VERSION_RESTORED,
      userId: session.user.id,
      tenantId: access.tenantId ?? undefined,
      entity: "ContentEntry",
      entityId: entryId,
      data: { restoredFromVersion: targetVersion.version, newVersion: newVersionNumber },
    })

    await invalidateContentCaches(access.tenant.slug, slug, access.tenantId)
    return NextResponse.json({ success: true, entry: updatedEntry })
  },
  { minRole: "editor" },
)
