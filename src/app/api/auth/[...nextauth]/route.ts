import NextAuth from "next-auth"
import { getAuthOptionsForHost } from "@/lib/auth"
import type { NextRequest } from "next/server"
import { isPlatformHost } from "@/lib/trusted-host"

/**
 * The session cookie's Domain attribute tracks the request host: a platform
 * subdomain (*.sacms.cloud) gets the shared `.sacms.cloud` cookie, while a
 * tenant's external custom domain gets a host-only cookie so the browser does
 * not drop Set-Cookie. We deliberately do NOT mutate global
 * `process.env.NEXTAUTH_URL` per request, avoiding cross-host race conditions
 * and OAuth metadata poisoning.
 */
async function auth(req: NextRequest, ctx: unknown) {
  const rawHost = req.headers.get("x-forwarded-host") || req.headers.get("host") || ""
  const host = rawHost.split(",")[0].trim()
  const options = getAuthOptionsForHost(isPlatformHost(host))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return NextAuth(options)(req as any, ctx as any)
}

export { auth as GET, auth as POST }
