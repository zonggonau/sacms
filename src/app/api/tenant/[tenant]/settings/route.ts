import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { updateTenantSettingsSchema } from "@/lib/validations"
import { INSTANCE_LICENSE_ID, isEnterpriseTenant } from "@/lib/license"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { parseCorsOrigins, readWorkspaceApiPolicy } from "@/lib/workspace-api-policy"

// GET /api/tenant/[tenant]/settings - Get tenant settings
export const GET = withStaffAuth(async (_request, _context, { access, session }) => {
    // Secrets (DB DSN, storage keys, SMTP password, API key) are only handed
    // to the workspace owner; a plain admin sees them masked.
    const canSeeSecrets = access.role === "owner" || session.user.role === "super_admin"
    const mask = (v: string) => (v ? "••••••••" : "")

    const tenant = await db.tenant.findUnique({
      where: { id: access.tenantId },
      include: {
        subscriptions: {
          where: { status: { in: ["active", "trialing"] } },
          orderBy: { currentPeriodEnd: "desc" },
          take: 1
        }
      }
    })

    if (!tenant) {
      return apiError("not_found", { message: "Tenant not found" })
    }

    // Get tenant-only settings (never leak global tenantId: null platform SMTP/secrets!)
    const settings = await db.setting.findMany({
      where: { tenantId: tenant.id },
    })

    // Get API key
    const apiKeys = await db.apiKey.findMany({
      where: { tenantId: tenant.id },
      orderBy: { createdAt: "desc" },
      take: 1
    })
    const defaultApiKey = apiKeys.length > 0 ? apiKeys[0].key : ""

    // Build settings object
    const settingsMap: Record<string, string> = {}
    settings.forEach((s) => {
      settingsMap[s.key] = s.value
      if (s.key.startsWith(`${tenant.id}_`)) {
        const rawKey = s.key.slice(`${tenant.id}_`.length)
        settingsMap[rawKey] = s.value
      }
    })
    const publicApi = readWorkspaceApiPolicy(tenant.id, settings.filter((row) => row.tenantId === tenant.id))

    const sub = tenant.subscriptions[0]
    let daysRemaining: number | null = null
    
    if (sub?.currentPeriodEnd) {
      const diff = new Date(sub.currentPeriodEnd).getTime() - Date.now()
      daysRemaining = Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
    }

    let isEnterprise = await isEnterpriseTenant(INSTANCE_LICENSE_ID, session.user.id)
    if (!isEnterprise) {
      isEnterprise = await isEnterpriseTenant(tenant.id, session.user.id)
    }

    // Also consider enterprise if plan is enterprise/postgres, user is super admin, or custom DB is configured
    if (!isEnterprise) {
      const planLower = (tenant.plan || "").toLowerCase()
      if (
        planLower.includes("enterprise") ||
        planLower.includes("postgres") ||
        session.user.role === "super_admin" ||
        !!tenant.databaseUrl
      ) {
        isEnterprise = true
      }
    }

    return NextResponse.json({
      settings: {
        id: tenant.id,
        name: tenant.name,
        description: tenant.description,
        plan: tenant.plan,
        status: tenant.status,
        subscriptionStatus: sub?.status || null,
        daysRemaining,
        isEnterprise,
        // API settings with defaults — never return the stored SHA-256 hash
        apiKey: defaultApiKey ? mask(defaultApiKey) : "",
        apiVersion: "v1",
        rateLimiting: publicApi.rateLimiting,
        requestsPerMinute: publicApi.requestsPerMinute,
        burstLimit: publicApi.burstLimit,
        corsOrigins: publicApi.corsOrigins,
        previewUrl: settingsMap.previewUrl || "",
        // Email settings
        smtpHost: settingsMap.smtpHost || "",
        smtpPort: settingsMap.smtpPort || "",
        smtpUser: settingsMap.smtpUser || "",
        smtpPassword: canSeeSecrets ? settingsMap.smtpPassword || "" : mask(settingsMap.smtpPassword || ""),
        fromEmail: settingsMap.fromEmail || "",
        fromName: settingsMap.fromName || "",
        // Security settings
        twoFactorRequired: false,
        ipWhitelist: false,
        allowedIps: "",
        auditLogging: true,
      },
    })
}, { minRole: "admin" })

// PUT /api/tenant/[tenant]/settings - Update tenant settings
export const PUT = withStaffAuth(
  async (request, _context, { access, session }) => {
    const tenant = await db.tenant.findUnique({ where: { id: access.tenantId } })
    if (!tenant) {
      return apiError("not_found", { message: "Tenant not found" })
    }

    const result = await validateBody(request, updateTenantSettingsSchema)
    if ("error" in result) return result.error
    const body = result.data
    const {
      name,
      description,
      apiVersion,
      rateLimiting,
      requestsPerMinute,
      burstLimit,
      corsOrigins,
      twoFactorRequired,
      ipWhitelist,
      allowedIps,
      auditLogging,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPassword,
      fromEmail,
      fromName,
      previewUrl,
    } = body

    if (twoFactorRequired || ipWhitelist || allowedIps?.trim()) {
      return apiError("validation", { message: "2FA dan pembatasan IP per workspace belum tersedia." })
    }
    if (auditLogging === false) {
      return apiError("validation", { message: "Pencatatan audit workspace selalu aktif." })
    }
    if (apiVersion && apiVersion !== "v1") {
      return apiError("validation", { message: "Versi API aktif adalah v1." })
    }
    let normalizedCorsOrigins: string | undefined
    if (corsOrigins !== undefined) {
      try {
        normalizedCorsOrigins = parseCorsOrigins(corsOrigins || "").join("\n")
      } catch {
        return apiError("validation", { message: "Masukkan origin HTTP(S) yang lengkap, tanpa path atau wildcard." })
      }
    }

    // Update tenant basic info
    const tenantUpdateData: Record<string, any> = {}
    if (name !== undefined && name.trim() !== "") tenantUpdateData.name = name.trim()
    if (description !== undefined) tenantUpdateData.description = description || null

    // Update settings in Setting model
    const settingsToUpdate: Record<string, string> = {}
    
    if (rateLimiting !== undefined) settingsToUpdate.rateLimiting = String(rateLimiting)
    if (requestsPerMinute !== undefined) settingsToUpdate.requestsPerMinute = String(requestsPerMinute)
    if (burstLimit !== undefined) settingsToUpdate.burstLimit = String(burstLimit)
    if (normalizedCorsOrigins !== undefined) settingsToUpdate.corsOrigins = normalizedCorsOrigins
    if (previewUrl !== undefined) settingsToUpdate.previewUrl = String(previewUrl || "")
    if (smtpHost !== undefined) settingsToUpdate.smtpHost = String(smtpHost || "")
    if (smtpPort !== undefined) settingsToUpdate.smtpPort = String(smtpPort || "")
    if (smtpUser !== undefined) settingsToUpdate.smtpUser = String(smtpUser || "")
    if (smtpPassword !== undefined) settingsToUpdate.smtpPassword = String(smtpPassword || "")
    if (fromEmail !== undefined) settingsToUpdate.fromEmail = String(fromEmail || "")
    if (fromName !== undefined) settingsToUpdate.fromName = String(fromName || "")

    await db.$transaction(async (tx) => {
      if (Object.keys(tenantUpdateData).length > 0) {
        await tx.tenant.update({ where: { id: tenant.id }, data: tenantUpdateData })
      }
      for (const [key, value] of Object.entries(settingsToUpdate)) {
        await tx.setting.upsert({
          where: { key: `${tenant.id}_${key}` },
          create: { key: `${tenant.id}_${key}`, value, tenantId: tenant.id },
          update: { value },
        })
      }
    })

    logAudit({
      tenantId: tenant.id,
      userId: session.user.id,
      action: AuditAction.SETTINGS_UPDATED,
      entity: "TenantSettings",
      entityId: tenant.id,
      data: {
        updatedFields: [...Object.keys(tenantUpdateData), ...Object.keys(settingsToUpdate).filter((k) => k !== "smtpPassword")],
      },
    })

    return NextResponse.json({ success: true })
  },
  { minRole: "admin" },
)
