import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { withStaffAuth } from "@/lib/api/route-helpers"

/** GET /api/tenant/[tenant]/components — components available to this workspace. */
export const GET = withStaffAuth(async (_request, context, { access }) => {
  const { tenant: tenantSlug } = await context.params
  const tenantDb = await getTenantDb(tenantSlug)

  const components = await tenantDb.component.findMany({
    where: {
      draftTemplateId: null,
      OR: [
        { tenantId: access.tenantId },
        { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
        { tenantId: null, tenants: { none: {} } },
      ],
    },
    include: { schemaFields: { orderBy: { order: "asc" } }, tenants: true },
    orderBy: [{ tenantId: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
  })

  // A global component with explicit assignments is only "available" to enabled tenants;
  // tenant-owned overrides win over global components with the same slug.
  const bySlug = new Map<string, (typeof components)[number]>()
  for (const c of components) {
    const allowed =
      c.tenantId === access.tenantId ||
      c.tenants.length === 0 ||
      c.tenants.some((t) => t.tenantId === access.tenantId && t.enabled)
    if (!allowed) continue
    if (!bySlug.has(c.slug) || c.tenantId === access.tenantId) {
      bySlug.set(c.slug, c)
    }
  }
  return NextResponse.json(Array.from(bySlug.values()))
})
