import { NextResponse } from "next/server"
import { exec } from "child_process"
import { promisify } from "util"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"

const execAsync = promisify(exec)
let seedRunning = false

/**
 * Re-seeds platform-level marketing content back to defaults.
 * Protected against concurrent runs and logged to AuditLog.
 */
export const POST = withAdminAuth(async (_request, _context, { session }) => {
  if (seedRunning) {
    return apiError("conflict", { message: "Proses reset konten global sedang berjalan. Tunggu hingga selesai." })
  }
  seedRunning = true
  try {
    const { stdout, stderr } = await execAsync("bun run scripts/seed-all-global.ts")
    console.log("Seed Script Output:", stdout)
    if (stderr) console.error("Seed Script Error:", stderr)

    logAudit({
      userId: session.user.id,
      action: AuditAction.SETTINGS_UPDATED,
      entity: "PlatformGlobalSeed",
      data: { resetPlatformDefaults: true },
    })
  } catch (err) {
    console.error("Failed to run seed script:", err)
    return NextResponse.json({ error: "Seed script failed" }, { status: 500 })
  } finally {
    seedRunning = false
  }

  return NextResponse.json({ success: true, message: "Platform content reset to defaults." })
})
