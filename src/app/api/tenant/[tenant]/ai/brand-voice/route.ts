import { NextResponse } from "next/server"
import { withStaffAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { db } from "@/lib/database"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import {
  brandVoiceSchema,
  extractBrandVoiceFromSettings,
  getTenantBrandVoice,
} from "@/lib/content/brand-voice"
import { logAudit } from "@/lib/audit-log"

export const GET = withStaffAuth(
  async (_request, _context, { access }) => {
    const brandVoice = await getTenantBrandVoice(access.tenantId)
    return NextResponse.json({
      brandVoice,
      canEdit: isWorkspaceAdmin(access.role),
    })
  },
  { minRole: "viewer" },
)

export const PUT = withStaffAuth(
  async (request, _context, { access, session }) => {
    const parsed = await readJson(request, brandVoiceSchema)
    if (!parsed.ok) return parsed.response

    const tenant = await db.tenant.findUnique({
      where: { id: access.tenantId },
      select: { id: true, settings: true },
    })
    if (!tenant) {
      return apiError("not_found", { message: "Workspace tidak ditemukan." })
    }

    const existingSettings =
      tenant.settings && typeof tenant.settings === "object" && !Array.isArray(tenant.settings)
        ? (tenant.settings as Record<string, unknown>)
        : {}

    const nextSettings = {
      ...existingSettings,
      brandVoice: parsed.data,
    }

    await db.tenant.update({
      where: { id: tenant.id },
      data: { settings: nextSettings as any },
    })

    logAudit({
      action: "brand_voice.update",
      entity: "TenantSettings",
      entityId: tenant.id,
      tenantId: tenant.id,
      userId: session.user.id,
      data: {
        tone: parsed.data.tone,
        language: parsed.data.language,
        forbiddenTermsCount: parsed.data.forbiddenTerms.length,
      },
    })

    return NextResponse.json({
      brandVoice: extractBrandVoiceFromSettings(nextSettings),
      canEdit: true,
    })
  },
  { minRole: "admin" },
)
