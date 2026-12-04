/**
 * POST /api/user/license/activate
 * Activate an enterprise license key on the CALLER's own ACCOUNT (not a workspace).
 */
import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { parseLicenseKey, isLicenseExpired, upsertLicenseCache, getLicenseFromDb } from "@/lib/license"
import { db } from "@/lib/database"
import { apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"
import { z } from "zod/v4"

export const dynamic = "force-dynamic"

const ActivateSchema = z.object({ licenseKey: z.string().trim().min(1).max(8000) })

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return apiError("unauthorized")

  const rl = await rateLimit(`user:license:activate:${session.user.id}`, { limit: 10, windowSeconds: 600 })
  if (!rl.success) {
    return apiError("rate_limited", { message: "Terlalu banyak percobaan aktivasi lisensi. Coba lagi nanti." })
  }

  const body = await readJson(request, ActivateSchema)
  if (!body.ok) return body.response
  const { licenseKey } = body.data

  // 1. Parse & verify RSA signature
  const { payload, error } = parseLicenseKey(licenseKey)
  if (!payload) {
    return apiError("validation", { message: error || "Invalid license key" })
  }

  // 2. Check expiry
  if (isLicenseExpired(payload)) {
    return apiError("validation", { message: "This license key has expired" })
  }

  // 2b. Check local DB issuing record (authoritative on SaaS issuing servers)
  const dbRecord = await getLicenseFromDb(licenseKey).catch(() => null)
  const licenseServerUrl = process.env.LICENSE_SERVER_URL
  const isIssuingSaaS = Boolean(process.env.LICENSE_PRIVATE_KEY) && !licenseServerUrl

  if (isIssuingSaaS && !dbRecord) {
    return apiError("validation", { message: "Kunci lisensi tidak terdaftar atau telah dihapus dari sistem." })
  }
  if (dbRecord?.status === "revoked") {
    return apiError("validation", { message: "This license key has been revoked" })
  }

  // 3. Try online validation BEFORE consuming a local activation slot
  let onlineQuotas: { storageGb?: number | null; aiCredits?: number | null; maxWorkspaces?: number | null } | null = null
  if (licenseServerUrl) {
    try {
      const res = await fetch(`${licenseServerUrl}/api/enterprise/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ licenseKey }),
        signal: AbortSignal.timeout(5000),
      })

      const data = await res.json().catch(() => ({}))
      // /api/enterprise/validate returns HTTP 200 with { valid: false, status: "revoked" | "expired" }
      if (!res.ok || data?.valid === false || data?.status === "revoked" || data?.status === "expired") {
        return apiError("validation", {
          message: data?.error || "License validation failed on license server",
        })
      }
      onlineQuotas = {
        storageGb: data?.storageGb,
        aiCredits: data?.aiCredits,
        maxWorkspaces: data?.maxWorkspaces,
      }
    } catch {
      console.warn("[License] License server unreachable, activating offline")
    }
  }

  // 2c. One license, one account (dbRecord.maxInstances, default 1)
  if (dbRecord) {
    const slotResult = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "enterprise_licenses" WHERE id = ${dbRecord.id} FOR UPDATE`
      const existingActivation = await tx.licenseActivation.findUnique({
        where: { licenseId_userId: { licenseId: dbRecord.id, userId: session.user.id } },
      })
      if (existingActivation) return { ok: true as const }
      const activationCount = await tx.licenseActivation.count({ where: { licenseId: dbRecord.id } })
      if (activationCount >= dbRecord.maxInstances) {
        return { ok: false as const }
      }
      await tx.licenseActivation.create({
        data: { licenseId: dbRecord.id, userId: session.user.id, userEmail: session.user.email },
      })
      return { ok: true as const }
    })
    if (!slotResult.ok) {
      return apiError("validation", {
        message: "This license key is already in use by another account. Contact SaCMS to raise its account limit.",
      })
    }
  }

  // 4. Cache the license keyed by the user's own id
  const storageGb = dbRecord?.storageGb ?? onlineQuotas?.storageGb ?? payload.storageGb
  const aiCredits = dbRecord?.aiCredits ?? onlineQuotas?.aiCredits ?? payload.aiCredits
  const maxWorkspaces = dbRecord?.maxWorkspaces ?? onlineQuotas?.maxWorkspaces ?? payload.maxWorkspaces

  await upsertLicenseCache(
    {
      valid: true,
      customerName: payload.name,
      customerEmail: payload.email,
      organization: payload.org,
      type: payload.type,
      features: payload.features,
      storageGb,
      aiCredits,
      maxWorkspaces,
      expiresAt: new Date(payload.exp * 1000),
      issuedAt: new Date(payload.iat * 1000),
      daysRemaining: Math.max(0, Math.floor((payload.exp * 1000 - Date.now()) / 86_400_000)),
      status: "active",
    },
    session.user.id,
    licenseKey,
  )

  // 5. Auto-provision dedicated database for enterprise accounts if not yet configured
  let provisioningWarning: string | undefined
  if (payload.type === "enterprise") {
    const existingInfra = await db.user.findUnique({
      where: { id: session.user.id },
      select: { masterDatabaseUrl: true },
    })
    if (!existingInfra?.masterDatabaseUrl) {
      try {
        const { provisionEnterpriseDb } = await import("@/lib/enterprise-db")
        const { invalidateOwnerMasterInfraCache } = await import("@/lib/database")
        const newDbUrl = await provisionEnterpriseDb(session.user.id, "acct")
        await db.user.update({ where: { id: session.user.id }, data: { masterDatabaseUrl: newDbUrl } })
        await invalidateOwnerMasterInfraCache(session.user.id)
        logAudit({
          userId: session.user.id,
          action: AuditAction.SETTINGS_UPDATED,
          entity: "UserMasterInfra",
          data: { autoProvisioned: true },
        })
      } catch (err) {
        console.error("[License] Auto-provisioning a dedicated database failed — account stays on the shared DB:", err)
        logAudit({
          userId: session.user.id,
          action: AuditAction.SETTINGS_UPDATED,
          entity: "UserMasterInfraProvisioningFailed",
          data: { error: err instanceof Error ? err.message : String(err) },
        })
        provisioningWarning =
          "Lisensi aktif, tapi database khusus gagal dibuat otomatis — workspace Anda tetap berjalan di database bersama SaCMS untuk saat ini. Coba lagi nanti atau hubungi support."
      }
    }
  }

  return NextResponse.json({
    success: true,
    message: "License activated successfully",
    customerName: payload.name,
    type: payload.type,
    storageGb,
    aiCredits,
    maxWorkspaces,
    expiresAt: new Date(payload.exp * 1000),
    daysRemaining: Math.max(0, Math.floor((payload.exp * 1000 - Date.now()) / 86_400_000)),
    ...(provisioningWarning ? { provisioningWarning } : {}),
  })
}
