import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { z } from "zod"
import {
  getPlatformSettings,
  syncPlatformSettingsCache,
  type PlatformSettings,
} from "@/lib/settings"
import { maskSecretSettings, isSecretSettingKey, isUnchangedSecretValue } from "@/lib/settings-secrets"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, readJson, apiError } from "@/lib/api/route-helpers"

const ALLOWED_PLATFORM_SETTING_KEY_LIST = [
  "siteName",
  "siteDetail",
  "siteTagline",
  "siteUrl",
  "globalTenantId",
  "registrationMode",
  "defaultUserPlan",
  "maxWorkspacesPerUser",
  "autoProvisionSeedData",
  "defaultStorageLimitMb",
  "maintenanceMode",
  "maintenanceMessage",
  "maintenanceIpWhitelist",
  "apiRateLimitPerMinute",
  "ipBlacklist",
  "webhookMaxRetries",
  "maxUploadFileSizeMb",
  "allowedFileExtensions",
  "autoWebpConvert",
  "autoGenerateThumbnails",
  "aiGatewayApiKey",
  "aiGatewayBaseUrl",
  "vercelAccessToken",
  "vercelTeamId",
  "aiSdkDefaultModel",
  "freePlanAiMonthlyWords",
  "resendApiKey",
  "resendFrom",
  "smtpHost",
  "smtpPort",
  "smtpSecure",
  "smtpUser",
  "smtpPass",
  "smtpFrom",
  "midtransMode",
  "midtransServerKey",
  "midtransClientKey",
  "auditLogRetentionDays",
  "apiLogRetentionDays",
] as const satisfies readonly (keyof PlatformSettings)[]

const ALLOWED_PLATFORM_SETTING_KEYS = new Set<string>(ALLOWED_PLATFORM_SETTING_KEY_LIST)

const BOOLEAN_SETTINGS = new Set<keyof PlatformSettings>([
  "autoProvisionSeedData",
  "maintenanceMode",
  "autoWebpConvert",
  "autoGenerateThumbnails",
  "smtpSecure",
])

const NUMERIC_BOUNDS: Partial<Record<keyof PlatformSettings, { min: number; max: number }>> = {
  maxWorkspacesPerUser: { min: 1, max: 1000 },
  defaultStorageLimitMb: { min: 10, max: 1048576 },
  apiRateLimitPerMinute: { min: 10, max: 100000 },
  webhookMaxRetries: { min: 0, max: 20 },
  maxUploadFileSizeMb: { min: 1, max: 2048 },
  freePlanAiMonthlyWords: { min: 0, max: 10000000 },
  smtpPort: { min: 1, max: 65535 },
  auditLogRetentionDays: { min: 1, max: 3650 },
  apiLogRetentionDays: { min: 1, max: 365 },
}

const URL_SETTINGS = new Set<keyof PlatformSettings>(["siteUrl", "aiGatewayBaseUrl"])

const ENUM_SETTINGS: Partial<Record<keyof PlatformSettings, readonly string[]>> = {
  registrationMode: ["open", "invite_only", "closed"],
  midtransMode: ["sandbox", "production"],
}

function isValidHttpUrl(raw: string): boolean {
  if (!raw.trim()) return true
  try {
    const parsed = new URL(raw.trim())
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    return false
  }
}

// GET /api/admin/settings - all global settings (secret fields masked)
export const GET = withAdminAuth(async () => {
  const settings = await getPlatformSettings()
  const envStatus = {
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    directUrlConfigured: Boolean(process.env.DIRECT_URL),
    nextAuthSecretConfigured: Boolean(
      process.env.NEXTAUTH_SECRET && process.env.NEXTAUTH_SECRET !== "generate-a-random-secret-here"
    ),
    nextAuthUrl: process.env.NEXTAUTH_URL || "",
    publicAppUrl: process.env.NEXT_PUBLIC_APP_URL || "",
    redisConfigured: Boolean(process.env.REDIS_URL || process.env.UPSTASH_REDIS_REST_URL),
    cronSecretConfigured: Boolean(
      process.env.CRON_SECRET && process.env.CRON_SECRET !== "generate-a-cron-secret"
    ),
    gatewayIp: process.env.PUBLIC_GATEWAY_IP || "164.68.116.79",
    cnameTarget: process.env.PUBLIC_CNAME_TARGET || "cname.sacms.cloud",
    selfHostMode: process.env.SELFHOST_MODE === "true",
    nodeEnv: process.env.NODE_ENV || "development",
    hasMinioEndpoint: Boolean(process.env.S3_ENDPOINT),
  }
  return NextResponse.json({
    settings: maskSecretSettings(settings),
    envStatus,
  })
})

const updateSettingsSchema = z.object({
  settings: z.record(z.string(), z.any()),
})

// PUT /api/admin/settings - update allowlisted global settings only
export const PUT = withAdminAuth(async (request, _context, { session }) => {
  const body = await readJson(request, updateSettingsSchema)
  if (!body.ok) return body.response
  const { settings } = body.data

  // Reject any unknown keys to prevent arbitrary writes to tenant/system rows in `settings`
  const unknownKeys = Object.keys(settings).filter((key) => !ALLOWED_PLATFORM_SETTING_KEYS.has(key))
  if (unknownKeys.length > 0) {
    return apiError("validation", {
      message: `Key pengaturan tidak dikenal: ${unknownKeys.join(", ")}`,
    })
  }

  // Skip secret fields whose value is still the mask placeholder
  const entries = Object.entries(settings).filter(
    ([key, value]) => !(isSecretSettingKey(key) && isUnchangedSecretValue(value))
  )

  const invalidKeys = entries
    .filter(([key, value]) => {
      const str = String(value ?? "").trim()
      const k = key as keyof PlatformSettings
      if (BOOLEAN_SETTINGS.has(k)) return str !== "true" && str !== "false"
      const bounds = NUMERIC_BOUNDS[k]
      if (bounds) {
        if (!/^\d+$/.test(str)) return true
        const num = Number(str)
        return num < bounds.min || num > bounds.max
      }
      if (ENUM_SETTINGS[k]) return !ENUM_SETTINGS[k]!.includes(str)
      if (URL_SETTINGS.has(k)) return !isValidHttpUrl(str)
      return false
    })
    .map(([key]) => key)

  if (invalidKeys.length > 0) {
    return apiError("validation", {
      message: `Nilai tidak valid atau di luar rentang untuk: ${invalidKeys.join(", ")}`,
    })
  }

  const previousSettings = await getPlatformSettings()

  const globalTenantEntry = entries.find(([key]) => key === "globalTenantId")
  if (globalTenantEntry && String(globalTenantEntry[1] ?? "") !== previousSettings.globalTenantId) {
    return apiError("validation", { message: "ID Workspace Induk tidak bisa diubah dari pengaturan." })
  }

  await Promise.all(
    entries.map(([key, value]) =>
      db.setting.upsert({
        where: { key },
        update: { value: String(value ?? "") },
        create: { key, value: String(value ?? ""), tenantId: null },
      })
    )
  )

  const persistedSettings = Object.fromEntries(entries)
  await syncPlatformSettingsCache(persistedSettings)

  logAudit({
    userId: session.user.id,
    action: AuditAction.SETTINGS_UPDATED,
    entity: "PlatformSettings",
    data: {
      updatedKeys: entries.map(([key]) => key),
      changes: entries
        .filter(([key]) => !isSecretSettingKey(key))
        .map(([key, value]) => ({
          key,
          from: (previousSettings as unknown as Record<string, unknown>)[key] ?? null,
          to: value,
        })),
    },
  })

  return NextResponse.json({ success: true, message: "Pengaturan platform berhasil disimpan." })
})
