import { db, getTenantDbById, Prisma } from "@/lib/database"
import { executeSyncHooks, triggerWebhooks, WebhookEvents } from "@/lib/webhooks"
import { validateContentEntry } from "@/lib/content-validations"
import { logAudit } from "@/lib/audit-log"
import {
  hashPasswordFieldsRecursive,
  loadTenantComponentFieldMap,
  redactPasswordFields,
} from "./password-redaction"
import { invalidateContentCaches } from "./entry-service"

export async function publishScheduledContent({ dryRun = false } = {}) {
  const now = new Date()
  const tenants = await db.tenant.findMany({ where: { status: "active" }, select: { id: true, slug: true } })
  let published = 0
  let scanned = 0
  let failed = 0
  const details: Record<string, number> = {}

  const scopes: Array<{ tenantId: string | null; slug: string }> = [
    ...tenants.map((t) => ({ tenantId: t.id, slug: t.slug })),
    // Include platform-level global scheduled entries (e.g. /blog posts with tenantId: null)
    { tenantId: null, slug: "global" },
  ]

  for (const scope of scopes) {
    try {
      const client = scope.tenantId ? await getTenantDbById(scope.tenantId) : db
      const entries = await client.contentEntry.findMany({
        where: { tenantId: scope.tenantId, status: "SCHEDULED", deletedAt: null, scheduledAt: { lte: now } },
        select: {
          id: true,
          updatedAt: true,
          data: true,
          contentType: {
            select: {
              slug: true,
              schemaFields: true,
            },
          },
        },
      })
      scanned += entries.length
      if (dryRun) continue

      for (const entry of entries) {
        try {
          const fields = entry.contentType.schemaFields ?? []
          let effectiveData =
            entry.data && typeof entry.data === "object" && !Array.isArray(entry.data)
              ? ({ ...(entry.data as Record<string, unknown>) })
              : {}

          // 1. Validate required/schema fields before auto-publishing
          if (fields.length > 0) {
            const check = await validateContentEntry(fields as any, effectiveData, { enforceRequired: true })
            if (!check.success) {
              failed++
              console.warn(`[scheduled publish] Entry ${entry.id} failed schema validation:`, check.errors)
              continue
            }
          }

          // 2. Run BEFORE_PUBLISH sync hooks for tenant entries (with redacted passwords)
          if (scope.tenantId && typeof executeSyncHooks === "function") {
            const componentMap = fields.length > 0
              ? await loadTenantComponentFieldMap(client, scope.tenantId, fields)
              : undefined
            const safeData = fields.length > 0
              ? redactPasswordFields(effectiveData, fields, componentMap)
              : effectiveData
            const beforePublish = await executeSyncHooks(scope.tenantId, WebhookEvents.BEFORE_PUBLISH, {
              id: entry.id,
              data: safeData,
              currentStatus: "SCHEDULED",
            })
            if (!beforePublish.allowed) {
              failed++
              console.warn(
                `[scheduled publish] Entry ${entry.id} rejected by BEFORE_PUBLISH hook:`,
                beforePublish.rejectMessage,
              )
              continue
            }
            if (beforePublish.modifiedData) {
              const mod = beforePublish.modifiedData as Record<string, unknown>
              const candidate =
                mod.data && typeof mod.data === "object" && !Array.isArray(mod.data) && "id" in mod && "currentStatus" in mod
                  ? (mod.data as Record<string, unknown>)
                  : mod
              effectiveData = fields.length > 0
                ? await hashPasswordFieldsRecursive(candidate, effectiveData, fields, componentMap)
                : candidate
            }
          }

          const applied = await client.$transaction(async (tx) => {
            const claimed = await tx.contentEntry.updateMany({
              where: {
                id: entry.id,
                tenantId: scope.tenantId,
                updatedAt: entry.updatedAt,
                status: "SCHEDULED",
                deletedAt: null,
                scheduledAt: { lte: now },
              },
              data: {
                status: "PUBLISHED",
                scheduledAt: null,
                publishedAt: now,
                data: effectiveData as Prisma.InputJsonValue,
              },
            })
            if (!claimed.count) return false
            const lastVersion = await tx.contentVersion.findFirst({
              where: { contentEntryId: entry.id },
              orderBy: { version: "desc" },
            })
            await tx.contentVersion.create({
              data: {
                contentEntryId: entry.id,
                version: (lastVersion?.version ?? 0) + 1,
                data: effectiveData as Prisma.InputJsonValue,
                changeType: "published",
                changedBy: "system",
                changeSummary: "Auto-published by scheduler",
                publishedAt: now,
              },
            })
            return true
          })
          if (!applied) continue

          const slug = entry.contentType.slug
          details[scope.slug] = (details[scope.slug] ?? 0) + 1
          published++
          await invalidateContentCaches(scope.slug, slug, scope.tenantId)
          if (scope.tenantId) {
            await triggerWebhooks(scope.tenantId, WebhookEvents.CONTENT_PUBLISHED, {
              entry: { id: entry.id, contentType: slug, status: "PUBLISHED", scheduledPublish: true },
            })
          }
          logAudit({
            tenantId: scope.tenantId ?? undefined,
            action: "content.scheduled_published",
            entity: "ContentEntry",
            entityId: entry.id,
            data: { contentType: slug, scheduledPublish: true },
          })
        } catch (error) {
          failed++
          console.error(`[scheduled publish] Entry ${entry.id} failed:`, error)
        }
      }
    } catch (error) {
      failed++
      console.error(`[scheduled publish] Scope ${scope.slug} failed:`, error)
    }
  }

  return { success: failed === 0, published, scanned, failed, details, timestamp: now.toISOString() }
}
