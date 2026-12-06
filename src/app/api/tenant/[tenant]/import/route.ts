import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { db, getTenantDb } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { invalidatePattern } from "@/lib/cache"
import { assertSchemaEditable } from "@/lib/schema-lock"
import { orderBackupGroups, restoreBackupContent, workspaceBackupSchema } from "@/lib/workspace-backup"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit } from "@/lib/audit-log"

const MAX_IMPORT_BYTES = 25 * 1024 * 1024 // 25 MB

export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const rl = await rateLimit(`tenant-import:${access.tenantId}:${session.user.id}`, {
      limit: 5,
      windowSeconds: 60,
    })
    if (!rl.success) {
      return apiError("rate_limited", { message: "Terlalu banyak permintaan impor cadangan. Coba lagi dalam 1 menit." })
    }

    let file: FormDataEntryValue | null
    try {
      file = (await request.formData()).get("file")
    } catch {
      return apiError("validation", { message: "Unggah berkas cadangan JSON." })
    }
    if (!(file instanceof File)) return apiError("validation", { message: "Berkas cadangan belum dipilih." })
    if (file.size > MAX_IMPORT_BYTES) {
      return apiError("validation", { message: "Ukuran berkas cadangan melebihi batas maksimal 25 MB." })
    }

    let payload: unknown
    try {
      payload = JSON.parse(await file.text())
    } catch {
      return apiError("validation", { message: "Berkas cadangan bukan JSON yang valid." })
    }
    const parsed = workspaceBackupSchema.safeParse(payload)
    if (!parsed.success) {
      return apiError("validation", {
        message: "Format cadangan workspace tidak valid.",
        details: { fields: parsed.error.issues.slice(0, 15).map(issue => ({ field: issue.path.join("."), message: issue.message })) },
      })
    }
    const groups = orderBackupGroups(parsed.data.data.contentTypeGroups)
    if (!groups) {
      return apiError("validation", { message: "Hierarki grup koleksi di cadangan tidak valid." })
    }

    const tenantId = access.tenantId
    const tenantSlug = access.tenant.slug
    const lockError = await assertSchemaEditable(tenantId)
    if (lockError) return apiError("conflict", { message: lockError.error })

    const tenantDb = await getTenantDb(tenantId)
    const result = await tenantDb.$transaction(async tx => restoreBackupContent(tx, tenantId, parsed.data, groups), { timeout: 30000 })

    for (const key of new Set([tenantId, tenantSlug])) {
      revalidatePath(`/dashboard/${key}`, "layout")
      await invalidatePattern(`content:${key}:*`)
      await invalidatePattern(`api:${key}:*`)
    }

    logAudit({
      tenantId,
      userId: session.user.id,
      action: "workspace.backup_imported",
      entity: "Tenant",
      entityId: tenantId,
      data: { partial: result.skipped.length > 0, skippedCount: result.skipped.length },
    })

    return NextResponse.json(
      { success: true, ...result, partial: result.skipped.length > 0 },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)
