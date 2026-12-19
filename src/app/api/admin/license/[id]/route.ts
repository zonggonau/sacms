import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { LICENSE_GRACE_PERIOD_DAYS } from "@/lib/license"
import { readContract } from "@/lib/license-contract"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"

const INT4_MAX = 2_147_483_647

const PatchSchema = z
  .object({
    status: z.enum(["active", "revoked"]).optional(),
    storageGb: z.number().int().min(1).max(INT4_MAX).nullable().optional(),
    aiCredits: z.number().int().min(1).max(INT4_MAX).nullable().optional(),
    maxInstances: z.number().int().min(1).max(1000).optional(),
    maxWorkspaces: z.number().int().min(1).max(INT4_MAX).nullable().optional(),
    priceIdr: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.storageGb !== undefined ||
      data.aiCredits !== undefined ||
      data.maxInstances !== undefined ||
      data.maxWorkspaces !== undefined ||
      data.priceIdr !== undefined,
    {
      message: "Provide at least one of status, storageGb, aiCredits, maxInstances, maxWorkspaces, or priceIdr",
    },
  )

// PATCH /api/admin/license/[id] - revoke/reactivate a license, and/or adjust quotas & maxInstances
export const PATCH = withAdminAuth(async (request, context, { session }) => {
  const { id } = await context.params

  const license = await db.enterpriseLicense.findUnique({ where: { id } })
  if (!license) return apiError("not_found", { message: "License not found" })

  const body = await readJson(request, PatchSchema)
  if (!body.ok) return body.response
  const { status, storageGb, aiCredits, maxInstances, maxWorkspaces, priceIdr } = body.data

  const data: {
    status?: string
    storageGb?: number | null
    aiCredits?: number | null
    maxInstances?: number
    maxWorkspaces?: number | null
    priceIdr?: number | null
  } = {}
  if (status !== undefined && status !== license.status) data.status = status
  if (storageGb !== undefined && storageGb !== license.storageGb) data.storageGb = storageGb
  if (aiCredits !== undefined && aiCredits !== license.aiCredits) data.aiCredits = aiCredits
  if (maxInstances !== undefined && maxInstances !== license.maxInstances) data.maxInstances = maxInstances
  if (maxWorkspaces !== undefined && maxWorkspaces !== license.maxWorkspaces) data.maxWorkspaces = maxWorkspaces
  if (priceIdr !== undefined && priceIdr !== license.priceIdr) data.priceIdr = priceIdr

  if (Object.keys(data).length === 0) {
    return NextResponse.json({
      success: true,
      status: license.status,
      storageGb: license.storageGb,
      aiCredits: license.aiCredits,
      maxInstances: license.maxInstances,
      maxWorkspaces: license.maxWorkspaces,
      priceIdr: license.priceIdr,
    })
  }

  const updated = await db.enterpriseLicense.update({ where: { id }, data })

  // Clear warm LicenseCache rows so status/quota changes take effect immediately
  await db.licenseCache.deleteMany({ where: { licenseKey: license.licenseKey } }).catch(() => {})

  const action =
    data.status === "revoked"
      ? AuditAction.LICENSE_REVOKED
      : data.status === "active"
        ? AuditAction.LICENSE_REACTIVATED
        : AuditAction.LICENSE_UPDATED

  logAudit({
    userId: session.user.id,
    action,
    entity: "EnterpriseLicense",
    entityId: id,
    data: { customerName: license.customerName, customerEmail: license.customerEmail, ...data },
  })

  return NextResponse.json({
    success: true,
    status: updated.status,
    storageGb: updated.storageGb,
    aiCredits: updated.aiCredits,
    maxInstances: updated.maxInstances,
    maxWorkspaces: updated.maxWorkspaces,
    priceIdr: updated.priceIdr,
  })
})

/**
 * GET /api/admin/license/[id]
 * - `?include=detail`: returns license metadata + activation slots WITHOUT revealing plaintext key.
 * - Default (no query): reveals plaintext licenseKey on demand (audited as LICENSE_REVEALED).
 */
export const GET = withAdminAuth(async (request, context, { session }) => {
  const { id } = await context.params
  const includeDetail = request.nextUrl.searchParams.get("include") === "detail"

  if (includeDetail) {
    const license = await db.enterpriseLicense.findUnique({
      where: { id },
      include: {
        activations: {
          orderBy: { activatedAt: "desc" },
        },
      },
    })
    if (!license) return apiError("not_found", { message: "License not found" })

    const now = new Date()
    return NextResponse.json({
      license: {
        id: license.id,
        displayKey: `...${license.licenseKey.slice(-6)}`,
        customerName: license.customerName,
        customerEmail: license.customerEmail,
        organization: license.organization,
        type: license.type,
        features: license.features,
        storageGb: license.storageGb,
        aiCredits: license.aiCredits,
        maxWorkspaces: license.maxWorkspaces,
        priceIdr: license.priceIdr,
        maxInstances: license.maxInstances,
        activationCount: license.activations.length,
        issuedAt: license.issuedAt,
        expiresAt: license.expiresAt,
        isExpired: license.expiresAt < now,
        daysRemaining: Math.max(0, Math.floor((license.expiresAt.getTime() - now.getTime()) / 86_400_000)),
        status: license.status,
        lastValidatedAt: license.lastValidatedAt,
        validatedCount: license.validatedCount,
        createdBy: license.createdBy,
        createdAt: license.createdAt,
        contractNumber: readContract(license.metadata).number,
      },
      contract: readContract(license.metadata),
      activations: license.activations,
    })
  }

  const license = await db.enterpriseLicense.findUnique({ where: { id } })
  if (!license) return apiError("not_found", { message: "License not found" })

  logAudit({
    userId: session.user.id,
    action: AuditAction.LICENSE_REVEALED,
    entity: "EnterpriseLicense",
    entityId: id,
    data: { customerName: license.customerName, customerEmail: license.customerEmail },
  })

  return NextResponse.json({ licenseKey: license.licenseKey })
})

/**
 * DELETE /api/admin/license/[id]
 * Blocks deletion of:
 * 1) Any license currently referenced by LicenseCache, Tenant.licenseKey, or LicenseActivation.
 * 2) Any revoked license whose signed RSA key has NOT yet passed expiresAt + grace period
 *    (deleting an unexpired revoked row would remove the blacklist entry and allow offline
 *    RSA validation to accept the revoked key again!).
 */
export const DELETE = withAdminAuth(async (_req, context, { session }) => {
  const { id } = await context.params

  const license = await db.enterpriseLicense.findUnique({ where: { id } })
  if (!license) return apiError("not_found", { message: "License not found" })

  const { number } = readContract(license.metadata)
  if (number) {
    return apiError("conflict", {
      message: `Lisensi dengan perjanjian nomor ${number} disimpan sebagai arsip dan tidak dapat dihapus. Gunakan Cabut lisensi.`,
    })
  }

  const graceEndMs = license.expiresAt.getTime() + LICENSE_GRACE_PERIOD_DAYS * 86_400_000
  if (license.status === "revoked" && graceEndMs > Date.now()) {
    return apiError("conflict", {
      message:
        "Lisensi berstatus dicabut yang belum melewati masa kadaluarsa (+7 hari grace) tidak boleh dihapus agar kunci RSA tetap masuk daftar blokir.",
    })
  }

  const [usedInCache, usedInTenant, activationCount] = await Promise.all([
    db.licenseCache.findFirst({ where: { licenseKey: license.licenseKey }, select: { id: true } }),
    db.tenant.findFirst({ where: { licenseKey: license.licenseKey }, select: { id: true } }),
    db.licenseActivation.count({ where: { licenseId: license.id } }),
  ])

  if (usedInCache || usedInTenant || activationCount > 0) {
    return apiError("conflict", {
      message:
        "Lisensi tidak dapat dihapus karena sedang atau pernah diaktifkan oleh pengguna/workspace. Gunakan tombol Cabut atau lepas slot aktivasi terlebih dahulu.",
    })
  }

  await db.enterpriseLicense.delete({ where: { id } })

  logAudit({
    userId: session.user.id,
    action: AuditAction.LICENSE_DELETED,
    entity: "EnterpriseLicense",
    entityId: id,
    data: { customerName: license.customerName, customerEmail: license.customerEmail },
  })

  return NextResponse.json({ success: true, message: "License deleted successfully" })
})
