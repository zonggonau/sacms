/**
 * GET/PATCH/DELETE /api/admin/proposals/[id]
 * A single Penawaran record.
 * - PATCH validates `assignedToId` against staff users and logs `PROPOSAL_UPDATED`.
 * - DELETE is restricted to `super_admin` OR the proposal's own `createdById`
 *   while still in `"draft"` stage (prevents employees from deleting `won` or
 *   other staff members' active deals).
 */
import { NextResponse } from "next/server"
import { db, type Prisma } from "@/lib/database"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { isValidStage, PROPOSAL_PEOPLE_INCLUDE, TERMINAL_STAGES } from "@/lib/proposal-stages"
import { LETTER_FIELDS, MAX_VALUE_IDR, OfferSchema, offerTotal, rupiah } from "@/lib/proposal-document"
import { z } from "zod"

const ALLOW_ROLES = ["employee"]
const ASSIGNABLE_STAFF_ROLES = ["super_admin", "employee"]

export const GET = withAdminAuth(
  async (_request, context) => {
    const { id } = await context.params
    const proposal = await db.proposal.findUnique({
      where: { id },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        createdBy: { select: { id: true, name: true, email: true } },
        activities: {
          orderBy: { createdAt: "desc" },
          include: { author: { select: { id: true, name: true, email: true } } },
        },
      },
    })
    if (!proposal) return apiError("not_found", { message: "Penawaran tidak ditemukan." })
    return NextResponse.json({ proposal })
  },
  { allowRoles: ALLOW_ROLES }
)

const PatchSchema = z.object({
  institutionName: z.string().trim().min(1).max(255).optional(),
  institutionType: z.string().trim().max(100).nullable().optional(),
  contactName: z.string().trim().max(255).nullable().optional(),
  contactEmail: z.string().trim().email().max(255).nullable().optional().or(z.literal("")),
  contactPhone: z.string().trim().max(50).nullable().optional(),
  estimatedValueIdr: z.number().int().min(0).max(MAX_VALUE_IDR).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  assignedToId: z.string().trim().nullable().optional(),
  stage: z.string().trim().optional(),
  lostReason: z.string().trim().max(1000).nullable().optional(),
  demoUrl: z.string().trim().url().max(2000).nullable().optional().or(z.literal("")),
  featuresText: z.string().trim().max(2000).nullable().optional(),
  offer: OfferSchema.optional(),
})

export const PATCH = withAdminAuth(
  async (request, context, { session }) => {
    const { id } = await context.params
    const existing = await db.proposal.findUnique({ where: { id } })
    if (!existing) return apiError("not_found", { message: "Penawaran tidak ditemukan." })

    const body = await readJson(request, PatchSchema)
    if (!body.ok) return body.response
    const data = body.data

    if (existing.issuedAt && LETTER_FIELDS.some((field) => data[field] !== undefined)) {
      return apiError("validation", {
        message: "Surat sudah diterbitkan dan isinya terkunci. Buat revisi untuk mengubahnya.",
      })
    }

    // Once the work is itemised, the pipeline value follows the letter.
    if (data.offer?.items.length) {
      const total = offerTotal(data.offer.items)
      if (total > MAX_VALUE_IDR) {
        return apiError("validation", { message: `Total penawaran melebihi batas ${rupiah(MAX_VALUE_IDR)}.` })
      }
      data.estimatedValueIdr = total
    }

    const newStage = data.stage
    if (newStage !== undefined && !isValidStage(newStage)) {
      return apiError("validation", { message: "Stage tidak valid." })
    }

    if (data.assignedToId !== undefined && data.assignedToId !== null && data.assignedToId !== "") {
      const assignee = await db.user.findUnique({
        where: { id: data.assignedToId },
        select: { id: true, role: true },
      })
      if (!assignee || !ASSIGNABLE_STAFF_ROLES.includes(assignee.role)) {
        return apiError("validation", { message: "PIC (assignedToId) bukan akun staf yang valid." })
      }
    }

    const stageChanged = newStage !== undefined && newStage !== existing.stage

    const updated = await db.proposal.update({
      where: { id },
      data: {
        ...(data.institutionName !== undefined ? { institutionName: data.institutionName } : {}),
        ...(data.institutionType !== undefined ? { institutionType: data.institutionType } : {}),
        ...(data.contactName !== undefined ? { contactName: data.contactName } : {}),
        ...(data.contactEmail !== undefined ? { contactEmail: data.contactEmail || null } : {}),
        ...(data.contactPhone !== undefined ? { contactPhone: data.contactPhone } : {}),
        ...(data.estimatedValueIdr !== undefined ? { estimatedValueIdr: data.estimatedValueIdr } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.assignedToId !== undefined ? { assignedToId: data.assignedToId || null } : {}),
        ...(data.lostReason !== undefined ? { lostReason: data.lostReason } : {}),
        ...(data.demoUrl !== undefined ? { demoUrl: data.demoUrl || null } : {}),
        ...(data.featuresText !== undefined ? { featuresText: data.featuresText } : {}),
        ...(data.offer !== undefined ? { offer: data.offer as Prisma.InputJsonValue } : {}),
        ...(stageChanged && newStage
          ? {
              stage: newStage,
              closedAt: TERMINAL_STAGES.includes(newStage) ? new Date() : null,
            }
          : {}),
      },
      include: PROPOSAL_PEOPLE_INCLUDE,
    })

    if (stageChanged) {
      await db.proposalActivity.create({
        data: {
          proposalId: id,
          authorId: session.user.id,
          type: "status_change",
          fromStage: existing.stage,
          toStage: newStage,
          message: newStage === "lost" ? data.lostReason || null : null,
        },
      })
    }

    logAudit({
      userId: session.user.id,
      action: AuditAction.PROPOSAL_UPDATED,
      entity: "Proposal",
      entityId: id,
      data: {
        changedFields: Object.keys(data),
        ...(stageChanged ? { fromStage: existing.stage, toStage: newStage } : {}),
      },
    })

    return NextResponse.json({ proposal: updated })
  },
  { allowRoles: ALLOW_ROLES }
)

export const DELETE = withAdminAuth(
  async (_request, context, { session }) => {
    const { id } = await context.params
    const existing = await db.proposal.findUnique({ where: { id } })
    if (!existing) return apiError("not_found", { message: "Penawaran tidak ditemukan." })

    const isSuperAdmin = session.user.role === "super_admin"
    const isDraftCreator = existing.createdById === session.user.id && existing.stage === "draft"
    if (!isSuperAdmin && !isDraftCreator) {
      return apiError("forbidden", {
        message: "Hanya Super Admin yang dapat menghapus penawaran aktif/selesai. Staf hanya dapat menghapus draft miliknya sendiri.",
      })
    }

    if (existing.letterNumber) {
      return apiError("validation", {
        message: `Penawaran bernomor ${existing.letterNumber} disimpan sebagai arsip dan tidak dapat dihapus. Ubah tahapnya menjadi Tidak Berlanjut.`,
      })
    }

    await db.proposal.delete({ where: { id } })

    logAudit({
      userId: session.user.id,
      action: AuditAction.PROPOSAL_DELETED,
      entity: "Proposal",
      entityId: id,
      data: { institutionName: existing.institutionName, stage: existing.stage },
    })

    return NextResponse.json({ success: true })
  },
  { allowRoles: ALLOW_ROLES }
)
