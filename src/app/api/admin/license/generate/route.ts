/**
 * POST /api/admin/license/generate
 * Generate a new RSA-signed enterprise license key (super_admin only).
 */
import crypto from "crypto"
import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { generateLicenseKey } from "@/lib/license"
import { UNLIMITED_WORKSPACES } from "@/lib/license-packages"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"

const INT4_MAX = 2_147_483_647

const generateLicenseSchema = z.object({
  customerName: z.string().trim().min(1, "Nama pelanggan wajib diisi").max(200),
  customerEmail: z
    .union([z.string().trim().toLowerCase().email("Format email kontak tidak valid").max(200), z.literal("")])
    .optional()
    .nullable(),
  organization: z.string().trim().max(200).optional().nullable(),
  type: z.enum(["enterprise", "partner", "trial"]).default("enterprise"),
  expiresAt: z.string().min(1, "Tanggal kadaluarsa wajib diisi"),
  features: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  storageGb: z.number().int().min(1).max(INT4_MAX).nullable().optional(),
  aiCredits: z.number().int().min(1).max(INT4_MAX).nullable().optional(),
  maxInstances: z.number().int().min(1).max(1000).optional(),
  maxWorkspaces: z.number().int().min(1).max(INT4_MAX).nullable().optional(),
  priceIdr: z.number().int().min(0).max(INT4_MAX).nullable().optional(),
})

export const POST = withAdminAuth(
  async (request, _context, { session }) => {
    const parsed = await readJson(request, generateLicenseSchema)
    if (!parsed.ok) return parsed.response

    const {
      customerName,
      organization,
      type,
      expiresAt,
      features,
      storageGb,
      aiCredits,
      maxInstances,
      maxWorkspaces,
      priceIdr,
    } = parsed.data

    const customerEmail = parsed.data.customerEmail ? parsed.data.customerEmail.trim().toLowerCase() : null
    const orgValue = organization?.trim() || null

    const expDate = new Date(expiresAt)
    if (Number.isNaN(expDate.getTime())) {
      return apiError("validation", { message: "Format tanggal kadaluarsa (expiresAt) tidak valid." })
    }
    if (expDate.getTime() <= Date.now()) {
      return apiError("validation", { message: "Tanggal kadaluarsa lisensi harus di masa depan." })
    }

    const storageGbValue = storageGb ?? undefined
    const aiCreditsValue = aiCredits ?? undefined
    const maxWorkspacesValue = maxWorkspaces ?? undefined
    const maxInstancesValue = maxInstances ?? 1
    const priceIdrValue = priceIdr ?? undefined
    const featureList = features && features.length > 0
      ? features
      : ["self-host", ...((maxWorkspaces ?? 0) >= UNLIMITED_WORKSPACES ? ["unlimited-workspaces"] : [])]

    // Generate RSA-signed license key
    const licenseKey = generateLicenseKey({
      sub: `ent_${crypto.randomUUID().slice(0, 8)}`,
      name: customerName,
      email: customerEmail ?? undefined,
      org: orgValue ?? undefined,
      type,
      features: featureList,
      storageGb: storageGbValue,
      aiCredits: aiCreditsValue,
      maxWorkspaces: maxWorkspacesValue,
      exp: Math.floor(expDate.getTime() / 1000),
    })

    // Store in DB
    const license = await db.enterpriseLicense.create({
      data: {
        licenseKey,
        customerName,
        customerEmail,
        organization: orgValue,
        type,
        features: featureList,
        storageGb: storageGbValue ?? null,
        aiCredits: aiCreditsValue ?? null,
        maxWorkspaces: maxWorkspacesValue ?? null,
        priceIdr: priceIdrValue ?? null,
        maxInstances: maxInstancesValue,
        expiresAt: expDate,
        createdBy: session.user.email,
      },
    })

    logAudit({
      userId: session.user.id,
      action: AuditAction.LICENSE_GENERATED,
      entity: "EnterpriseLicense",
      entityId: license.id,
      data: {
        customerName,
        customerEmail,
        organization: orgValue,
        type,
        storageGb: storageGbValue ?? null,
        aiCredits: aiCreditsValue ?? null,
        maxWorkspaces: maxWorkspacesValue ?? null,
        priceIdr: priceIdrValue ?? null,
        maxInstances: license.maxInstances,
        expiresAt: expDate.toISOString(),
      },
    })

    return NextResponse.json({
      id: license.id,
      licenseKey,
      customerName: license.customerName,
      customerEmail: license.customerEmail,
      organization: license.organization,
      type: license.type,
      storageGb: license.storageGb,
      aiCredits: license.aiCredits,
      maxWorkspaces: license.maxWorkspaces,
      priceIdr: license.priceIdr,
      maxInstances: license.maxInstances,
      expiresAt: license.expiresAt,
    })
  },
)
