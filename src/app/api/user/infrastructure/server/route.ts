import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db, isOwnerEligibleForByoInfra } from "@/lib/database"
import { apiError, readJson } from "@/lib/api/route-helpers"
import { encryptSecret, decryptSecret } from "@/lib/ssh-crypto"
import { testSshConnection } from "@/lib/ssh-runner"
import { z } from "zod"

export const dynamic = "force-dynamic"

const ConnectSchema = z.object({
  host: z.string().min(1, "Host/IP server wajib diisi").max(255),
  sshPort: z.number().int().min(1).max(65535).default(22),
  sshUser: z.string().min(1).max(100).default("root"),
  authMethod: z.enum(["PASSWORD", "KEY"]).default("PASSWORD"),
  secret: z.string().min(1, "Password atau Private Key SSH wajib diisi"),
})

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user) return apiError("unauthorized")

  const eligible = await isOwnerEligibleForByoInfra(session.user.id)
  const server = await db.userServerNode.findUnique({
    where: { userId: session.user.id },
  })

  if (!server) {
    return NextResponse.json({ eligible, server: null })
  }

  return NextResponse.json({
    eligible,
    server: {
      id: server.id,
      host: server.host,
      sshPort: server.sshPort,
      sshUser: server.sshUser,
      authMethod: server.authMethod,
      status: server.status,
      osInfo: server.osInfo,
      cpuCores: server.cpuCores,
      ramTotalMb: server.ramTotalMb,
      diskTotalGb: server.diskTotalGb,
      lastProvisionAt: server.lastProvisionAt,
      errorMessage: server.errorMessage,
      hasSecret: Boolean(server.encryptedSecret),
    },
  })
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return apiError("unauthorized")

  if (!(await isOwnerEligibleForByoInfra(session.user.id))) {
    return apiError("forbidden", { message: "Fitur infrastruktur VPS hanya tersedia untuk plan Enterprise atau Agency." })
  }

  const body = await readJson(request, ConnectSchema)
  if (!body.ok) return body.response
  const { host, sshPort, sshUser, authMethod, secret } = body.data

  // 1. Test connection first
  const testRes = await testSshConnection({
    host: host.trim(),
    port: sshPort,
    username: sshUser.trim(),
    password: authMethod === "PASSWORD" ? secret : undefined,
    privateKey: authMethod === "KEY" ? secret : undefined,
  })

  if (!testRes.success) {
    return NextResponse.json(
      { success: false, message: testRes.message || "Gagal menghubungi server via SSH." },
      { status: 400 }
    )
  }

  // 2. Encrypt secret and upsert UserServerNode
  const encrypted = encryptSecret(secret)
  const server = await db.userServerNode.upsert({
    where: { userId: session.user.id },
    create: {
      userId: session.user.id,
      host: host.trim(),
      sshPort,
      sshUser: sshUser.trim(),
      authMethod,
      encryptedSecret: encrypted,
      status: "CONNECTED",
      osInfo: testRes.telemetry?.osInfo,
      cpuCores: testRes.telemetry?.cpuCores,
      ramTotalMb: testRes.telemetry?.ramTotalMb,
      diskTotalGb: testRes.telemetry?.diskTotalGb,
    },
    update: {
      host: host.trim(),
      sshPort,
      sshUser: sshUser.trim(),
      authMethod,
      encryptedSecret: encrypted,
      status: "CONNECTED",
      osInfo: testRes.telemetry?.osInfo,
      cpuCores: testRes.telemetry?.cpuCores,
      ramTotalMb: testRes.telemetry?.ramTotalMb,
      diskTotalGb: testRes.telemetry?.diskTotalGb,
      errorMessage: null,
    },
  })

  return NextResponse.json({
    success: true,
    message: "Server berhasil terhubung dan terverifikasi.",
    server: {
      id: server.id,
      host: server.host,
      sshPort: server.sshPort,
      sshUser: server.sshUser,
      authMethod: server.authMethod,
      status: server.status,
      osInfo: server.osInfo,
      cpuCores: server.cpuCores,
      ramTotalMb: server.ramTotalMb,
      diskTotalGb: server.diskTotalGb,
    },
  })
}

export async function DELETE() {
  const session = await getServerSession(authOptions)
  if (!session?.user) return apiError("unauthorized")

  await db.userServerNode.deleteMany({
    where: { userId: session.user.id },
  })

  return NextResponse.json({ success: true, message: "Koneksi server VPS berhasil diputuskan." })
}
