import { NextResponse } from "next/server"
import { db, evictOwnerMasterInfraCache } from "@/lib/database"
import { z } from "zod/v4"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"
import { revokeUserSessions } from "@/lib/auth-revocation"

/** Never return these straight from a Prisma `update()`/`findUnique()` call —
 *  password is a bcrypt hash, masterDatabaseUrl / masterStorageConfig hold
 *  raw Enterprise DB/S3 credentials. */
const SAFE_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  plan: true,
  image: true,
  emailVerified: true,
  aiCreditsUsed: true,
  aiCreditsExtra: true,
  createdAt: true,
  updatedAt: true,
} as const

const SAFE_TENANT_SUMMARY_SELECT = {
  id: true,
  name: true,
  slug: true,
  plan: true,
  status: true,
} as const

const ADMIN_ASSIGNABLE_ROLES = ["owner", "user", "employee", "finance"] as const
const ALL_ASSIGNABLE_ROLES = [...ADMIN_ASSIGNABLE_ROLES, "super_admin", "developer"] as const

const updateUserSchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(100).optional().nullable(),
  role: z.enum(ALL_ASSIGNABLE_ROLES).optional(),
  email: z.string().trim().toLowerCase().email("Format email tidak valid").optional(),
  password: z.string().min(8, "Kata sandi minimal 8 karakter").max(128).optional().nullable(),
})

export const GET = withAdminAuth(
  async (_request, context) => {
    const { userId } = await context.params
    const [user, override] = await Promise.all([
      db.user.findUnique({
        where: { id: userId },
        select: {
          ...SAFE_USER_SELECT,
          tenants: {
            select: {
              id: true,
              role: true,
              tenant: {
                select: SAFE_TENANT_SUMMARY_SELECT,
              },
            },
          },
        },
      }),
      db.customPlanOverride?.findUnique
        ? db.customPlanOverride.findUnique({ where: { userId } }).catch(() => null)
        : Promise.resolve(null),
    ])

    if (!user) return apiError("not_found", { message: "User not found" })
    return NextResponse.json({ user, override })
  },
)

export const PATCH = withAdminAuth(
  async (request, context, { session }) => {
    const { userId } = await context.params
    const isSuperAdmin = session.user.role === "super_admin"

    const target = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true },
    })
    if (!target) return apiError("not_found", { message: "User not found" })

    if (target.role === "super_admin" && !isSuperAdmin) {
      return apiError("forbidden", { message: "Only a super admin can modify a super admin account" })
    }

    const body = await readJson(request, updateUserSchema)
    if (!body.ok) return body.response

    const updateData: Record<string, unknown> = { ...body.data }

    // Role changes are the escalation surface — gate them hard.
    let roleChanged = false
    if (updateData.role !== undefined) {
      if (updateData.role === target.role) {
        delete updateData.role
      } else if (userId === session.user.id) {
        return apiError("forbidden", { message: "Anda tidak dapat mengubah peran akun Anda sendiri" })
      } else if (updateData.role === "super_admin" && !isSuperAdmin) {
        return apiError("forbidden", { message: "Only a super admin can grant the super admin role" })
      } else if (updateData.role === "developer" && !isSuperAdmin) {
        return apiError("forbidden", { message: "Only a super admin can grant the developer role" })
      } else if (!isSuperAdmin && !ADMIN_ASSIGNABLE_ROLES.includes(updateData.role as (typeof ADMIN_ASSIGNABLE_ROLES)[number])) {
        return apiError("forbidden", { message: "You cannot assign that role" })
      } else {
        roleChanged = true
      }
    }

    let passwordReset = false
    if (updateData.password) {
      const { hashPassword } = await import("@/lib/auth")
      updateData.password = await hashPassword(updateData.password as string)
      passwordReset = true
    } else {
      delete updateData.password
    }

    let emailChanged = false
    if (typeof updateData.email === "string") {
      const normalizedEmail = updateData.email.trim().toLowerCase()
      if (normalizedEmail === target.email.trim().toLowerCase()) {
        delete updateData.email
      } else {
        const clash = await db.user.findFirst({
          where: {
            email: { equals: normalizedEmail, mode: "insensitive" },
            id: { not: userId },
          },
          select: { id: true },
        })
        if (clash) {
          return apiError("conflict", { message: "Alamat email tersebut sudah digunakan akun lain" })
        }
        updateData.email = normalizedEmail
        emailChanged = true
      }
    }

    const user = await db.user.update({
      where: { id: userId },
      data: updateData,
      select: SAFE_USER_SELECT,
    })

    // Immediately terminate active sessions whenever credentials, email, or role change
    if (passwordReset || roleChanged || emailChanged) {
      await Promise.all([
        revokeUserSessions(userId),
        db.session?.deleteMany ? db.session.deleteMany({ where: { userId } }).catch(() => {}) : Promise.resolve(),
        emailChanged && db.verificationToken?.deleteMany
          ? db.verificationToken.deleteMany({ where: { identifier: target.email } }).catch(() => {})
          : Promise.resolve(),
      ])
    }

    const auditAction = passwordReset
      ? AuditAction.USER_PASSWORD_RESET
      : roleChanged
        ? AuditAction.USER_ROLE_CHANGED
        : AuditAction.USER_UPDATED

    logAudit({
      userId: session.user.id,
      action: auditAction,
      entity: "User",
      entityId: userId,
      data: {
        targetEmail: user.email,
        changedFields: Object.keys(updateData),
        ...(roleChanged ? { roleChangedFrom: target.role, roleChangedTo: updateData.role } : {}),
        ...(emailChanged ? { emailChangedFrom: target.email, emailChangedTo: user.email } : {}),
        passwordReset,
        sessionsRevoked: passwordReset || roleChanged || emailChanged,
      },
    })

    return NextResponse.json({
      user,
      sessionsRevoked: passwordReset || roleChanged || emailChanged,
    })
  },
)

export const DELETE = withAdminAuth(
  async (request, context, { session }) => {
    const { userId } = await context.params
    const isSuperAdmin = session.user.role === "super_admin"

    if (session.user.id === userId) {
      return apiError("validation", { message: "Anda tidak dapat menghapus akun Anda sendiri" })
    }

    const targetUser = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true },
    })

    if (!targetUser) return apiError("not_found", { message: "User not found" })

    if (targetUser.role === "super_admin" && !isSuperAdmin) {
      return apiError("forbidden", { message: "Only a super admin can delete a super admin account" })
    }

    let confirmEmail: string | null = null
    let force = false
    try {
      const body = await request.json()
      confirmEmail = body?.confirmEmail || null
      force = body?.force === true
    } catch {
      const url = new URL(request.url)
      confirmEmail = url.searchParams.get("confirmEmail")
      force = url.searchParams.get("force") === "true"
    }

    if (!confirmEmail || confirmEmail.trim().toLowerCase() !== targetUser.email.trim().toLowerCase()) {
      return apiError("validation", { message: "Konfirmasi email tidak sesuai. Penghapusan dibatalkan." })
    }

    // Detect active workspaces where this user is the sole owner (or direct Tenant.ownerId)
    const ownerMemberships = await db.tenantMember.findMany({
      where: { userId, role: "owner" },
      select: {
        tenantId: true,
        tenant: { select: { id: true, name: true, slug: true, status: true } },
      },
    })
    const activeOwnedTenantIds = ownerMemberships
      .filter((m) => m.tenant && m.tenant.status !== "deleted" && m.tenant.status !== "deleting")
      .map((m) => m.tenantId)

    const soleOwnedWorkspaces: Array<{ id: string; name: string; slug: string }> = []
    if (activeOwnedTenantIds.length > 0) {
      const otherOwners = await db.tenantMember.findMany({
        where: {
          tenantId: { in: activeOwnedTenantIds },
          role: "owner",
          userId: { not: userId },
        },
        select: { tenantId: true },
      })
      const sharedOwnerSet = new Set(otherOwners.map((o) => o.tenantId))
      for (const m of ownerMemberships) {
        if (m.tenant && m.tenant.status !== "deleted" && m.tenant.status !== "deleting" && !sharedOwnerSet.has(m.tenantId)) {
          soleOwnedWorkspaces.push({ id: m.tenant.id, name: m.tenant.name, slug: m.tenant.slug })
        }
      }
    }

    if (soleOwnedWorkspaces.length > 0 && !force) {
      return apiError("conflict", {
        message: `Akun ini masih menjadi pemilik tunggal dari ${soleOwnedWorkspaces.length} workspace aktif (${soleOwnedWorkspaces.map((w) => w.name).join(", ")}). Pindahkan kepemilikan terlebih dahulu atau centang konfirmasi paksa hapus.`,
        details: {
          soleOwnedWorkspaces,
          requiresForce: true,
        },
      })
    }

    const txResult = await db.$transaction(async (tx) => {
      if (targetUser.role === "super_admin") {
        if (typeof tx.$executeRaw === "function") {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform-super-admin-delete'))`
        }
        const superAdminCount = await tx.user.count({ where: { role: "super_admin" } })
        if (superAdminCount <= 1) {
          return { blockedLastSuperAdmin: true as const }
        }
      }

      await tx.subscription.updateMany({
        where: { userId, tenantId: null },
        data: { status: "archived", cancelAtPeriodEnd: true },
      })
      await tx.subscription.updateMany({
        where: { userId },
        data: { userId: null, userNameSnapshot: targetUser.name },
      })

      await tx.customPlanOverride.deleteMany({ where: { userId } })
      await tx.aiQuotaLedger.deleteMany({ where: { userId } })
      if (tx.verificationToken?.deleteMany) {
        await tx.verificationToken.deleteMany({ where: { identifier: targetUser.email } })
      }
      await tx.account.deleteMany({ where: { userId } })
      await tx.session.deleteMany({ where: { userId } })
      await tx.tenantMember.deleteMany({ where: { userId } })
      await tx.user.delete({ where: { id: userId } })
      return { blockedLastSuperAdmin: false as const }
    })

    if (txResult.blockedLastSuperAdmin) {
      return apiError("validation", { message: "Tidak dapat menghapus Super Admin terakhir di platform" })
    }

    // Revoke any surviving JWT sessions & evict owner master-infra cache for owned workspaces
    await revokeUserSessions(userId)
    for (const tenantId of activeOwnedTenantIds) {
      evictOwnerMasterInfraCache(tenantId)
    }

    logAudit({
      userId: session.user.id,
      action: AuditAction.USER_DELETED,
      entity: "User",
      entityId: userId,
      data: {
        targetEmail: targetUser.email,
        targetRole: targetUser.role,
        force,
        soleOwnedWorkspaceCount: soleOwnedWorkspaces.length,
        deleted: true,
      },
    })

    return NextResponse.json({ success: true })
  },
)
