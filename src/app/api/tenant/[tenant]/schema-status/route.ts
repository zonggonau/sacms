import { NextResponse } from "next/server"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { finalizeSchema, unlockSchemaToDraft, isSchemaFinalized } from "@/lib/schema-lock"
import { logAudit } from "@/lib/audit-log"

/** Toggles the tenant's schema between draft (editable from the dashboard) and final (locked from the dashboard — MCP is unaffected, see schema-lock.ts). */
export const PATCH = withStaffAuth(
  async (req, _context, { access }) => {
    const { finalized } = await req.json().catch(() => ({}))
    if (typeof finalized !== "boolean") {
      return apiError("validation", { message: "finalized must be true or false" })
    }

    if (finalized) {
      await finalizeSchema(access.tenantId)
    } else {
      await unlockSchemaToDraft(access.tenantId)
    }

    logAudit({
      tenantId: access.tenantId,
      userId: access.userId,
      action: finalized ? "schema.finalized" : "schema.unlocked",
      entity: "schema",
      data: { finalized },
    })

    return NextResponse.json({ finalized })
  },
  { minRole: "admin" },
)

export const GET = withStaffAuth(async (_req, _context, { access }) => {
  return NextResponse.json({ finalized: await isSchemaFinalized(access.tenantId) })
}, { minRole: "editor" })
