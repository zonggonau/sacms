import "server-only"
import { cookies } from "next/headers"
import { getSacms } from "./server"
import type { MemberUser } from "../auth"

// Member (visitor) sessions for a Next.js site: httpOnly cookies, automatic
// refresh, and no hand-written login plumbing. Call these from Server Actions
// and Server Components only (they read and write cookies).

const ACCESS = "sacms_member"
const REFRESH = "sacms_member_refresh"

type Result<T> = ({ ok: true } & T) | { ok: false; message: string }

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge,
})

function failure(error: unknown): { ok: false; message: string } {
  return { ok: false, message: error instanceof Error ? error.message : "Gagal masuk." }
}

/** Log a member in and store the session cookies. */
export async function signIn(email: string, password: string): Promise<Result<{ user: MemberUser }>> {
  const setup = getSacms()
  if (!setup.ok) return { ok: false, message: `Env belum lengkap: ${setup.missing.join(", ")}` }
  try {
    const session = await setup.client.auth.login(email, password)
    const jar = await cookies()
    jar.set(ACCESS, session.accessToken, cookieOptions(session.expiresIn))
    jar.set(REFRESH, session.refreshToken, cookieOptions(60 * 60 * 24 * 30))
    return { ok: true, user: session.user }
  } catch (error) {
    return failure(error)
  }
}

/** Create a member account. Signs in when the workspace does not require email verification. */
export async function signUp(params: { email: string; password: string; name?: string }): Promise<Result<{ verifyEmail: boolean }>> {
  const setup = getSacms()
  if (!setup.ok) return { ok: false, message: `Env belum lengkap: ${setup.missing.join(", ")}` }
  try {
    const result = await setup.client.auth.register(params)
    if ("accessToken" in result) {
      const jar = await cookies()
      jar.set(ACCESS, result.accessToken, cookieOptions(result.expiresIn))
      jar.set(REFRESH, result.refreshToken, cookieOptions(60 * 60 * 24 * 30))
      return { ok: true, verifyEmail: false }
    }
    return { ok: true, verifyEmail: true }
  } catch (error) {
    return failure(error)
  }
}

/** End the session and clear both cookies. */
export async function signOut(): Promise<void> {
  const jar = await cookies()
  const refresh = jar.get(REFRESH)?.value
  const setup = getSacms()
  if (setup.ok && refresh) await setup.client.auth.logout(refresh).catch(() => {})
  jar.delete(ACCESS)
  jar.delete(REFRESH)
}

/**
 * The signed-in member, or null. When the access token has expired the refresh
 * token is used once. Cookies can only be written from a Server Action or Route
 * Handler, so a refresh that cannot be saved still returns the member.
 */
export async function getMember(): Promise<MemberUser | null> {
  const setup = getSacms()
  if (!setup.ok) return null
  const jar = await cookies()
  const access = jar.get(ACCESS)?.value
  if (access) {
    try {
      return (await setup.client.auth.me(access)).user
    } catch {
      // expired or revoked: try the refresh token below
    }
  }
  const refresh = jar.get(REFRESH)?.value
  if (!refresh) return null
  try {
    const next = await setup.client.auth.refresh(refresh)
    try {
      jar.set(ACCESS, next.accessToken, cookieOptions(next.expiresIn))
      jar.set(REFRESH, next.refreshToken, cookieOptions(60 * 60 * 24 * 30))
    } catch {
      // read-only context (Server Component)
    }
    return (await setup.client.auth.me(next.accessToken)).user
  } catch {
    return null
  }
}
