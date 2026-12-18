import { db } from "@/lib/database"
import { getPlatformSettings } from "@/lib/settings"

export type RegistrationMode = "open" | "invite_only" | "closed"

export const REGISTRATION_CLOSED_MESSAGE = "Pendaftaran akun baru sedang ditutup oleh admin platform."
export const REGISTRATION_INVITE_ONLY_MESSAGE =
  "Pendaftaran hanya melalui undangan. Minta admin workspace menambahkan email Anda sebagai anggota tim, lalu aktifkan akun lewat Lupa Kata Sandi di halaman masuk."

/**
 * The registrationMode (/admin/settings) that applies right now. A fresh
 * install with no super admin is always "open" so it can create its first one.
 */
export async function getEffectiveRegistrationMode(): Promise<RegistrationMode> {
  const { registrationMode } = await getPlatformSettings()
  return resolveRegistrationMode(registrationMode)
}

/**
 * The same answer for statically rendered pages. getPlatformSettings() goes
 * through Redis with a no-store fetch, and Next.js refuses that during a
 * background revalidation ("Page changed from static to dynamic at runtime"):
 * every marketing page then stayed frozen on its build-time content, with
 * fallback prices. This reads the one setting straight from the database.
 */
export async function getRegistrationModeForStaticPage(): Promise<RegistrationMode> {
  const row = await db.setting.findFirst({ where: { tenantId: null, key: "registrationMode" }, select: { value: true } })
  const mode = row?.value
  return resolveRegistrationMode(mode === "invite_only" || mode === "closed" ? mode : "open")
}

async function resolveRegistrationMode(registrationMode: RegistrationMode): Promise<RegistrationMode> {
  if (registrationMode === "open") return "open"
  const hasSuperAdmin = await db.user.findFirst({ where: { role: "super_admin" }, select: { id: true } })
  return hasSuperAdmin ? registrationMode : "open"
}

/**
 * Why `email` may not create a new account, or null when it may. An "invite"
 * is the account a workspace admin creates through Tambah Anggota: a user row
 * that already belongs to at least one workspace.
 */
export async function registrationBlockReason(email: string): Promise<string | null> {
  const mode = await getEffectiveRegistrationMode()
  if (mode === "open") return null
  if (mode === "closed") return REGISTRATION_CLOSED_MESSAGE
  const invited = await db.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, tenants: { some: {} } },
    select: { id: true },
  })
  return invited ? null : REGISTRATION_INVITE_ONLY_MESSAGE
}
