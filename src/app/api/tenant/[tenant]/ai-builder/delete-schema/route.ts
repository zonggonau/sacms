import { NextResponse } from "next/server"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { assertSchemaEditable } from "@/lib/schema-lock"
import { resetSchemaToStarter } from "@/lib/schema-reset"
import { isGlobalWorkspace } from "@/lib/global-workspace"
import { logAudit } from "@/lib/audit-log"

/**
 * Nuclear option: wipes every Content Type, Single Type, and Component this
 * tenant OWNS (never a Global/platform type it merely has enabled) —
 * everything under them (fields, content entries, versions) cascades via
 * the schema's own onDelete: Cascade relations. Same draft-required lock as
 * every other schema-mutating dashboard action; MCP is unaffected (see
 * schema-lock.ts) since it never calls this route.
 *
 * Blocked entirely for the SaCMS Global workspace — its own Content
 * Types/Single Types/Components can double as the global/platform schema
 * other tenants see (tenantId: null rows aside, Global's OWN tenantId-scoped
 * rows are still too high-blast-radius for a one-click nuke). The dashboard
 * UI already hides the button for Global; this is the server-side backstop.
 */
export const POST = withStaffAuth(
  async (_req, _context, { access }) => {
    // Server-side backstop for the Global block (the comment above always
    // promised this; the check was missing).
    if (await isGlobalWorkspace(access.tenant)) {
      return apiError("forbidden", { message: "Reset schema tidak tersedia untuk workspace SaCMS Global." })
    }
    const lockError = await assertSchemaEditable(access.tenantId)
    if (lockError) return apiError("forbidden", { message: lockError.error })

    const deleted = await resetSchemaToStarter(access.tenantId, access.tenant.slug)

    logAudit({
      tenantId: access.tenantId,
      userId: access.userId,
      action: "schema.reset",
      entity: "schema",
      data: { deleted },
    })

    return NextResponse.json({ success: true, deleted })
  },
  { minRole: "admin" },
)
