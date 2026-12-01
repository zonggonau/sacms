import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db, isOwnerEligibleForByoInfra, invalidateOwnerMasterInfraCache } from "@/lib/database"
import { apiError } from "@/lib/api/route-helpers"
import { decryptSecret, encryptValue } from "@/lib/ssh-crypto"
import { executeSshCommand } from "@/lib/ssh-runner"
import { buildProvisioningScript, parseProvisioningOutput } from "@/lib/provisioning-script"
import { initializeExternalDatabase } from "@/lib/enterprise-db"
import { assertSafeExternalPostgresUrl, assertSafeSshHost } from "@/lib/byo-infra-validation"
import { SsrfError } from "@/lib/safe-url"

export const dynamic = "force-dynamic"
export const maxDuration = 300 // allow up to 5 minutes for docker pull & installation

const MASK = "••••••••"

/**
 * Strip raw database URLs and storage secrets from provisioning logs so
 * credentials are never exposed in plaintext in the UI or stored logs.
 */
function redactProvisionLogs(rawLogs: string): string {
  return rawLogs
    .replace(
      /===SACMS_PROVISION_SUCCESS===[\s\S]*?===SACMS_PROVISION_END===/g,
      "[SaCMS] Kredensial Database (BYODB) & Storage (BYOS) berhasil dipasang dan dienkripsi."
    )
    .replace(/(DB_URL|POSTGRES_PASSWORD|MINIO_ROOT_PASSWORD|STORAGE_SECRET_KEY|STORAGE_ACCESS_KEY)=.*/g, "$1=••••••••")
}

export async function POST(_request: NextRequest) {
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

  if (!server.encryptedSecret || server.authMethod !== "KEY") {
    return NextResponse.json(
      { success: false, message: "SSH Private Key belum terpasang. Silakan hubungkan ulang server menggunakan SSH Private Key." },
      { status: 400 }
    )
  }

  let privateKey = ""
  try {
    privateKey = decryptSecret(server.encryptedSecret)
  } catch {
    return NextResponse.json(
      { success: false, message: "Gagal mendekripsi SSH Private Key. Silakan hubungkan ulang server." },
      { status: 400 }
    )
  }

  let safeHost: string
  try {
    safeHost = await assertSafeSshHost(server.host)
  } catch (err) {
    const msg = err instanceof SsrfError ? err.message : "Host VPS tersimpan tidak valid atau tidak diizinkan."
    return NextResponse.json({ success: false, message: msg }, { status: 400 })
  }

  // Set status to PROVISIONING
  await db.userServerNode.update({
    where: { id: server.id },
    data: { status: "PROVISIONING", errorMessage: null },
  })

  const { script, dbPass, minioAccess, minioSecret, dbName, bucket } = buildProvisioningScript({
    host: safeHost,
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
      host: safeHost,
      port: server.sshPort,
      username: server.sshUser,
      privateKey,
    },
    remoteCommand,
    (chunk) => {
      accumulatedLogs += chunk
    }
  )

  const parsed = parseProvisioningOutput(sshResult.stdout)
  const safeLogs = redactProvisionLogs(accumulatedLogs || sshResult.stdout)

  if (sshResult.success && parsed) {
    // Build trusted credentials from locally generated secrets + validated public host
    // rather than blindly trusting stdout echoed by a remote server.
    const trustedDbUrl = `postgresql://sacms_admin:${dbPass}@${safeHost}:${server.dbPort}/${dbName}`
    const trustedStorageConfig = {
      endpoint: `http://${safeHost}:${server.storagePort}`,
      accessKey: minioAccess,
      secretKey: minioSecret,
      bucket,
    }

    // 1. Push SaCMS Prisma schema & sync owner workspaces into the new VPS database
    let schemaLog = "\n[6/6] Menginisialisasi skema tabel SaCMS di database VPS..."
    try {
      await assertSafeExternalPostgresUrl(trustedDbUrl)
      const initRes = await initializeExternalDatabase(trustedDbUrl, session.user.id)
      schemaLog += `\n${initRes.message}`
    } catch (initErr: unknown) {
      const errMsg = initErr instanceof Error ? initErr.message : "Gagal menginisialisasi skema tabel di database VPS."
      const failLogs = `${safeLogs}${schemaLog}\n[ERROR] ${errMsg}`
      await db.userServerNode.update({
        where: { id: server.id },
        data: {
          status: "FAILED",
          provisionLogs: failLogs,
          errorMessage: errMsg,
        },
      })
      return NextResponse.json(
        {
          success: false,
          message: "Database & Storage berhasil diinstal, tetapi gagal inisialisasi skema tabel SaCMS.",
          error: errMsg,
          logs: failLogs,
        },
        { status: 500 }
      )
    }

    const finalLogs = `${safeLogs}${schemaLog}`

    // 2. Encrypt & save master Database URL and MinIO storage config directly to User
    await db.user.update({
      where: { id: session.user.id },
      data: {
        masterDatabaseUrl: encryptValue(trustedDbUrl),
        masterStorageConfig: {
          endpoint: trustedStorageConfig.endpoint,
          accessKey: trustedStorageConfig.accessKey,
          secretKey: encryptValue(trustedStorageConfig.secretKey),
          bucket: trustedStorageConfig.bucket,
        },
      },
    })

    // Invalidate owner master infra cache
    try {
      await invalidateOwnerMasterInfraCache(session.user.id)
    } catch {}

    // 3. Update Server status to READY (saving only redacted logs)
    await db.userServerNode.update({
      where: { id: server.id },
      data: {
        status: "READY",
        lastProvisionAt: new Date(),
        provisionLogs: finalLogs,
        errorMessage: null,
      },
    })

    return NextResponse.json({
      success: true,
      message: "Provisioning berhasil! Database PostgreSQL (termasuk seluruh tabel SaCMS) dan Storage MinIO telah terpasang otomatis secara terenkripsi.",
      databaseUrl: MASK,
      storageConfig: {
        endpoint: trustedStorageConfig.endpoint,
        accessKey: trustedStorageConfig.accessKey,
        secretKey: MASK,
        bucket: trustedStorageConfig.bucket,
      },
      logs: finalLogs,
    })
  } else {
    const stderrLines = (sshResult.stderr || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    const relevantLines = stderrLines.filter((l) => /error|fatal|denied|failed|permission|no such/i.test(l))
    const conciseError =
      (relevantLines.length > 0 ? relevantLines.slice(-2) : stderrLines.slice(-2)).join(" | ") ||
      "Provisioning selesai tanpa output konfigurasi yang valid."

    await db.userServerNode.update({
      where: { id: server.id },
      data: {
        status: "FAILED",
        provisionLogs: safeLogs,
        errorMessage: conciseError,
      },
    })

    return NextResponse.json(
      {
        success: false,
        message: "Proses provisioning gagal di server client.",
        error: conciseError,
        logs: safeLogs || conciseError,
      },
      { status: 500 }
    )
  }
}
