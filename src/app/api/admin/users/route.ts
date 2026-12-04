import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { validateBody } from "@/lib/validate"
import { createUserSchema } from "@/lib/validations"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"

const VALID_ROLE_FILTERS = new Set([
  "super_admin",
  "developer",
  "employee",
  "finance",
  "owner",
  "user",
  "legacy",
])

function resolveOrderBy(sort: string | null) {
  switch (sort) {
    case "oldest":
      return { createdAt: "asc" as const }
    case "name_asc":
      return { name: "asc" as const }
    case "email_asc":
      return { email: "asc" as const }
    default:
      return { createdAt: "desc" as const }
  }
}

// GET /api/admin/users - list account owners & platform admins with clamped pagination & filters
export const GET = withAdminAuth(
  async (request) => {
    const { searchParams } = new URL(request.url)
    const rawPage = Number.parseInt(searchParams.get("page") || "1", 10)
    const rawLimit = Number.parseInt(searchParams.get("limit") || "24", 10)
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : 24
    const search = (searchParams.get("search") || "").trim()
    const roleFilter = (searchParams.get("role") || "all").trim().toLowerCase()
    const verifiedFilter = (searchParams.get("verified") || "all").trim().toLowerCase()
    const planFilter = (searchParams.get("plan") || "all").trim().toLowerCase()
    const sort = searchParams.get("sort")

    // Must list every real account holder, regular "user" role included —
    // not just literal tenant-owners. Retired "admin" and "karyawan" stay visible
    // so a super_admin can find and reassign them.
    const ownerFilter = {
      OR: [
        { role: { in: ["super_admin", "owner", "admin", "karyawan", "employee", "finance", "developer", "user"] } },
        { tenants: { some: { role: { in: ["owner", "admin"] } } } },
        { tenants: { none: {} } },
      ],
    }

    const baseAnd: any[] = [ownerFilter]
    if (search) {
      baseAnd.push({
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
        ],
      })
    }
    if (roleFilter !== "all" && VALID_ROLE_FILTERS.has(roleFilter)) {
      if (roleFilter === "legacy") {
        baseAnd.push({ role: { in: ["admin", "karyawan"] } })
      } else {
        baseAnd.push({ role: roleFilter })
      }
    }
    if (verifiedFilter === "verified") {
      baseAnd.push({ emailVerified: { not: null } })
    } else if (verifiedFilter === "unverified") {
      baseAnd.push({ emailVerified: null })
    }
    if (planFilter && planFilter !== "all") {
      baseAnd.push({ plan: { equals: planFilter, mode: "insensitive" } })
    }

    const where = { AND: baseAnd }

    const [
      total,
      users,
      superAdminCount,
      staffCount,
      accountOwnerCount,
      withWorkspaceCount,
      unverifiedCount,
    ] = await Promise.all([
      db.user.count({ where }),
      db.user.findMany({
        where,
        select: {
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
          tenants: {
            select: {
              role: true,
              tenant: { select: { id: true, name: true, slug: true, plan: true, status: true } },
            },
          },
        },
        orderBy: resolveOrderBy(sort),
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.user.count({ where: { AND: [...baseAnd, { role: "super_admin" }] } }),
      db.user.count({ where: { AND: [...baseAnd, { role: { in: ["developer", "employee", "finance"] } }] } }),
      db.user.count({ where: { AND: [...baseAnd, { role: { in: ["owner", "user"] } }] } }),
      db.user.count({ where: { AND: [...baseAnd, { tenants: { some: {} } }] } }),
      db.user.count({ where: { AND: [...baseAnd, { emailVerified: null }] } }),
    ])

    // Attach lightweight override indicator for the current page
    const userIds = users.map((u) => u.id)
    const overrides =
      userIds.length > 0 && db.customPlanOverride?.findMany
        ? await db.customPlanOverride
            .findMany({
              where: { userId: { in: userIds } },
              select: { userId: true, maxWorkspaces: true, maxAiCredits: true },
            })
            .catch(() => [] as Array<{ userId: string | null; maxWorkspaces: number | null; maxAiCredits: number | null }>)
        : []
    const overrideMap = new Map(overrides.filter((o) => o.userId).map((o) => [o.userId!, o]))

    const enrichedUsers = users.map((u) => {
      const ownedWorkspaceCount = (u.tenants || []).filter((t) => t.role === "owner").length
      const override = overrideMap.get(u.id) ?? null
      return {
        ...u,
        ownedWorkspaceCount,
        hasCustomOverride: Boolean(override && (override.maxWorkspaces !== null || override.maxAiCredits !== null)),
      }
    })

    return NextResponse.json({
      users: enrichedUsers,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      stats: {
        superAdminCount,
        staffCount,
        accountOwnerCount,
        withWorkspaceCount,
        unverifiedCount,
      },
    })
  },
)

const ADMIN_CREATABLE_ROLES = new Set(["owner", "user", "employee", "finance"])

// POST /api/admin/users - create a user
export const POST = withAdminAuth(
  async (request, _context, { session }) => {
    const result = await validateBody(request, createUserSchema)
    if ("error" in result) return result.error
    const { name, password, requireVerification = true } = result.data
    const normalizedEmail = result.data.email.trim().toLowerCase()
    const requestedRole = result.data.role || "owner"

    const isSuperAdmin = session.user.role === "super_admin"
    if (requestedRole === "super_admin" && !isSuperAdmin) {
      return apiError("forbidden", { message: "Only a super admin can create a super admin account" })
    }
    if (!isSuperAdmin && !ADMIN_CREATABLE_ROLES.has(requestedRole)) {
      return apiError("forbidden", { message: "You cannot create a user with that role" })
    }

    const existing = await db.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: "insensitive" } },
      select: { id: true },
    })
    if (existing) {
      return apiError("conflict", { message: "Pengguna dengan email tersebut sudah terdaftar" })
    }

    const { hashPassword } = await import("@/lib/auth")
    const hashedPassword = password ? await hashPassword(password) : null

    const user = await db.user.create({
      data: {
        email: normalizedEmail,
        name: name.trim() || null,
        role: requestedRole,
        password: hashedPassword,
        emailVerified: requireVerification ? null : new Date(),
      },
      select: { id: true, email: true, name: true, role: true, emailVerified: true, createdAt: true },
    })

    logAudit({
      userId: session.user.id,
      action: AuditAction.USER_CREATED,
      entity: "User",
      entityId: user.id,
      data: {
        targetEmail: user.email,
        targetRole: user.role,
        requireVerification,
        createdByAdmin: true,
      },
    })

    return NextResponse.json({ user })
  },
)
