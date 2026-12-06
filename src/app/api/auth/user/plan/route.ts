import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { USER_PLAN_LIMITS } from "@/lib/constants/tenant-limits"
import { PLAN_HIERARCHY } from "@/lib/plan-enforcement"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit } from "@/lib/audit-log"

const updateUserPlanSchema = z.object({
  plan: z.string().trim().min(1).max(60),
})

function isCrossOriginCsrf(request: NextRequest): boolean {
  const origin = request.headers.get("origin")
  if (!origin) return false
  try {
    const originHost = new URL(origin).host.toLowerCase()
    const requestHost = (
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      request.nextUrl.host ||
      ""
    )
      .split(",")[0]
      .trim()
      .toLowerCase()
    if (!requestHost || originHost === requestHost) return false
    const appUrl = process.env.NEXT_PUBLIC_APP_URL
    if (appUrl) {
      try {
        if (originHost === new URL(appUrl).host.toLowerCase()) return false
      } catch {
        // ignore invalid env
      }
    }
    return true
  } catch {
    return true
  }
}

/**
 * PUT /api/auth/user/plan
 * Update the current user's plan.
 *
 * Rules:
 * - Downgrade is blocked during an active paid period or if owned workspaces exceed target cap.
 * - Upgrade requires an active paid subscription (unless super_admin).
 * - Super admins can set any plan without payment (audited).
 */
export async function PUT(request: NextRequest) {
  try {
    if (isCrossOriginCsrf(request)) {
      return NextResponse.json({ error: "Cross-origin request forbidden" }, { status: 403 })
    }

    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const rl = await rateLimit(`user-plan-update:${session.user.id}`, {
      limit: 10,
      windowSeconds: 60,
    })
    if (!rl.success) {
      return NextResponse.json(
        { error: "Terlalu banyak permintaan perubahan paket. Coba lagi dalam 1 menit." },
        { status: 429 },
      )
    }

    const rawBody = await request.json().catch(() => null)
    const parsed = updateUserPlanSchema.safeParse(rawBody)
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload paket tidak valid" }, { status: 400 })
    }
    const { plan } = parsed.data

    if (!USER_PLAN_LIMITS[plan]) {
      return NextResponse.json({ error: "Invalid plan" }, { status: 400 })
    }

    const canonicalSlug = USER_PLAN_LIMITS[plan].plan_slug

    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { plan: true, role: true },
    })

    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 })

    const currentLevel = PLAN_HIERARCHY.indexOf(
      (USER_PLAN_LIMITS[user.plan]?.plan_slug || "free") as (typeof PLAN_HIERARCHY)[number]
    )
    const targetLevel = PLAN_HIERARCHY.indexOf(canonicalSlug as (typeof PLAN_HIERARCHY)[number])
    const isUpgrade = targetLevel > currentLevel

    if (user.role === "super_admin") {
      const updatedUser = await db.user.update({
        where: { id: session.user.id },
        data: { plan: canonicalSlug },
      })

      logAudit({
        userId: session.user.id,
        action: "billing.user_plan_updated",
        entity: "User",
        entityId: session.user.id,
        data: { previousPlan: user.plan, newPlan: updatedUser.plan, adminBypass: true },
      })

      return NextResponse.json(
        {
          message: "Plan updated successfully (admin bypass)",
          plan: updatedUser.plan,
        },
        { headers: { "Cache-Control": "no-store" } },
      )
    }

    if (isUpgrade) {
      const activeSubscription = await db.subscription.findFirst({
        where: {
          userId: session.user.id,
          tenantId: null,
          plan: canonicalSlug,
          status: { in: ["active", "trialing"] },
        },
      })

      if (!activeSubscription) {
        return NextResponse.json(
          {
            error: `Cannot upgrade to "${canonicalSlug}" without an active subscription. Please complete payment first.`,
            requiresPayment: true,
            targetPlan: canonicalSlug,
          },
          { status: 402 },
        )
      }
    }

    if (!isUpgrade && targetLevel < currentLevel) {
      const activeSubscription = await db.subscription.findFirst({
        where: { userId: session.user.id, tenantId: null, status: "active" },
      })
      if (activeSubscription) {
        return NextResponse.json(
          {
            error: `Paket "${user.plan}" Anda masih aktif dan sudah dibayar. Downgrade hanya bisa dilakukan saat masa perpanjangan (${activeSubscription.currentPeriodEnd ? new Date(activeSubscription.currentPeriodEnd).toLocaleDateString("id-ID") : "akhir periode saat ini"}).`,
            currentPeriodEnd: activeSubscription.currentPeriodEnd,
          },
          { status: 403 },
        )
      }

      const targetConfig = USER_PLAN_LIMITS[canonicalSlug]
      const ownedWorkspaces = await db.tenantMember.count({
        where: {
          userId: session.user.id,
          role: "owner",
          tenantId: { notIn: [await (await import("@/lib/settings")).getGlobalWorkspaceId()] },
        },
      })

      if (ownedWorkspaces > targetConfig.max_workspaces) {
        return NextResponse.json(
          {
            error: `Cannot downgrade to "${canonicalSlug}". You currently own ${ownedWorkspaces} workspaces but the plan allows max ${targetConfig.max_workspaces}. Please delete or transfer workspaces first.`,
            currentWorkspaces: ownedWorkspaces,
            maxAllowed: targetConfig.max_workspaces,
          },
          { status: 400 },
        )
      }
    }

    const updatedUser = await db.user.update({
      where: { id: session.user.id },
      data: { plan: canonicalSlug },
    })

    logAudit({
      userId: session.user.id,
      action: "billing.user_plan_updated",
      entity: "User",
      entityId: session.user.id,
      data: { previousPlan: user.plan, newPlan: updatedUser.plan, adminBypass: false },
    })

    return NextResponse.json(
      {
        message: "Plan updated successfully",
        plan: updatedUser.plan,
      },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (error) {
    console.error("Error updating user plan:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
