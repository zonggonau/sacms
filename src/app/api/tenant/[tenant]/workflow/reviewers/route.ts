import { NextResponse } from "next/server"
import { db, getTenantDb } from "@/lib/database"
import { checkPermission, hasPermission, PERMISSIONS } from "@/lib/rbac"
import { assignReviewers, getReviewAssignments, submitReview } from "@/lib/content-workflow"
import { triggerWebhooks, WebhookEvents } from "@/lib/webhooks"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { invalidateContentCaches } from "@/lib/content/entry-service"
import { z } from "zod/v4"

const assignReviewersBodySchema = z.object({
  entryId: z.string().min(1),
  reviewers: z
    .array(
      z.object({
        userId: z.string().min(1),
        name: z.string().max(200).optional(),
      }),
    )
    .max(20),
})

const submitReviewBodySchema = z.object({
  entryId: z.string().min(1),
  decision: z.enum(["approved", "rejected"]),
  comment: z.string().max(2000).optional(),
})

async function findTenantEntry(tenantSlug: string, tenantId: string, entryId: string) {
  const tenantDb = await getTenantDb(tenantSlug)
  const entry = await tenantDb.contentEntry.findFirst({
    where: { id: entryId, tenantId, deletedAt: null },
    select: { id: true, status: true, contentType: { select: { slug: true } } },
  })
  return { tenantDb, entry }
}

/** GET ?entryId=… — reviewers assigned to an entry. */
export const GET = withStaffAuth(async (request, context, { access }) => {
  const { tenant: tenantSlug } = await context.params
  const entryId = new URL(request.url).searchParams.get("entryId")
  if (!entryId) return apiError("validation", { message: "entryId is required" })

  const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
  if (!rbac.allowed) return apiError("forbidden", { message: "Missing content.read permission" })

  const { tenantDb, entry } = await findTenantEntry(tenantSlug, access.tenantId, entryId)
  if (!entry) return apiError("not_found", { message: "Entry not found" })

  return NextResponse.json(
    { reviewers: await getReviewAssignments(entryId, tenantDb) },
    { headers: { "Cache-Control": "private, no-store" } },
  )
})

/** POST — assign reviewers to an entry (admin/owner). */
export const POST = withStaffAuth(
  async (request, context, { access, session }) => {
    const { tenant: tenantSlug } = await context.params
    const parsed = await readJson(request, assignReviewersBodySchema)
    if (!parsed.ok) return parsed.response
    const { entryId, reviewers } = parsed.data

    const normalizedReviewers = reviewers.map((r) => ({
      userId: r.userId,
      name: r.name ? r.name.trim().slice(0, 200) : undefined,
    }))

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_UPDATE)
    if (!rbac.allowed) return apiError("forbidden", { message: "Missing content.update permission" })

    const { tenantDb, entry } = await findTenantEntry(tenantSlug, access.tenantId, entryId)
    if (!entry) return apiError("not_found", { message: "Entry not found" })
    if (!["DRAFT", "IN_REVIEW"].includes(entry.status)) {
      return apiError("conflict", {
        message: "Reviewers can only be changed while content is Draft or In Review",
      })
    }

    const reviewerIds = [...new Set(normalizedReviewers.map((r) => r.userId))]
    if (reviewerIds.length !== normalizedReviewers.length) {
      return apiError("validation", { message: "A reviewer can only be assigned once" })
    }

    const validReviewerCount = await db.tenantMember.count({
      where: { tenantId: access.tenantId, userId: { in: reviewerIds }, role: { not: "viewer" } },
    })
    if (validReviewerCount !== reviewerIds.length) {
      return apiError("validation", {
        message: "Every reviewer must be an active, non-viewer member of this workspace",
      })
    }

    const reviewerAccess = await Promise.all(
      reviewerIds.map((userId) => hasPermission(userId, access.tenantId, PERMISSIONS.CONTENT_READ)),
    )
    if (reviewerAccess.some((allowed) => !allowed)) {
      return apiError("validation", { message: "Every reviewer must have content.read permission" })
    }

    await assignReviewers(entry.id, normalizedReviewers, session.user.id, tenantDb)
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.CONTENT_UPDATED,
      entity: "content_review_assignment",
      entityId: entry.id,
      data: { reviewerIds },
    })
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)

/** PATCH — submit the current reviewer's decision. */
export const PATCH = withStaffAuth(async (request, context, { access, session }) => {
  const { tenant: tenantSlug } = await context.params

  const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
  if (!rbac.allowed) return apiError("forbidden", { message: "Missing content.read permission" })

  const parsed = await readJson(request, submitReviewBodySchema)
  if (!parsed.ok) return parsed.response
  const entryId = parsed.data.entryId
  const decision = parsed.data.decision
  const comment = parsed.data.comment ? parsed.data.comment.trim().slice(0, 2000) : undefined

  const { tenantDb, entry } = await findTenantEntry(tenantSlug, access.tenantId, entryId)
  if (!entry) return apiError("not_found", { message: "Entry not found" })
  if (entry.status !== "IN_REVIEW") {
    return apiError("conflict", {
      message: "Review decisions are only accepted while content is In Review",
    })
  }

  try {
    const result = await submitReview(entry.id, session.user.id, decision, comment, tenantDb)
    let nextStatus: any = entry.status
    if (result.allApproved || result.rejected) {
      nextStatus = result.allApproved ? "APPROVED" : "REJECTED"
      const updated = await tenantDb.contentEntry.updateMany({
        where: { id: entry.id, tenantId: access.tenantId, status: "IN_REVIEW", deletedAt: null },
        data: { status: nextStatus, reviewComment: comment || null },
      })
      if (updated.count > 0) {
        triggerWebhooks(access.tenantId, WebhookEvents.CONTENT_UPDATED, {
          entry: { id: entry.id, contentType: entry.contentType?.slug ?? null, status: nextStatus },
        }).catch(() => {})
        if (entry.contentType?.slug) {
          await invalidateContentCaches(access.tenant.slug, entry.contentType.slug, access.tenantId)
        }
      }
    }

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: AuditAction.CONTENT_UPDATED,
      entity: "content_review",
      entityId: entry.id,
      data: { decision, nextStatus, comment: comment || null },
    })

    return NextResponse.json(
      { success: true, ...result, status: nextStatus },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (error) {
    // submitReview throws domain errors ("not your turn", "already decided") — surface as 409.
    const message = error instanceof Error ? error.message : "Review failed"
    if (
      message.includes("turn") ||
      message.includes("pending review") ||
      message.includes("already been decided")
    ) {
      return apiError("conflict", { message })
    }
    throw error
  }
})
