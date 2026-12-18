import { NextResponse } from "next/server"
import { withStaffAuth } from "@/lib/api/route-helpers"
import { listPendingMemberChanges } from "@/lib/member-change-requests"

/** Member field/role/permission changes an AI agent proposed, waiting for a workspace admin. */
export const GET = withStaffAuth(
  async (_request, _context, { access }) =>
    NextResponse.json({ requests: await listPendingMemberChanges(access.tenantId) }, { headers: { "Cache-Control": "private, no-store" } }),
  { minRole: "admin" },
)
