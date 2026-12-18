import { NextResponse } from "next/server"
import { z } from "zod"
import { readJson, withStaffAuth } from "@/lib/api/route-helpers"
import { decideMemberChanges } from "@/lib/member-change-requests"

const Schema = z.object({ decision: z.enum(["approve", "reject"]) })

export const POST = withStaffAuth(
  async (request, context, { access, session }) => {
    const { requestId } = await context.params
    const body = await readJson(request, Schema)
    if (!body.ok) return body.response
    const result = await decideMemberChanges({ tenantId: access.tenantId, id: requestId, decision: body.data.decision, userId: session.user.id })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ ok: true })
  },
  { minRole: "admin" },
)
