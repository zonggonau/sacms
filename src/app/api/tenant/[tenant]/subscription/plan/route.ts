import { NextResponse } from "next/server"
import { z } from "zod"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { getWorkspacePlan } from "@/lib/pricing"

const ChangePlanSchema = z.object({
  planId: z.string().trim().min(1).max(60),
})

/** PATCH /api/tenant/[tenant]/subscription/plan — upgrade / downgrade (admin/owner). */
export const PATCH = withStaffAuth(
  async (request, _context, { access }) => {
    const body = await readJson(request, ChangePlanSchema)
    if (!body.ok) return body.response
    const { planId } = body.data

    if (access.tenant.plan === planId) return apiError("validation", { message: "Already on this plan" })
    if (planId === "free") {
      return apiError("validation", { message: "Gunakan pembatalan langganan untuk beralih ke paket Gratis." })
    }

    const plan = await getWorkspacePlan(planId)
    if (!plan?.isActive) return apiError("validation", { message: "Invalid plan" })

    return NextResponse.json(
      {
        success: false,
        requiresPayment: true,
        message: "Payment required to change plan",
        currentPlan: access.tenant.plan,
        newPlan: planId,
        upgradePrice: plan.price,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)
