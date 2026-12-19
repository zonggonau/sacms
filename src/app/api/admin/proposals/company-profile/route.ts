/**
 * GET/PUT /api/admin/proposals/company-profile
 * Legal identity and signatory printed on every offer letter. Staff can read
 * it to preview a letter; only super_admin can change who signs.
 */
import { NextResponse } from "next/server"
import { withAdminAuth, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { CompanyProfileSchema } from "@/lib/proposal-document"
import { getCompanyProfile, saveCompanyProfile } from "@/lib/proposal-company-profile"

export const GET = withAdminAuth(async () => NextResponse.json({ profile: await getCompanyProfile() }), {
  allowRoles: ["employee"],
})

export const PUT = withAdminAuth(async (request, _context, { session }) => {
  const body = await readJson(request, CompanyProfileSchema)
  if (!body.ok) return body.response
  await saveCompanyProfile(body.data)
  logAudit({
    userId: session.user.id,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "ProposalCompanyProfile",
    data: { updatedKeys: Object.keys(body.data) },
  })
  return NextResponse.json({ profile: body.data })
})
