import { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import GoogleProvider from "next-auth/providers/google"
import GitHubProvider from "next-auth/providers/github"
import { PrismaAdapter } from "@next-auth/prisma-adapter"
import { db } from "@/lib/database"
import bcrypt from "bcrypt"
import crypto from "crypto"
import { sendVerificationEmail } from "@/lib/mail"

import { logAudit, AuditAction } from "@/lib/audit-log"
import { isSessionRevoked } from "@/lib/auth-revocation"

const SALT_ROUNDS = 12

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS)
}

export async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  // Support legacy simpleHash passwords for migration
  if (!hashedPassword.startsWith("$2")) {
    if (!/^-?[0-9a-f]{1,8}$/i.test(hashedPassword)) {
      return false
    }
    const legacyHash = legacySimpleHash(password)
    const a = Buffer.from(hashedPassword, "utf8")
    const b = Buffer.from(legacyHash, "utf8")
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  }
  return bcrypt.compare(password, hashedPassword)
}

// A bcrypt hash with no corresponding real password, generated once at
// startup — compared against when the user doesn't exist, so authorize()
// takes roughly the same time whether or not the email is registered.
// Without this, a missing user returns instantly while a real one takes
// ~100ms for bcrypt.compare, a timing side-channel an attacker could use
// to enumerate registered emails.
const DUMMY_BCRYPT_HASH = bcrypt.hashSync(randomBytesHex(), SALT_ROUNDS)

function randomBytesHex(): string {
  return crypto.randomBytes(32).toString("hex")
}

// Legacy hash for backward compatibility - will be migrated on next login
function legacySimpleHash(password: string): string {
  let hash = 0
  for (let i = 0; i < password.length; i++) {
    const char = password.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash = hash & hash
  }
  return hash.toString(16)
}

const RAW_NEXTAUTH_URL = process.env.NEXTAUTH_URL || ""
const isProdEnv = process.env.NODE_ENV === "production"
const isLocalEnv = isProdEnv
  ? Boolean(RAW_NEXTAUTH_URL && (RAW_NEXTAUTH_URL.includes("localhost") || RAW_NEXTAUTH_URL.includes("127.0.0.1")))
  : process.env.NODE_ENV === "development" ||
    !RAW_NEXTAUTH_URL ||
    RAW_NEXTAUTH_URL.includes("localhost") ||
    RAW_NEXTAUTH_URL.includes("127.0.0.1") ||
    RAW_NEXTAUTH_URL.startsWith("http://")

const ROOT_DOMAIN = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || (isLocalEnv ? "localhost" : "sacms.cloud")).toLowerCase()
const isLocalhost = isLocalEnv || ROOT_DOMAIN.includes("localhost") || ROOT_DOMAIN.includes("127.0.0.1")

// For localhost (*.localhost:3000), use undefined so host cookies work on HTTP. For production, use '.sacms.cloud'
const COOKIE_DOMAIN = process.env.NEXTAUTH_COOKIE_DOMAIN || (!isLocalhost ? `.${ROOT_DOMAIN}` : undefined)

const useSecure = !isLocalhost && Boolean(RAW_NEXTAUTH_URL.startsWith("https://") || isProdEnv)
const cookiePrefix = useSecure ? "__Secure-" : ""

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(db),
  secret: process.env.NEXTAUTH_SECRET,
  useSecureCookies: useSecure,
  cookies: {
    sessionToken: {
      name: `${cookiePrefix}next-auth.session-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        domain: COOKIE_DOMAIN,
        secure: useSecure,
      },
    },
    callbackUrl: {
      name: `${cookiePrefix}next-auth.callback-url`,
      options: {
        sameSite: "lax",
        path: "/",
        domain: COOKIE_DOMAIN,
        secure: useSecure,
      },
    },
    csrfToken: {
      name: `${useSecure ? "__Host-" : ""}next-auth.csrf-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: useSecure,
      },
    },
  },
  session: {
    strategy: "jwt",
    // Tightened per explicit request: session cookie/JWT now expires after
    // 1 day of inactivity instead of NextAuth's 30-day default. updateAge
    // re-signs (slides) it forward on activity at most once per hour, so an
    // actively-used session doesn't drop mid-work, but a genuinely idle one
    // is gone within a day.
    maxAge: 24 * 60 * 60,
    updateAge: 60 * 60,
  },
  jwt: {
    maxAge: 24 * 60 * 60,
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    // OAuth Providers
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [GoogleProvider({
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        })]
      : []),
    ...(process.env.GITHUB_ID && process.env.GITHUB_SECRET
      ? [GitHubProvider({
          clientId: process.env.GITHUB_ID,
          clientSecret: process.env.GITHUB_SECRET,
        })]
      : []),
    // Credentials Provider
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null
        }

        const normalizedEmail = credentials.email.toLowerCase().trim()
        const user = await db.user.findUnique({
          where: { email: normalizedEmail },
          include: {
            tenants: {
              include: {
                tenant: true,
              },
            },
          },
        })

        if (!user || !user.password) {
          // Run a dummy bcrypt compare so this path takes about as long as
          // the real one below — otherwise a missing/passwordless account
          // returns near-instantly while a real one takes ~100ms, letting
          // an attacker enumerate registered emails by response timing.
          await bcrypt.compare(credentials.password, DUMMY_BCRYPT_HASH)
          return null
        }

        // Verify password with bcrypt (supports legacy migration)
        const isValid = await verifyPassword(credentials.password, user.password)
        if (!isValid) {
          return null
        }

        // Check if email is verified
        if (user.emailVerified === null) {
          const { isMailConfigured, getGlobalWorkspaceId } = await import("@/lib/settings")
          const hasMailService = await isMailConfigured()

          if (!hasMailService) {
            // Auto-verify user if platform has no email delivery service configured
            await db.user.update({
              where: { id: user.id },
              data: { emailVerified: new Date() },
            })
          } else {
            // Check existing active verification token
            const existingToken = await db.verificationToken.findFirst({
              where: { identifier: user.email },
              orderBy: { expires: "desc" },
            })

            const now = new Date()
            const isTokenExpired = !existingToken || existingToken.expires <= now
            
            // If a token was generated less than 2 minutes ago, prevent duplicate email blast
            const tokenCreatedAt = existingToken ? new Date(existingToken.expires.getTime() - 24 * 60 * 60 * 1000) : null
            const isRecentlySent = tokenCreatedAt && (now.getTime() - tokenCreatedAt.getTime() < 2 * 60 * 1000)

            if (isRecentlySent) {
              throw new Error("Akun Anda belum aktif. Email aktivasi baru saja dikirimkan (berlaku 24 jam). Silakan periksa kotak masuk atau folder spam.")
            }

            // Generate fresh verification token valid for 24 hours (1 day)
            const token = crypto.randomBytes(32).toString("hex")
            const expires = new Date()
            expires.setHours(expires.getHours() + 24)

            // Delete existing token if any
            await db.verificationToken.deleteMany({
              where: { identifier: user.email }
            })

            await db.verificationToken.create({
              data: {
                identifier: user.email,
                token,
                expires,
              },
            })

            try {
              await sendVerificationEmail(user.email, token, user.name || "User")
            } catch (err) {
              console.error("Failed to send verification email on login:", err)
              if (process.env.NODE_ENV === "production") {
                throw new Error("Gagal mengirim email verifikasi. Silakan coba lagi beberapa saat atau hubungi administrator.")
              }
              // Non-production dev convenience fallback only
              await db.user.update({
                where: { id: user.id },
                data: { emailVerified: new Date() },
              })
              const globalTenantId = await getGlobalWorkspaceId()
              return {
                id: user.id,
                email: user.email,
                name: user.name,
                role: user.role,
                plan: user.plan || "free",
                image: user.image,
                tenants: user.tenants
                  .filter((t) => t.tenant.id !== globalTenantId && t.tenant.slug !== globalTenantId)
                  .map((t) => ({
                    id: t.tenant.id,
                    slug: t.tenant.slug,
                    name: t.tenant.name,
                    role: t.role,
                    customPermissions: t.customPermissions,
                  })),
              }
            }

            if (isTokenExpired) {
              throw new Error("Tautan aktivasi sebelumnya telah kadaluarsa. Tautan aktivasi baru telah dikirimkan ke email Anda (berlaku 24 jam). Silakan cek kotak masuk.")
            } else {
              throw new Error("Akun Anda belum aktif. Tautan aktivasi baru telah dikirimkan ke email Anda (berlaku 24 jam). Silakan periksa kotak masuk atau spam.")
            }
          }
        }

        // Auto-migrate legacy passwords to bcrypt on successful login
        if (!user.password.startsWith("$2")) {
          const newHash = await hashPassword(credentials.password)
          await db.user.update({
            where: { id: user.id },
            data: { password: newHash },
          }).catch(() => {})
        }

        const { getGlobalWorkspaceId } = await import("@/lib/settings")
        const globalTenantId = await getGlobalWorkspaceId()

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          plan: user.plan,
          image: user.image,
          tenants: user.tenants
            .filter((t) => t.tenant.id !== globalTenantId && t.tenant.slug !== globalTenantId)
            .map((t) => ({
              id: t.tenant.id,
              slug: t.tenant.slug,
              name: t.tenant.name,
              role: t.role,
              customPermissions: t.customPermissions,
            })),
        }
      },
    }),
  ],
  callbacks: {
    // OAuth accounts are created by the adapter on first sign-in, so the
    // platform registrationMode has to be enforced here for new emails.
    async signIn({ user, account }) {
      if (!account || account.type === "credentials") return true
      if (!user.email) {
        // Do not let email-less OAuth profiles bypass closed/invite_only registration policies
        const { registrationBlockReason } = await import("@/lib/registration-policy")
        return (await registrationBlockReason("")) ? "/login?error=RegistrationClosed" : true
      }
      const existing = await db.user.findFirst({
        where: { email: { equals: user.email, mode: "insensitive" } },
        select: { id: true },
      })
      if (existing) return true
      const { registrationBlockReason } = await import("@/lib/registration-policy")
      return (await registrationBlockReason(user.email)) ? "/login?error=RegistrationClosed" : true
    },
    async jwt({ token, user, account }) {
      if (!user) {
        if (typeof token.id !== "string") {
          // No valid account ID in token - return as-is
          return token
        }
        const currentUser = await db.user.findUnique({
          where: { id: token.id },
          select: { name: true, email: true, image: true, role: true, plan: true, emailVerified: true, password: true },
        })
        // If account no longer exists, actively wipe token identity so session is invalidated immediately
        if (!currentUser) {
          console.debug("[auth] Account deleted, invalidating session for user:", token.id)
          return { deleted: true } as any
        }
        // Invalidate session immediately if password/role/email was changed or admin triggered Force Logout
        const issuedAtMs =
          typeof token.authIssuedAtMs === "number"
            ? token.authIssuedAtMs
            : typeof token.iat === "number"
              ? token.iat * 1000
              : undefined
        if (await isSessionRevoked(token.id, issuedAtMs)) {
          console.debug("[auth] Session revoked, invalidating JWT for user:", token.id)
          return { deleted: true } as any
        }
        // If credentials account's verification was revoked, terminate active session too
        if (currentUser.emailVerified === null && currentUser.password) {
          console.debug("[auth] Email verification revoked, invalidating JWT for user:", token.id)
          return { deleted: true } as any
        }
        token.role = currentUser.role === "admin" || currentUser.role === "karyawan" ? "user" : currentUser.role
        token.plan = currentUser.plan
        token.name = currentUser.name
        token.email = currentUser.email
        token.picture = currentUser.image
      }

      if (user) {
        token.id = user.id
        token.role = user.role === "admin" || user.role === "karyawan" ? "user" : (user.role || "user")
        token.plan = user.plan || "free"
        token.tenants = user.tenants || []
        token.picture = user.image
        token.authIssuedAtMs = Date.now()
      }
      // For OAuth sign-in, load user data from DB
      if (account && account.type !== "credentials" && token.id) {
        const dbUser = await db.user.findUnique({
          where: { id: token.id as string },
          include: {
            tenants: { include: { tenant: true } },
          },
        })
        if (dbUser) {
          const { getGlobalWorkspaceId } = await import("@/lib/settings")
          const globalTenantId = await getGlobalWorkspaceId()
          
          token.role = dbUser.role === "admin" || dbUser.role === "karyawan" ? "user" : dbUser.role
          token.plan = dbUser.plan
          token.picture = dbUser.image
          token.tenants = dbUser.tenants
            .filter((t) => t.tenant.id !== globalTenantId && t.tenant.slug !== globalTenantId)
            .map((t) => ({
              id: t.tenant.id,
              slug: t.tenant.slug,
              name: t.tenant.name,
              role: t.role,
              customPermissions: t.customPermissions,
            }))
        }
      }
      return token
    },
    async session({ session, token }) {
      if ((token as any)?.deleted || !token?.id) {
        return { ...session, user: undefined as any }
      }
      if (token) {
        session.user.id = token.id as string
        session.user.role = token.role as string
        session.user.plan = token.plan as string
        if (token.name) session.user.name = token.name
        session.user.image = (token.picture as string) || null
        session.user.tenants = token.tenants as Array<{
          id: string
          slug: string
          name: string
          role: string
          customPermissions?: any
        }>
      }
      return session
    },
  },
  events: {
    async signIn({ user }) {
      // Update last login time and log
      if (user.id) {
        await db.user.update({
          where: { id: user.id },
          data: { updatedAt: new Date() },
        }).catch(() => {})
        logAudit({
          userId: user.id,
          action: AuditAction.LOGIN,
          entity: "User",
          entityId: user.id,
        })
      }
    },
  },
}

// A browser rejects a Set-Cookie whose Domain doesn't match (or isn't a
// parent of) the host that served the response — it doesn't fall back to a
// host-only cookie, it drops the cookie entirely. COOKIE_DOMAIN above
// (`.sacms.cloud`) only works for the platform's own subdomains. A tenant's
// external custom domain (e.g. admin.bangparjo.shop) needs a host-only
// cookie instead, or the session cookie silently never gets stored — login
// appears to succeed (NextAuth's callback redirects fine) but every
// subsequent request looks unauthenticated, bouncing straight back to
// /login. Only the route handler that actually issues Set-Cookie
// (src/app/api/auth/[...nextauth]/route.ts) needs this; every
// getServerSession(authOptions)/getToken() call elsewhere only READS
// incoming cookies, which doesn't depend on the Domain attribute at all.
export function getAuthOptionsForHost(isPlatform: boolean): NextAuthOptions {
  if (isPlatform) return authOptions
  return {
    ...authOptions,
    cookies: {
      ...authOptions.cookies,
      sessionToken: {
        name: authOptions.cookies!.sessionToken!.name!,
        options: { ...authOptions.cookies!.sessionToken!.options, domain: undefined },
      },
      callbackUrl: {
        name: authOptions.cookies!.callbackUrl!.name!,
        options: { ...authOptions.cookies!.callbackUrl!.options, domain: undefined },
      },
    },
  }
}

declare module "next-auth" {
  interface User {
    role: string
    plan: string
    tenants: Array<{
      id: string
      slug: string
      name: string
      role: string
      customPermissions?: any
    }>
  }
  interface Session {
    user: User & {
      id: string
      email: string
      name: string
      role: string
      plan: string
      tenants: Array<{
        id: string
        slug: string
        name: string
        role: string
        customPermissions?: any
      }>
    }
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string
    role: string
    plan: string
    authIssuedAtMs?: number
    tenants: Array<{
      id: string
      slug: string
      name: string
      role: string
      customPermissions?: any
    }>
  }
}
