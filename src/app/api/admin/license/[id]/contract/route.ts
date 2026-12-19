/**
 * /api/admin/license/[id]/contract (super_admin only)
 * PUT  saves the details of the license agreement while it is a draft.
 * POST issue:  gives it a permanent number and date and keeps a copy of the
 *              license and company data. revise: reopens it under the same number.
 */
import { NextResponse } from "next/server"
import { z } from "zod"
import { db, type Prisma } from "@/lib/database"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import {
  ContractDetailsSchema,
  findMissingForContract,
  readContract,
  toContractLicense,
  type LicenseContract,
} from "@/lib/license-contract"
import { getCompanyProfile } from "@/lib/proposal-company-profile"
import { nextLetterNumber } from "@/lib/proposal-document"

const ActionSchema = z.object({ action: z.enum(["issue", "revise"]) })

type Change = (contract: LicenseContract, tx: Prisma.TransactionClient, license: LicenseRow) => Promise<LicenseContract | string>
type LicenseRow = Prisma.EnterpriseLicenseGetPayload<object>

/** Runs one change at a time, so two people never get the same number. Returns an error message as a string. */
async function changeContract(id: string, change: Change): Promise<LicenseContract | string | null> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('license-contract'))`
    const license = await tx.enterpriseLicense.findUnique({ where: { id } })
    if (!license) return null
    const next = await change(readContract(license.metadata), tx, license)
    if (typeof next === "string") return next
    const metadata = { ...((license.metadata as object | null) ?? {}), contract: next }
    await tx.enterpriseLicense.update({
      where: { id },
      data: { metadata: metadata as unknown as Prisma.InputJsonValue },
    })
    return next
  })
}

function respond(result: LicenseContract | string | null, userId: string, id: string, change: string) {
  if (result === null) return apiError("not_found", { message: "Lisensi tidak ditemukan." })
  if (typeof result === "string") return apiError("validation", { message: result })
  logAudit({
    userId,
    action: AuditAction.LICENSE_UPDATED,
    entity: "EnterpriseLicense",
    entityId: id,
    data: { contract: change, number: result.number },
  })
  return NextResponse.json({ contract: result })
}

export const PUT = withAdminAuth(async (request, context, { session }) => {
  const { id } = await context.params
  const body = await readJson(request, ContractDetailsSchema)
  if (!body.ok) return body.response
  const result = await changeContract(id, async (contract) =>
    contract.issuedAt
      ? "Perjanjian sudah diterbitkan dan isinya terkunci. Buat revisi untuk mengubahnya."
      : { ...contract, details: body.data },
  )
  return respond(result, session.user.id, id, "save")
})

export const POST = withAdminAuth(async (request, context, { session }) => {
  const { id } = await context.params
  const body = await readJson(request, ActionSchema)
  if (!body.ok) return body.response

  if (body.data.action === "revise") {
    const result = await changeContract(id, async (contract) =>
      contract.issuedAt
        ? { details: contract.details, number: contract.number, issuedAt: null, revision: contract.revision + 1 }
        : "Perjanjian ini belum diterbitkan.",
    )
    return respond(result, session.user.id, id, "revise")
  }

  const company = await getCompanyProfile()
  const result = await changeContract(id, async (contract, tx, row) => {
    if (contract.issuedAt) return "Perjanjian ini sudah diterbitkan."
    if (row.status === "revoked") return "Lisensi ini sudah dicabut."
    const license = toContractLicense(row)
    const missing = findMissingForContract(license, contract.details, company)
    if (missing.length > 0) return `Lengkapi dulu: ${missing.join("; ")}.`

    const now = new Date()
    let number = contract.number
    if (!number) {
      const rows = await tx.enterpriseLicense.findMany({ select: { metadata: true } })
      const used = rows.map((item) => readContract(item.metadata).number).filter((value): value is string => !!value)
      number = nextLetterNumber(used, now, "PL-SACMS")
    }
    return { ...contract, number, issuedAt: now.toISOString(), license, issuer: company }
  })
  return respond(result, session.user.id, id, "issue")
})
