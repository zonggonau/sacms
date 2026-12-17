/**
 * POST /api/user/infrastructure/test-connection
 * Tests a Postgres connection string or MinIO config — supporting masked
 * ("••••••••") placeholders by resolving the user's saved encrypted credentials
 * server-side without ever exposing them to the browser.
 */
import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { clearTenantDatabaseCooldown, db, isOwnerEligibleForByoInfra } from "@/lib/database"
import { apiError, readJson } from "@/lib/api/route-helpers"
import {
  MinioConfigSchema,
  assertSafeExternalPostgresUrl,
  assertSafeMinioEndpoint,
  type MinioConfigInput,
} from "@/lib/byo-infra-validation"
import { testDatabaseConnection, testStorageConnection } from "@/lib/byo-infra-test"
import { decryptValueIfNeeded } from "@/lib/ssh-crypto"
import { SsrfError } from "@/lib/safe-url"
import { z } from "zod"

export const dynamic = "force-dynamic"

const MASK = "••••••••"

const TestSchema = z.union([
  z.object({ type: z.literal("database"), url: z.string().min(1).max(2000) }),
  z.object({ type: z.literal("storage"), config: MinioConfigSchema }),
])

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return apiError("unauthorized")

  if (!(await isOwnerEligibleForByoInfra(session.user.id))) {
    return apiError("forbidden", { message: "Tes koneksi hanya tersedia untuk plan Enterprise." })
  }

  const body = await readJson(request, TestSchema)
  if (!body.ok) return body.response

  if (body.data.type === "database") {
    let urlToTest = body.data.url
    if (urlToTest === MASK) {
      const user = await db.user.findUnique({
        where: { id: session.user.id },
        select: { masterDatabaseUrl: true },
      })
      if (!user?.masterDatabaseUrl) {
        return apiError("validation", { message: "URL database belum tersimpan." })
      }
      urlToTest = decryptValueIfNeeded(user.masterDatabaseUrl)
    }

    try {
      await assertSafeExternalPostgresUrl(urlToTest)
    } catch (err) {
      const msg = err instanceof SsrfError ? err.message : "URL database tidak valid atau tidak diizinkan."
      return apiError("validation", { message: msg })
    }
    const result = await testDatabaseConnection(urlToTest)
    if (result.success) {
      clearTenantDatabaseCooldown(urlToTest)
    }
    return NextResponse.json(result)
  }

  const config = { ...body.data.config }
  try {
    await assertSafeMinioEndpoint(config.endpoint)
  } catch (err) {
    const msg = err instanceof SsrfError ? err.message : "Endpoint MinIO tidak valid atau tidak diizinkan."
    return apiError("validation", { message: msg })
  }
  if (config.secretKey === MASK) {
    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { masterStorageConfig: true },
    })
    const existingSc = user?.masterStorageConfig as Partial<MinioConfigInput> | null
    if (!existingSc?.secretKey) {
      return apiError("validation", { message: "Secret Key MinIO belum tersimpan." })
    }
    config.secretKey = decryptValueIfNeeded(existingSc.secretKey)
  }

  return NextResponse.json(await testStorageConnection(config))
}
