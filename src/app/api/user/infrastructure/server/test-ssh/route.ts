import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { isOwnerEligibleForByoInfra } from "@/lib/database"
import { apiError, readJson } from "@/lib/api/route-helpers"
import { testSshConnection, validatePrivateKey } from "@/lib/ssh-runner"
import { assertSafeSshHost } from "@/lib/byo-infra-validation"
import { SsrfError } from "@/lib/safe-url"
import { z } from "zod"

export const dynamic = "force-dynamic"

const TestSshSchema = z.object({
  host: z.string().min(1, "Host/IP server wajib diisi").max(255),
  sshPort: z.number().int().min(1).max(65535).default(22),
  sshUser: z.string().min(1).max(100).default("root"),
  privateKey: z.string().min(1, "SSH Private Key wajib diisi"),
})

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return apiError("unauthorized")

  if (!(await isOwnerEligibleForByoInfra(session.user.id))) {
    return apiError("forbidden", { message: "Tes koneksi server hanya tersedia untuk plan Enterprise atau Agency." })
  }

  const body = await readJson(request, TestSshSchema)
  if (!body.ok) return body.response
  const { host, sshPort, sshUser, privateKey } = body.data

  let safeHost: string
  try {
    safeHost = await assertSafeSshHost(host)
  } catch (err) {
    const msg = err instanceof SsrfError ? err.message : "Host/IP server tidak valid atau tidak diizinkan."
    return NextResponse.json({ success: false, message: msg }, { status: 400 })
  }

  const keyError = validatePrivateKey(privateKey)
  if (keyError) {
    return NextResponse.json({ success: false, message: keyError }, { status: 400 })
  }

  const res = await testSshConnection({
    host: safeHost,
    port: sshPort,
    username: sshUser.trim(),
    privateKey,
  })

  return NextResponse.json(res)
}
