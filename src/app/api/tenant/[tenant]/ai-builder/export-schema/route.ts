import { NextResponse } from "next/server"
import { getTenantDb } from "@/lib/database"
import { withStaffAuth } from "@/lib/api/route-helpers"
import { serializeTenantSchema } from "@/lib/schema-template-sync"

export const GET = withStaffAuth(
  async (_req, _context, { access }) => {
    const tenantDb = await getTenantDb(access.tenant.slug)
    const schema = await serializeTenantSchema(tenantDb, {
      tenantId: access.tenant.id,
      draftTemplateId: null,
    })
    return NextResponse.json(schema)
  },
  { minRole: "admin" },
)
