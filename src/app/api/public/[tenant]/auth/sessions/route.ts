import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getTenantDb } from "@/lib/database"
import { hashMemberRefreshToken } from "@/lib/member-auth"
import { authCorsPreflight } from "@/lib/member-auth-cors"
import { resolveMemberRequest } from "@/lib/member-request"
import { rateLimit } from "@/lib/rate-limit"

type Context = { params: Promise<{ tenant: string }> }

export async function OPTIONS(request: NextRequest, { params }: Context) {
  return authCorsPreflight(request, (await params).tenant)
}

/** GET — the signed-in member's own active sessions (devices). */
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const auth = await resolveMemberRequest(request, (await params).tenant)
    if (!auth.ok) return auth.response
    const tenantDb = await getTenantDb(auth.tenant.slug)
    const sessions = await tenantDb.memberSession.findMany({
      where: { memberId: auth.payload.sub, tenantId: auth.tenant.id, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    })
    return NextResponse.json({ sessions }, { headers: { ...auth.cors, "Cache-Control": "private, no-store" } })
  } catch (error) {
    console.error("[public-auth/sessions]", error)
    return NextResponse.json({ error: "Failed to list sessions" }, { status: 500 })
  }
}

const RevokeSchema = z.object({
  sessionId: z.string().min(1).max(100).optional(),
  /** Keep this session: "sign out my other devices". */
  keepRefreshToken: z.string().min(1).max(500).optional(),
})

/** DELETE — revoke one own session (`sessionId`), or all of them, optionally keeping the current one. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    const auth = await resolveMemberRequest(request, (await params).tenant)
    if (!auth.ok) return auth.response
    const limit = await rateLimit(`member-sessions:${auth.tenant.id}:${auth.payload.sub}`, { limit: 20, windowSeconds: 300 })
    if (!limit.success) return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429, headers: auth.cors })

    const raw = await request.text()
    let json: unknown = {}
    try {
      if (raw) json = JSON.parse(raw)
    } catch {
      json = null
    }
    const parsed = RevokeSchema.safeParse(json)
    // A malformed body must not fall through to "revoke everything".
    if (!parsed.success) return NextResponse.json({ error: "Validation error", details: parsed.error.format() }, { status: 400, headers: auth.cors })

    const { sessionId, keepRefreshToken } = parsed.data
    const tenantDb = await getTenantDb(auth.tenant.slug)
    const { count } = await tenantDb.memberSession.updateMany({
      where: {
        memberId: auth.payload.sub,
        tenantId: auth.tenant.id,
        revokedAt: null,
        ...(sessionId ? { id: sessionId } : {}),
        ...(keepRefreshToken ? { refreshToken: { not: hashMemberRefreshToken(keepRefreshToken) } } : {}),
      },
      data: { revokedAt: new Date() },
    })
    if (sessionId && count === 0) return NextResponse.json({ error: "Session not found" }, { status: 404, headers: auth.cors })
    return NextResponse.json({ ok: true, revoked: count }, { headers: auth.cors })
  } catch (error) {
    console.error("[public-auth/sessions]", error)
    return NextResponse.json({ error: "Failed to revoke sessions" }, { status: 500 })
  }
}
