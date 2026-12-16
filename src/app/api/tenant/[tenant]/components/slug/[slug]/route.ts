import { NextResponse } from "next/server"
import { db, getTenantDb } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { parseSchemaFieldOptions } from "@/actions/content-pipeline"

export const GET = withStaffAuth(async (_request, context, { access }) => {
  const { tenant: tenantSlug, slug: componentSlug } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)

  const query = {
    where: {
      slug: componentSlug,
      draftTemplateId: null,
      OR: [
        { tenantId: access.tenantId },
        { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
        { tenantId: null, tenants: { none: {} } },
      ],
    },
    include: { schemaFields: { orderBy: { order: "asc" as const } }, tenants: true },
    orderBy: { tenantId: { sort: "desc" as const, nulls: "last" as const } },
  }

  let component = await tenantDb.component.findFirst(query)
  if (!component && tenantDb !== db) {
    component = await db.component.findFirst(query)
  }
  if (!component) return apiError("not_found", { message: "Component not found" })

  const hasAccess =
    component.tenantId === access.tenantId ||
    component.tenants.length === 0 ||
    component.tenants.some((t) => t.tenantId === access.tenantId && t.enabled)
  if (!hasAccess) {
    return apiError("forbidden", { message: "Component belongs to another workspace" })
  }

  return NextResponse.json({
    id: component.id,
    name: component.name,
    slug: component.slug,
    fields: parseSchemaFieldOptions(component.schemaFields),
  })
})
