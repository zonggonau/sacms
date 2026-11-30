import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { isOwnerEligibleForByoInfra } from "@/lib/database"
import { apiError, readJson } from "@/lib/api/route-helpers"
import { testSshConnection } from "@/lib/ssh-runner"
import { z } from "zod"

export const dynamic = "force-dynamic"

const TestSshSchema = z.object({
  host: z.string().min(1, "Host/IP server wajib diisi").max(255),
  sshPort: z.number().int().min(1).max(65535).default(22),
  sshUser: z.string().min(1).max(100).default("root"),
  authMethod: z.enum(["PASSWORD", "KEY"]).default("PASSWORD"),
  secret: z.string().min(1, "Password atau Private Key SSH wajib diisi"),
})

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return apiError("unauthorized")

  if (!(await isOwnerEligibleForByoInfra(session.user.id))) {
    return apiError("forbidden", { message: "Tes koneksi server hanya tersedia untuk plan Enterprise atau Agency." })
  }

  const body = await readJson(request, TestSshSchema)
  if (!body.ok) return body.response
  const { host, sshPort, sshUser, authMethod, secret } = body.data

  const res = await testSshConnection({
    host: host.trim(),
    port: sshPort,
    username: sshUser.trim(),
    password: authMethod === "PASSWORD" ? secret : undefined,
    privateKey: authMethod === "KEY" ? secret : undefined,
  })

  return NextResponse.json(res)
}
