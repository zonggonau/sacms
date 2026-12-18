import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getTenantDb } from "@/lib/database"
import { guardMemberAuth } from "@/lib/member-auth-guard"
import { authCorsPreflight } from "@/lib/member-auth-cors"
import { sendMemberVerificationEmail } from "@/lib/mail"
import { rateLimit } from "@/lib/rate-limit"

type Context = { params: Promise<{ tenant: string }> }

export async function OPTIONS(request: NextRequest, { params }: Context) {
  return authCorsPreflight(request, (await params).tenant)
}

const Schema = z.object({ email: z.string().trim().toLowerCase().email() })

/** POST — send the verification email again. Always 200, so it never reveals which emails exist. */
export async function POST(request: NextRequest, { params }: Context) {
  let headers: Record<string, string> = {}
  try {
    const guard = await guardMemberAuth(request, (await params).tenant, {
      endpoint: "send-confirmation",
      limit: 5,
      windowSeconds: 300,
      allowUnknownTenant: true,
    })
    if (!guard.ok) {
      return NextResponse.json({ error: guard.error }, {
        status: guard.status,
        headers: guard.retryAfterSeconds ? { ...guard.cors, "Retry-After": String(guard.retryAfterSeconds) } : guard.cors,
      })
    }
    const { tenant, cors } = guard.ctx
    headers = cors
    const done = () => NextResponse.json({ ok: true }, { headers })
    if (!tenant) return done()

    const parsed = Schema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) return NextResponse.json({ error: "Invalid email" }, { status: 400, headers })

    const tenantDb = await getTenantDb(tenant.slug)
    const member = await tenantDb.member.findFirst({ where: { tenantId: tenant.id, email: parsed.data.email } })
    if (!member || member.status !== "pending_verification") return done()

    // Per member, whatever the caller's IP: nobody can flood someone's inbox.
    const perMember = await rateLimit(`resend-member-verify:${tenant.id}:${member.id}`, { limit: 3, windowSeconds: 300 })
    if (!perMember.success) return done()

    const token = crypto.randomBytes(32).toString("hex")
    await tenantDb.member.update({
      where: { id: member.id },
      data: {
        passwordResetToken: `verify:${crypto.createHash("sha256").update(token).digest("hex")}`,
        passwordResetExpires: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    })
    void sendMemberVerificationEmail(tenant, member.email, token, member.name || "there").catch((err) => {
      console.error(`[send-email-confirmation] mail failed for tenant ${tenant.slug}:`, err?.message || err)
    })
    return done()
  } catch (error) {
    console.error("[public-auth/send-email-confirmation]", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500, headers })
  }
}
