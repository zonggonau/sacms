import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db, isOwnerEligibleForByoInfra, invalidateOwnerMasterInfraCache } from "@/lib/database"
import { apiError } from "@/lib/api/route-helpers"
import { decryptSecret } from "@/lib/ssh-crypto"
import { executeSshCommand } from "@/lib/ssh-runner"
import { buildProvisioningScript, parseProvisioningOutput } from "@/lib/provisioning-script"

export const dynamic = "force-dynamic"
export const maxDuration = 300 // allow up to 5 minutes for docker pull & installation

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return apiError("unauthorized")

  if (!(await isOwnerEligibleForByoInfra(session.user.id))) {
    return apiError("forbidden", { message: "Provisioning hanya tersedia untuk plan Enterprise atau Agency." })
  }

  const server = await db.userServerNode.findUnique({
    where: { userId: session.user.id },
  })

  if (!server) {
    return NextResponse.json(
      { success: false, message: "Server VPS belum terhubung. Hubungkan server terlebih dahulu." },
      { status: 400 }
    )
  }

  if (!server.encryptedSecret) {
    return NextResponse.json(
      { success: false, message: "Kredensial SSH tidak ditemukan. Silakan hubungkan ulang server Anda." },
      { status: 400 }
    )
  }

  let secret = ""
  try {
    secret = decryptSecret(server.encryptedSecret)
  } catch {
    return NextResponse.json(
      { success: false, message: "Gagal mendekripsi kredensial SSH. Silakan hubungkan ulang server." },
      { status: 400 }
    )
  }

  // Set status to PROVISIONING
  await db.userServerNode.update({
    where: { id: server.id },
    data: { status: "PROVISIONING", errorMessage: null },
  })

  const { script } = buildProvisioningScript({
    host: server.host,
    dbPort: server.dbPort,
    storagePort: server.storagePort,
    storageConsolePort: server.storageConsole,
  })

  // Encode bash script to base64 to avoid quote escaping issues over SSH
  const b64Script = Buffer.from(script).toString("base64")
  const remoteCommand = `echo "${b64Script}" | base64 -d | bash`

  let accumulatedLogs = ""

  const sshResult = await executeSshCommand(
    {
      host: server.host,
      port: server.sshPort,
      username: server.sshUser,
      password: server.authMethod === "PASSWORD" ? secret : undefined,
      privateKey: server.authMethod === "KEY" ? secret : undefined,
    },
    remoteCommand,
    (chunk) => {
      accumulatedLogs += chunk
    }
  )

  const parsed = parseProvisioningOutput(sshResult.stdout)

  if (sshResult.success && parsed) {
    // 1. Update User with new master Database URL & MinIO storage config
    await db.user.update({
      where: { id: session.user.id },
      data: {
        masterDatabaseUrl: parsed.databaseUrl,
        masterStorageConfig: parsed.storageConfig,
      },
    })

    // Invalidate owner master infra cache
    try {
      invalidateOwnerMasterInfraCache(session.user.id)
    } catch {}

    // 2. Update Server status to READY
    await db.userServerNode.update({
      where: { id: server.id },
      data: {
        status: "READY",
        lastProvisionAt: new Date(),
        provisionLogs: accumulatedLogs || sshResult.stdout,
        errorMessage: null,
      },
    })

    return NextResponse.json({
      success: true,
      message: "Provisioning berhasil! Database PostgreSQL dan Storage MinIO telah terinstal dan terhubung.",
      databaseUrl: parsed.databaseUrl,
      storageConfig: parsed.storageConfig,
      logs: accumulatedLogs || sshResult.stdout,
    })
  } else {
    const errorMsg = sshResult.stderr || "Provisioning selesai tanpa output konfigurasi yang valid."
    await db.userServerNode.update({
      where: { id: server.id },
      data: {
        status: "FAILED",
        provisionLogs: accumulatedLogs || sshResult.stdout,
        errorMessage: errorMsg,
      },
    })

    return NextResponse.json(
      {
        success: false,
        message: "Proses provisioning gagal di server client.",
        error: errorMsg,
        logs: accumulatedLogs || sshResult.stdout || errorMsg,
      },
      { status: 500 }
    )
  }
}
