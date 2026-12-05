import { NextResponse } from "next/server"
import { getPlatformSettings } from "@/lib/settings"
import { isSecretSettingKey } from "@/lib/settings-secrets"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"

/**
 * GET /api/admin/settings/reveal?key=<settingKey>
 *
 * Returns the real plaintext value of exactly ONE secret platform setting,
 * on demand. Strictly super_admin only, logged with AuditAction.SECRET_REVEALED,
 * and served with `Cache-Control: no-store, private`.
 */
export const GET = withAdminAuth(async (request, _context, { session }) => {
  const key = request.nextUrl.searchParams.get("key")
  if (!key || !isSecretSettingKey(key)) {
    return apiError("validation", { message: "Invalid or non-secret settings key" })
  }

  const settings = await getPlatformSettings()
  const value = settings[key]

  logAudit({
    userId: session.user.id,
    action: AuditAction.SECRET_REVEALED,
    entity: "PlatformSettingsSecretRevealed",
    data: { key },
  })

  return NextResponse.json(
    { key, value: value ?? "" },
    {
      headers: {
        "Cache-Control": "no-store, private",
        Pragma: "no-cache",
      },
    }
  )
})
