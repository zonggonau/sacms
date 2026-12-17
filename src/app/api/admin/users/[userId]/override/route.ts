import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { z } from "zod/v4"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"

const INT4_MAX = 2_147_483_647

const overrideSchema = z.object({
  maxWorkspaces: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
  maxAiCredits: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
})

export const GET = withAdminAuth(async (_request, context) => {
  const { userId } = await context.params
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) return apiError("not_found", { message: "User tidak ditemukan" })

  const override = await db.customPlanOverride.findUnique({ where: { userId } })
  return NextResponse.json({ override })
})

export const POST = withAdminAuth(async (request, context, { session }) => {
  const { userId } = await context.params
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true } })
  if (!user) return apiError("not_found", { message: "User tidak ditemukan" })

  const result = await validateBody(request, overrideSchema)
  if ("error" in result) return result.error

  const { maxWorkspaces, maxAiCredits, note } = result.data
  const creator = session.user.email || session.user.name || "super_admin"

  const override = await db.customPlanOverride.upsert({
    where: { userId },
    update: {
      maxWorkspaces: maxWorkspaces ?? null,
      maxAiCredits: maxAiCredits ?? null,
      note: note ?? null,
    },
    create: {
      userId,
      maxWorkspaces: maxWorkspaces ?? null,
      maxAiCredits: maxAiCredits ?? null,
      note: note ?? null,
      createdBy: creator,
    },
  })

  logAudit({
    userId: session.user.id,
    action: AuditAction.USER_OVERRIDE_UPDATED,
    entity: "UserQuotaOverride",
    entityId: userId,
    data: {
      targetEmail: user.email,
      maxWorkspaces: maxWorkspaces ?? null,
      maxAiCredits: maxAiCredits ?? null,
      note: note ?? null,
    },
  })

  return NextResponse.json({ override })
})

export const DELETE = withAdminAuth(async (_request, context, { session }) => {
  const { userId } = await context.params
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true } })
  if (!user) return apiError("not_found", { message: "User tidak ditemukan" })

  await db.customPlanOverride.deleteMany({ where: { userId } })

  logAudit({
    userId: session.user.id,
    action: AuditAction.USER_OVERRIDE_UPDATED,
    entity: "UserQuotaOverride",
    entityId: userId,
    data: { targetEmail: user.email, removed: true },
  })

  return NextResponse.json({ success: true })
})
