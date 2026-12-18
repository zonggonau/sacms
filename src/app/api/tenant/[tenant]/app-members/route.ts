import { NextResponse } from "next/server"
import { z } from "zod"
import { db, getTenantDbById } from "@/lib/database"
import { hashMemberPassword } from "@/lib/member-auth"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"
import { checkMemberMetadata, memberFieldsSchema, readMemberFields } from "@/lib/member-fields"
import type { Prisma } from "@prisma/client"

const LIST_FIELDS = {
  id: true, email: true, name: true, avatar: true, role: true, status: true,
  metadata: true, createdAt: true, updatedAt: true, lastLoginAt: true, emailVerified: true,
} as const

const safeRedirectUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((u) => {
    try {
      const protocol = new URL(u).protocol
      return protocol === "https:" || protocol === "http:"
    } catch {
      return false
    }
  }, "Redirect URL harus menggunakan protokol http atau https")
  .or(z.literal(""))
  .nullable()
  .optional()

const safeOriginSchema = z
  .string()
  .trim()
  .url("Origin harus berupa URL valid (mis. https://app.domain.com)")
  .refine((raw) => {
    try {
      const parsed = new URL(raw)
      return (parsed.protocol === "https:" || parsed.protocol === "http:") && Boolean(parsed.hostname)
    } catch {
      return false
    }
  }, "Origin harus menggunakan protokol http atau https")
  .transform((raw) => new URL(raw).origin)

const CreateMemberSchema = z.object({
  email: z.string().email("Format email tidak valid").toLowerCase().trim(),
  name: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  password: z.string().min(8, "Kata sandi minimal 8 karakter").max(128),
  role: z.string().regex(/^[a-z0-9-]{1,60}$/).default("authenticated"),
  status: z.enum(["active", "suspended", "pending_verification"]).default("active"),
  emailVerified: z.boolean().optional(),
  metadata: z
    .record(z.string(), z.unknown())
    .refine((val) => JSON.stringify(val).length <= 16384, "Metadata payload too large")
    .optional(),
})

const PolicySchema = z.object({
  memberFields: memberFieldsSchema.optional(),
  memberDefaultRole: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
  allowMemberRegistration: z.boolean().optional(),
  requireMemberEmailVerification: z.boolean().optional(),
  memberEmailConfirmationRedirect: safeRedirectUrlSchema,
  memberPasswordResetRedirect: safeRedirectUrlSchema,
  allowedAuthOrigins: z
    .array(safeOriginSchema)
    .max(20, "Maksimal 20 origin CORS diizinkan")
    .transform((list) => Array.from(new Set(list)))
    .optional(),
})

function boundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number(raw ?? fallback)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

export const GET = withStaffAuth(async (request, _context, { access }) => {
  const url = new URL(request.url)
  const page = boundedInt(url.searchParams.get("page"), 1, 1, 100_000)
  const pageSize = boundedInt(url.searchParams.get("pageSize"), 25, 1, 100)
  const search = (url.searchParams.get("search") ?? "").trim().slice(0, 120)
  const role = (url.searchParams.get("role") ?? "").trim().slice(0, 60)
  const status = (url.searchParams.get("status") ?? "").trim().slice(0, 40)

  const where: Record<string, unknown> = { tenantId: access.tenantId }
  if (search) {
    where.OR = [
      { email: { contains: search, mode: "insensitive" } },
      { name: { contains: search, mode: "insensitive" } },
    ]
  }
  if (role) where.role = role
  if (status) where.status = status

  const tenantDb = await getTenantDbById(access.tenantId)
  const [members, total, statusGroups] = await Promise.all([
    tenantDb.member.findMany({
      where,
      select: LIST_FIELDS,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    tenantDb.member.count({ where }),
    typeof tenantDb.member.groupBy === "function"
      ? tenantDb.member
          .groupBy({
            by: ["status"],
            where: { tenantId: access.tenantId },
            _count: true,
          })
          .catch(() => [] as Array<{ status: string; _count: number }>)
      : Promise.resolve([] as Array<{ status: string; _count: number }>),
  ])

  const stats = {
    total: 0,
    active: 0,
    pending_verification: 0,
    suspended: 0,
  }
  for (const row of statusGroups) {
    const count = Number(row._count) || 0
    stats.total += count
    if (row.status === "active") stats.active = count
    else if (row.status === "pending_verification") stats.pending_verification = count
    else if (row.status === "suspended") stats.suspended = count
  }

  return NextResponse.json(
    {
      members,
      stats,
      pagination: { page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)) },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}, { minRole: "admin" })

/** PATCH — update the workspace's headless member-auth policy. */
export const PATCH = withStaffAuth(
  async (request, _context, { access, session }) => {
    const body = await readJson(request, PolicySchema)
    if (!body.ok) return body.response

    const data: Prisma.TenantUpdateInput = {}
    if (body.data.memberFields !== undefined) data.memberFields = body.data.memberFields
    if (body.data.memberDefaultRole !== undefined) {
      const slug = body.data.memberDefaultRole
      if (slug === "public") return apiError("validation", { message: 'The "public" role is reserved for unauthenticated requests' })
      if (slug !== "authenticated") {
        const tenantDb = await getTenantDbById(access.tenantId)
        const known = await tenantDb.memberRole.findFirst({ where: { tenantId: access.tenantId, slug }, select: { id: true } })
        if (!known) return apiError("validation", { message: `Unknown member role: ${slug}` })
      }
      data.memberDefaultRole = slug
    }
    if (body.data.allowMemberRegistration !== undefined) {
      data.allowMemberRegistration = body.data.allowMemberRegistration
    }
    if (body.data.requireMemberEmailVerification !== undefined) {
      data.requireMemberEmailVerification = body.data.requireMemberEmailVerification
    }
    if (body.data.memberEmailConfirmationRedirect !== undefined) {
      data.memberEmailConfirmationRedirect = body.data.memberEmailConfirmationRedirect || null
    }
    if (body.data.memberPasswordResetRedirect !== undefined) {
      data.memberPasswordResetRedirect = body.data.memberPasswordResetRedirect || null
    }
    if (body.data.allowedAuthOrigins !== undefined) {
      data.allowedAuthOrigins = body.data.allowedAuthOrigins
    }

    const tenant = await db.tenant.update({
      where: { id: access.tenantId },
      data,
      select: {
        allowMemberRegistration: true,
        requireMemberEmailVerification: true,
        memberEmailConfirmationRedirect: true,
        memberPasswordResetRedirect: true,
        allowedAuthOrigins: true,
        memberFields: true,
        memberDefaultRole: true,
      },
    })
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_members.policy_updated",
      entity: "Tenant",
      entityId: access.tenantId,
      data: body.data,
    })
    return NextResponse.json({ policy: tenant }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)

export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const body = await readJson(request, CreateMemberSchema)
    if (!body.ok) return body.response
    const { email, name, password, role, status, emailVerified, metadata } = body.data

    if (role === "public") {
      return apiError("validation", { message: 'The "public" role is reserved for unauthenticated requests' })
    }

    const tenantDb = await getTenantDbById(access.tenantId)

    if (metadata) {
      const policy = await db.tenant.findUnique({ where: { id: access.tenantId }, select: { memberFields: true } })
      const problem = checkMemberMetadata(readMemberFields(policy?.memberFields), metadata, { actor: "admin" })
      if (problem) return apiError("validation", { message: problem })
    }

    if (role !== "authenticated") {
      const known = await tenantDb.memberRole.findFirst({
        where: { tenantId: access.tenantId, slug: role },
        select: { id: true },
      })
      if (!known) return apiError("validation", { message: `Unknown member role: ${role}` })
    }

    const existing = await tenantDb.member.findFirst({ where: { tenantId: access.tenantId, email } })
    if (existing) return apiError("conflict", { message: "Pengguna dengan email ini sudah terdaftar" })

    const passwordHash = await hashMemberPassword(password)
    const shouldMarkVerified = emailVerified ?? (status === "active")

    let member
    try {
      member = await tenantDb.member.create({
        data: {
          tenantId: access.tenantId,
          email,
          name: name ?? null,
          passwordHash,
          role,
          status,
          emailVerified: shouldMarkVerified ? new Date() : null,
          metadata: (metadata ?? {}) as any,
        },
        select: LIST_FIELDS,
      })
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === "P2002") {
        return apiError("conflict", { message: "Pengguna dengan email ini sudah terdaftar" })
      }
      throw err
    }

    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_member.created",
      entity: "Member",
      entityId: member.id,
      data: { email, role, status, emailVerified: shouldMarkVerified },
    })
    return NextResponse.json({ member }, { status: 201, headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)
