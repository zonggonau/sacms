/**
 * POST /api/admin/proposals/[id]/letter
 * - issue:  gives the offer its permanent number and date and locks its contents.
 * - revise: unlocks an issued offer; it keeps its number and becomes "Revisi n".
 */
import { NextResponse } from "next/server"
import { z } from "zod"
import { db, type Prisma } from "@/lib/database"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { findMissingForIssue, nextLetterNumber, type ProposalOffer } from "@/lib/proposal-document"
import { getCompanyProfile } from "@/lib/proposal-company-profile"
import { PROPOSAL_PEOPLE_INCLUDE } from "@/lib/proposal-stages"

const ActionSchema = z.object({ action: z.enum(["issue", "revise"]) })

function isDuplicateNumber(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002"
}

export const POST = withAdminAuth(
  async (request, context, { session }) => {
    const { id } = await context.params
    const body = await readJson(request, ActionSchema)
    if (!body.ok) return body.response

    const existing = await db.proposal.findUnique({ where: { id } })
    if (!existing) return apiError("not_found", { message: "Penawaran tidak ditemukan." })

    let message: string
    if (body.data.action === "revise") {
      // The condition on issuedAt keeps a double click from adding two revisions.
      const { count } = await db.proposal.updateMany({
        where: { id, issuedAt: { not: null } },
        data: { issuedAt: null, revision: { increment: 1 } },
      })
      if (count === 0) return apiError("validation", { message: "Surat ini belum diterbitkan." })
      message = `Surat ${existing.letterNumber} dibuka untuk revisi ${existing.revision + 1}.`
    } else {
      if (existing.issuedAt) return apiError("validation", { message: "Surat ini sudah diterbitkan." })
      const company = await getCompanyProfile()
      const offer = existing.offer as ProposalOffer | null
      const missing = findMissingForIssue({ ...existing, offer }, company)
      if (missing.length > 0) {
        return apiError("validation", { message: `Lengkapi dulu: ${missing.join("; ")}.`, details: { missing } })
      }

      const now = new Date()
      let letterNumber = existing.letterNumber
      for (let attempt = 0; ; attempt++) {
        if (!existing.letterNumber) {
          const used = await db.proposal.findMany({
            where: { letterNumber: { not: null } },
            select: { letterNumber: true },
          })
          letterNumber = nextLetterNumber(used.map((row) => row.letterNumber as string), now)
        }
        try {
          const { count } = await db.proposal.updateMany({
            // updatedAt: what was checked above must be what gets locked.
            where: { id, issuedAt: null, updatedAt: existing.updatedAt },
            data: {
              letterNumber,
              issuedAt: now,
              offer: { ...offer, issuer: company } as unknown as Prisma.InputJsonValue,
            },
          })
          if (count === 0) {
            return apiError("validation", { message: "Penawaran baru saja diubah. Muat ulang, lalu terbitkan lagi." })
          }
          break
        } catch (error) {
          // Someone else took this number in the same moment: take the next one.
          if (!isDuplicateNumber(error) || attempt >= 4) throw error
        }
      }
      message = `Surat ${letterNumber}${existing.revision > 0 ? ` revisi ${existing.revision}` : ""} diterbitkan.`
    }

    await db.proposalActivity.create({ data: { proposalId: id, authorId: session.user.id, type: "note", message } })
    logAudit({
      userId: session.user.id,
      action: AuditAction.PROPOSAL_UPDATED,
      entity: "Proposal",
      entityId: id,
      data: { letter: body.data.action },
    })

    const proposal = await db.proposal.findUnique({
      where: { id },
      include: {
        ...PROPOSAL_PEOPLE_INCLUDE,
        activities: { orderBy: { createdAt: "desc" }, include: { author: PROPOSAL_PEOPLE_INCLUDE.createdBy } },
      },
    })
    return NextResponse.json({ proposal })
  },
  { allowRoles: ["employee"] },
)
