import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getTenantDb } from "@/lib/database"
import {
  DUMMY_MEMBER_BCRYPT_HASH,
  verifyMemberPassword,
  signMemberAccessToken,
  generateRefreshTokenString,
  hashMemberRefreshToken,
  REFRESH_TOKEN_TTL_DAYS,
} from "@/lib/member-auth"
import { guardMemberAuth } from "@/lib/member-auth-guard"
import { authCorsPreflight } from "@/lib/member-auth-cors"

export async function OPTIONS(
  request: NextRequest,
  { params }: { params: Promise<{ tenant: string }> }
) {
  const { tenant } = await params
  return authCorsPreflight(request, tenant)
}

const LocalLoginSchema = z.object({
  identifier: z.string().min(1, "identifier (email) is required"),
  password: z.string().min(1, "password is required"),
})

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ tenant: string }> }
) {
  let CORS_HEADERS: Record<string, string> = {}
  try {
    const { tenant: tenantSlug } = await params

    const guard = await guardMemberAuth(request, tenantSlug, {
      endpoint: "login",
      limit: 10,
      windowSeconds: 60,
    })
    if (!guard.ok) {
      return NextResponse.json({ error: guard.error }, {
        status: guard.status,
        headers: guard.retryAfterSeconds
          ? { ...guard.cors, "Retry-After": String(guard.retryAfterSeconds) }
          : guard.cors,
      })
    }
    const { tenant, ip, cors } = guard.ctx
    CORS_HEADERS = cors
    if (!tenant) {
      return NextResponse.json({ error: "Tenant not found or inactive" }, { status: 404, headers: CORS_HEADERS })
    }

    const body = await request.json().catch(() => ({}))
    const parsed = LocalLoginSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: "Validation failed", details: parsed.error.format() }, { status: 400, headers: CORS_HEADERS })
    }

    const { identifier, password } = parsed.data
    const email = identifier.toLowerCase().trim()

    // Members + MemberSessions are co-located with tenant content
    // (shared pool -> master db; enterprise -> dedicated db).
    const tenantDb = (await getTenantDb(tenant.slug)) as any

    const member = await tenantDb.member.findFirst({ where: { tenantId: tenant.id, email } })
    if (!member) {
      await verifyMemberPassword(password, DUMMY_MEMBER_BCRYPT_HASH)
      return NextResponse.json({ error: "Invalid identifier or password" }, { status: 400, headers: CORS_HEADERS })
    }

    const valid = await verifyMemberPassword(password, member.passwordHash)
    if (!valid) {
      return NextResponse.json({ error: "Invalid identifier or password" }, { status: 400, headers: CORS_HEADERS })
    }

    if (member.status !== "active") {
      return NextResponse.json({ error: `Account is ${member.status}. Contact administrator.` }, { status: 403, headers: CORS_HEADERS })
    }

    await tenantDb.member.update({ where: { id: member.id }, data: { lastLoginAt: new Date() } })

    const refreshToken = generateRefreshTokenString()
    const sessionExpires = new Date()
    sessionExpires.setDate(sessionExpires.getDate() + REFRESH_TOKEN_TTL_DAYS)

    await tenantDb.memberSession.create({
      data: { memberId: member.id, tenantId: tenant.id, refreshToken: hashMemberRefreshToken(refreshToken), userAgent: request.headers.get("user-agent"), ipAddress: ip, expiresAt: sessionExpires },
    })

    const { token: jwt } = signMemberAccessToken({ sub: member.id, email: member.email, tenantId: tenant.id, tenantSlug: tenant.slug, role: member.role })

    return NextResponse.json({
      jwt,
      refreshToken,
      user: {
        id: member.id,
        documentId: member.id,
        username: member.name ?? member.email.split("@")[0],
        email: member.email,
        provider: "local",
        confirmed: !!member.emailVerified,
        blocked: member.status === "suspended",
        createdAt: member.createdAt,
        updatedAt: member.updatedAt,
        role: { id: member.role, name: member.role, type: member.role },
      },
    }, { status: 200, headers: CORS_HEADERS })
  } catch (error) {
    console.error("[public-auth/local]", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500, headers: CORS_HEADERS })
  }
}
