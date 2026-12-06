import { NextResponse } from "next/server"
import { db, getTenantDb } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { findEntryInTenant } from "@/lib/content/entry-access"
import { roleHasPermission, PERMISSIONS } from "@/lib/rbac/staff"

export const GET = withStaffAuth(async (_request, context, { access }) => {
  const { tenant: tenantSlug, slug, entryId } = await context.params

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

  const versions = await tenantDb.contentVersion.findMany({
    where: { contentEntryId: entryId },
    orderBy: { version: "desc" },
    take: 100,
    select: {
      id: true,
      version: true,
      changeType: true,
      changedBy: true,
      changeSummary: true,
      createdAt: true,
      publishedAt: true,
    },
  })

  // Resolve changedBy user IDs into human-readable names from master DB
  const authorIds = [...new Set(versions.map((v) => v.changedBy).filter((id): id is string => Boolean(id)))]
  const authors = authorIds.length > 0
    ? await db.user.findMany({
        where: { id: { in: authorIds } },
        select: { id: true, name: true, email: true, image: true },
      })
    : []
  const authorMap = new Map(authors.map((u) => [u.id, u.name || u.email || u.id]))

  const enriched = versions.map((v) => ({
    ...v,
    changedByName: v.changedBy ? authorMap.get(v.changedBy) ?? v.changedBy : null,
  }))

  return NextResponse.json(
    { versions: enriched },
    { headers: { "Cache-Control": "private, no-store" } },
  )
})
