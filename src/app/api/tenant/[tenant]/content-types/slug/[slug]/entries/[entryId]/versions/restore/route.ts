import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { findEntryInTenant } from "@/lib/content/entry-access"
import { invalidateContentCaches } from "@/lib/content/entry-service"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"
import { validateContentEntry } from "@/lib/content-validations"
import { validateDynamicContent } from "@/lib/validations/dynamic-validator"
import { parseSchemaFieldOptions } from "@/actions/content-pipeline"
import { executeSyncHooks, triggerWebhooks, WebhookEvents } from "@/lib/webhooks"
import { hashPasswordFieldsRecursive, redactPasswordFields } from "@/lib/content/password-redaction"
import { z } from "zod"

const RestoreSchema = z.object({ versionId: z.string().min(1) })

export const POST = withStaffAuth(
  async (request, context, { session, access }) => {
    const { tenant: tenantSlug, slug, entryId } = await context.params
    const body = await readJson(request, RestoreSchema)
    if (!body.ok) return body.response

    if (!roleHasPermission(access.role, PERMISSIONS.CONTENT_UPDATE)) {
      return apiError("forbidden", { message: "Missing content.update permission" })
    }

    const tenantDb = await getTenantDb(tenantSlug)

    const entry = await findEntryInTenant(tenantDb, {
      entryId,
      tenantId: access.tenantId,
      contentTypeSlug: slug,
    })
    if (!entry) return apiError("not_found", { message: "Entry not found" })

    // Restoring directly over a live PUBLISHED entry requires publish authority
    if (entry.status === "PUBLISHED") {
      if (!roleHasPermission(access.role, PERMISSIONS.CONTENT_PUBLISH)) {
        return apiError("forbidden", {
          message: "Mengembalikan versi pada entri yang sudah terbit memerlukan izin publikasi.",
        })
      }
    }

    const targetVersion = await tenantDb.contentVersion.findFirst({
      where: { id: body.data.versionId, contentEntryId: entryId },
    })
    if (!targetVersion) {
      return apiError("not_found", { message: "Target version not found" })
    }

    const contentType = await tenantDb.contentType.findUnique({
      where: { id: entry.contentTypeId },
      include: { schemaFields: { orderBy: { order: "asc" } } },
    })
    const schemaFields = contentType ? parseSchemaFieldOptions(contentType.schemaFields) : []
    const restoredRaw =
      typeof targetVersion.data === "string"
        ? (() => { try { return JSON.parse(targetVersion.data as string) } catch { return {} } })()
        : ((targetVersion.data as Record<string, unknown>) ?? {})

    if (schemaFields.length > 0) {
      const validation = await validateContentEntry(schemaFields, restoredRaw, {
        enforceRequired: entry.status === "PUBLISHED",
      })
      if (!validation.success) {
        return apiError("validation", {
          message: "Versi lama tidak lagi kompatibel dengan skema saat ini.",
          details: validation.errors ?? undefined,
        })
      }
      const dynamic = await validateDynamicContent(entry.contentTypeId, access.tenantId, restoredRaw, entryId, {
        client: tenantDb,
        enforceRequired: entry.status === "PUBLISHED",
      })
      if (!dynamic.success) {
        return apiError("validation", {
          message: "Versi lama tidak lagi kompatibel dengan aturan dinamis saat ini.",
          details: dynamic.errors ?? undefined,
        })
      }
    }

    const currentEntry = await tenantDb.contentEntry.findFirst({
      where: { id: entryId, tenantId: access.tenantId },
      select: { data: true },
    })
    const existingEntryData =
      typeof currentEntry?.data === "string"
        ? (() => { try { return JSON.parse(currentEntry.data as string) } catch { return {} } })()
        : ((currentEntry?.data as Record<string, unknown>) ?? {})
    let finalRestoredData = await hashPasswordFieldsRecursive(
      restoredRaw,
      existingEntryData,
      schemaFields,
    )
    const beforeUpdate = await executeSyncHooks(access.tenantId, WebhookEvents.BEFORE_UPDATE, finalRestoredData)
    if (!beforeUpdate.allowed) {
      return apiError("conflict", { message: beforeUpdate.rejectMessage || "Rejected by hook" })
    }
    finalRestoredData = (beforeUpdate.modifiedData as Record<string, unknown>) || finalRestoredData

    const { updatedEntry, newVersionNumber } = await tenantDb.$transaction(async (tx) => {
      const updatedRes = await tx.contentEntry.updateMany({
        where: { id: entryId, tenantId: access.tenantId },
        data: { data: finalRestoredData as any, updatedBy: session.user.id },
      })
      if (updatedRes.count === 0) {
        throw new Error("Entry not found")
      }
      const updated = await tx.contentEntry.findFirstOrThrow({
        where: { id: entryId, tenantId: access.tenantId },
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
          data: finalRestoredData as any,
          publishedAt: updated.status === "PUBLISHED" ? new Date() : null,
          changeType: "restored",
          changedBy: session.user.id,
          changeSummary: `Dikembalikan dari versi v${targetVersion.version}`,
        },
      })
      return { updatedEntry: updated, newVersionNumber }
    })

    triggerWebhooks(access.tenantId, WebhookEvents.CONTENT_UPDATED, {
      entry: { id: updatedEntry.id, contentType: slug, status: updatedEntry.status },
    }).catch(() => {})

    logAudit({
      action: AuditAction.CONTENT_VERSION_RESTORED,
      userId: session.user.id,
      tenantId: access.tenantId ?? undefined,
      entity: "ContentEntry",
      entityId: entryId,
      data: { restoredFromVersion: targetVersion.version, newVersion: newVersionNumber },
    })

    await invalidateContentCaches(access.tenant.slug, slug, access.tenantId)
    return NextResponse.json(
      {
        success: true,
        entry: {
          ...updatedEntry,
          data: redactPasswordFields(updatedEntry.data, schemaFields),
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "editor" },
)
