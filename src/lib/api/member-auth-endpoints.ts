// The member (end-user) auth endpoints shown on the Members page, in the API
// Explorer and in the MCP API guide. One list, so the three cannot drift apart.

export interface MemberAuthEndpoint {
  method: "GET" | "POST" | "PATCH" | "DELETE"
  /** Path under /api/public/{tenant}/auth/ */
  path: string
  desc: string
  /** MCP guide text (English, like the rest of the guide). */
  guide: string
  /** "member": needs the accessToken of a signed-in member. "none": no token at all. */
  auth: "none" | "member"
  body?: Record<string, unknown>
}

export const MEMBER_AUTH_ENDPOINTS: readonly MemberAuthEndpoint[] = [
  { method: "POST", path: "register", auth: "none", desc: "Daftar pengguna baru", guide: "Sign up. Custom member fields go in `metadata`. 202 without tokens when email verification is required.", body: { email: "user@example.com", password: "", name: "", metadata: {} } },
  { method: "POST", path: "login", auth: "none", desc: "Login, menghasilkan accessToken & refreshToken", guide: "Sign in. Returns accessToken (15 minutes), refreshToken and user.", body: { email: "user@example.com", password: "" } },
  { method: "POST", path: "refresh", auth: "none", desc: "Tukar refreshToken dengan accessToken baru", guide: "New accessToken. The refreshToken is single-use and replaced, unless `rotate: false`.", body: { refreshToken: "" } },
  { method: "GET", path: "me", auth: "member", desc: "Baca profil pengguna yang login", guide: "The signed-in member's profile." },
  { method: "PATCH", path: "me", auth: "member", desc: "Ubah profil pengguna yang login", guide: "Update name, avatar or metadata.", body: { name: "Nama Baru", metadata: {} } },
  { method: "POST", path: "change-password", auth: "member", desc: "Ubah kata sandi saat login", guide: "Change the password.", body: { currentPassword: "", password: "", passwordConfirmation: "" } },
  { method: "GET", path: "sessions", auth: "member", desc: "Lihat perangkat yang sedang login", guide: "The member's active sessions (devices)." },
  { method: "DELETE", path: "sessions", auth: "member", desc: "Cabut sesi: sisakan satu, pilih sessionId, atau {} untuk semua", guide: "Revoke one session (`sessionId`), all others (`keepRefreshToken`), or all (empty body).", body: { keepRefreshToken: "" } },
  { method: "POST", path: "forgot-password", auth: "none", desc: "Kirim email kode reset kata sandi", guide: "Email a reset code. Always 200.", body: { email: "user@example.com" } },
  { method: "POST", path: "reset-password", auth: "none", desc: "Terapkan kata sandi baru dengan kode", guide: "Set a new password with the emailed code.", body: { code: "", password: "", passwordConfirmation: "" } },
  { method: "POST", path: "email-confirmation", auth: "none", desc: "Konfirmasi kode verifikasi email", guide: "Confirm the emailed verification code.", body: { code: "" } },
  { method: "POST", path: "send-email-confirmation", auth: "none", desc: "Kirim ulang email verifikasi", guide: "Send the verification email again. Always 200.", body: { email: "user@example.com" } },
  { method: "POST", path: "logout", auth: "none", desc: "Cabut refreshToken saat logout", guide: "Revoke this refreshToken.", body: { refreshToken: "" } },
]

/** Stable id for selects and links, e.g. "PATCH|me". */
export const memberAuthId = (endpoint: Pick<MemberAuthEndpoint, "method" | "path">) => `${endpoint.method}|${endpoint.path}`

export const findMemberAuthEndpoint = (id: string | null) => MEMBER_AUTH_ENDPOINTS.find((e) => memberAuthId(e) === id)

/** The member endpoint a typed URL points at, or undefined for content URLs. */
export function matchMemberAuthEndpoint(method: string, url: string, tenant: string): MemberAuthEndpoint | undefined {
  const path = url.trim().split(/[?#]/)[0].replace(/\/$/, "")
  const marker = `/api/public/${tenant}/auth/`
  const at = path.indexOf(marker)
  return at === -1 ? undefined : findMemberAuthEndpoint(`${method}|${path.slice(at + marker.length)}`)
}
