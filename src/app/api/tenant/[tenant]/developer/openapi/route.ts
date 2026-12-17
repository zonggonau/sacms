import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { withStaffAuth } from "@/lib/api/route-helpers"
import { EXCLUDE_PLATFORM_CONTENT_TYPES } from "@/lib/platform-content-types"
import { buildOpenApiSpec } from "@/lib/openapi-generator"

export const GET = withStaffAuth(
  async (request, _context, { access }) => {
    const tenantDb = await getTenantDb(access.tenant.slug)

    const [contentTypesRaw, singleTypesRaw] = await Promise.all([
      tenantDb.contentType.findMany({
        where: {
          draftTemplateId: null,
          OR: [
            { tenantId: access.tenantId },
            { tenantId: null, ...EXCLUDE_PLATFORM_CONTENT_TYPES, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
          ],
        },
        include: { schemaFields: { orderBy: { order: "asc" } } },
      }),
      tenantDb.singleType.findMany({
        where: {
          draftTemplateId: null,
          OR: [
            { tenantId: access.tenantId },
            { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
          ],
        },
        include: { schemaFields: { orderBy: { order: "asc" } } },
      }),
    ])

    // Use the interactive request origin so Swagger "Try it out" works on local,
    // custom domains, and production without leaking local tokens to sacms.cloud.
    const apiOrigin = request.nextUrl.origin

    const spec = buildOpenApiSpec({
      tenantName: access.tenant.name,
      tenantSlug: access.tenant.slug,
      apiOrigin,
      contentTypes: contentTypesRaw.map((ct) => ({
        slug: ct.slug,
        name: ct.name,
        fields: ct.schemaFields.filter((f) => f.type !== "password"),
      })),
      singleTypes: singleTypesRaw.map((st) => ({
        slug: st.slug,
        name: st.name,
        fields: st.schemaFields.filter((f) => f.type !== "password"),
      })),
    })

    return NextResponse.json(spec)
  },
  { minRole: "admin" },
)
