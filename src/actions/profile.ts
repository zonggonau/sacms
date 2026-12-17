"use server"

import { db } from "@/lib/database"
import { getServerSession } from "next-auth"
import { authOptions, verifyPassword } from "@/lib/auth"
import bcrypt from "bcrypt"
import { z } from "zod/v4"
import { rateLimit } from "@/lib/rate-limit"
import { logAudit, AuditAction } from "@/lib/audit-log"

// Matches SALT_ROUNDS in src/lib/auth.ts / src/lib/member-auth.ts (SEC-001).
const SALT_ROUNDS = 12

function isValidAvatarUrl(raw: string): boolean {
  const val = raw.trim()
  if (val.length === 0 || val.length > 512) return false
  if (val.startsWith("/upload/") || val.startsWith("/api/media/serve?") || val.startsWith("/api/public/media?")) {
    return !val.includes("..")
  }
  try {
    const parsed = new URL(val)
    return parsed.protocol === "https:"
  } catch {
    return false
  }
}

const updateProfileSchema = z.object({
  name: z.string().trim().min(1, "Nama wajib diisi").max(100, "Nama maksimal 100 karakter").optional(),
  password: z
    .string()
    .min(8, "Password minimal 8 karakter")
    .max(128, "Password maksimal 128 karakter")
    .optional(),
  currentPassword: z.string().max(128).optional(),
  image: z
    .union([
      z.null(),
      z.literal(""),
      z.string().max(512).refine(isValidAvatarUrl, "URL foto profil harus berupa path upload yang valid atau HTTPS"),
    ])
    .optional(),
})

export async function getProfileAction() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return { error: "Unauthorized" }
    }

    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, name: true, email: true, role: true, image: true }
    })

    if (!user) {
      return { error: "User not found" }
    }

    return { user }
  } catch (error) {
    console.error("Error fetching profile:", error)
    return { error: "Internal server error" }
  }
}

export async function updateProfileAction(data: { name?: string; password?: string; currentPassword?: string; image?: string | null }) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return { error: "Unauthorized" }
    }

    const parsed = updateProfileSchema.safeParse(data)
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Validation failed" }
    }

    const updateData: Record<string, unknown> = {}
    if (parsed.data.name) updateData.name = parsed.data.name
    if (parsed.data.image !== undefined) {
      updateData.image = parsed.data.image === "" ? null : parsed.data.image
    }
    if (parsed.data.password) {
      const limited = await rateLimit(`profile-password:${session.user.id}`, { limit: 5, windowSeconds: 900 })
      if (!limited.success) {
        return { error: "Terlalu banyak percobaan ganti password. Coba lagi beberapa menit lagi." }
      }

      const currentUser = await db.user.findUnique({
        where: { id: session.user.id },
        select: { password: true },
      })
      if (currentUser?.password) {
        const matches = parsed.data.currentPassword
          ? await verifyPassword(parsed.data.currentPassword, currentUser.password)
          : false
        if (!matches) {
          return { error: "Password saat ini salah" }
        }
      }

      updateData.password = await bcrypt.hash(parsed.data.password, SALT_ROUNDS)
    }

    const updatedUser = await db.user.update({
      where: { id: session.user.id },
      data: updateData,
      select: { id: true, name: true, email: true, role: true, image: true }
    })

    logAudit({
      userId: session.user.id,
      action: AuditAction.SETTINGS_UPDATED,
      entity: "user_profile",
      entityId: session.user.id,
      data: {
        updatedFields: Object.keys(updateData).filter((k) => k !== "password"),
        passwordChanged: Boolean(parsed.data.password),
      },
    })
    
    return { success: true, user: updatedUser }
  } catch (error) {
    console.error("Error updating profile:", error)
    return { error: "Internal server error" }
  }
}
