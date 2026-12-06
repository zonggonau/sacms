import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { findEntryInTenant } from "@/lib/content/entry-access"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"
import { redactPasswordFields } from "@/lib/content/password-redaction"

export const GET = withStaffAuth(async (_request, context, { access }) => {
  const { tenant: tenantSlug, slug, entryId, versionId } = await context.params

  if (!roleHasPermission(access.role, PERMISSIONS.CONTENT_READ)) {
    return apiError("forbidden", { message: "Missing content.read permission" })
  }

  const tenantDb = await getTenantDb(tenantSlug)

  const entry = await findEntryInTenant(tenantDb, {
    entryId,
    tenantId: access.tenantId,
    contentTypeSlug: slug,
  })
  if (!entry) return apiError("not_found", { message: "Entry not found" })

  const version = await tenantDb.contentVersion.findFirst({
    where: { id: versionId, contentEntryId: entryId },
  })
  if (!version) return apiError("not_found", { message: "Version not found" })

  const contentType = await tenantDb.contentType.findUnique({
    where: { id: entry.contentTypeId },
    include: { schemaFields: { select: { slug: true, type: true, options: true } } },
  })

  return NextResponse.json(
    {
      version: {
        ...version,
        data: redactPasswordFields(version.data, contentType?.schemaFields ?? []),
      },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  )
})
