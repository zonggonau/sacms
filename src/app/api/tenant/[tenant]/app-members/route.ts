import { NextResponse } from "next/server"
import { z } from "zod"
import { db, getTenantDbById } from "@/lib/database"
import { hashMemberPassword } from "@/lib/member-auth"
import { withStaffAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"

const LIST_FIELDS = {
  id: true, email: true, name: true, avatar: true, role: true, status: true,
  metadata: true, createdAt: true, updatedAt: true, lastLoginAt: true, emailVerified: true,
} as const

const safeRedirectUrlSchema = z
  .string()
  .url()
  .refine((u) => {
    try {
      const protocol = new URL(u).protocol
      return protocol === "https:" || protocol === "http:"
    } catch {
      return false
    }
  }, "Redirect URL must use http or https")
  .or(z.literal(""))
  .nullable()
  .optional()

const CreateMemberSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  name: z.string().min(1).max(120).optional(),
  password: z.string().min(8).max(128),
  role: z.string().regex(/^[a-z0-9-]{1,60}$/).default("authenticated"),
  status: z.enum(["active", "suspended", "pending_verification"]).default("active"),
  metadata: z
    .record(z.string(), z.unknown())
    .refine((val) => JSON.stringify(val).length <= 16384, "Metadata payload too large")
    .optional(),
})

const PolicySchema = z.object({
  allowMemberRegistration: z.boolean().optional(),
  requireMemberEmailVerification: z.boolean().optional(),
  memberEmailConfirmationRedirect: safeRedirectUrlSchema,
  memberPasswordResetRedirect: safeRedirectUrlSchema,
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
  const [members, total] = await Promise.all([
    tenantDb.member.findMany({
      where,
      select: LIST_FIELDS,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    tenantDb.member.count({ where }),
  ])

  return NextResponse.json(
    {
      members,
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

    const data: Record<string, boolean | string | null> = {}
    if (body.data.allowMemberRegistration !== undefined) data.allowMemberRegistration = body.data.allowMemberRegistration
    if (body.data.requireMemberEmailVerification !== undefined) {
      data.requireMemberEmailVerification = body.data.requireMemberEmailVerification
    }
    if (body.data.memberEmailConfirmationRedirect !== undefined) {
      data.memberEmailConfirmationRedirect = body.data.memberEmailConfirmationRedirect || null
    }
    if (body.data.memberPasswordResetRedirect !== undefined) {
      data.memberPasswordResetRedirect = body.data.memberPasswordResetRedirect || null
    }

    const tenant = await db.tenant.update({
      where: { id: access.tenantId },
      data,
      select: {
        allowMemberRegistration: true,
        requireMemberEmailVerification: true,
        memberEmailConfirmationRedirect: true,
        memberPasswordResetRedirect: true,
      },
    })
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_members.policy_updated",
      entity: "Tenant",
      entityId: access.tenantId,
      data,
    })
    return NextResponse.json({ policy: tenant }, { headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)

export const POST = withStaffAuth(
  async (request, _context, { access, session }) => {
    const body = await readJson(request, CreateMemberSchema)
    if (!body.ok) return body.response
    const { email, name, password, role, status, metadata } = body.data

    if (role === "public") {
      return apiError("validation", { message: 'The "public" role is reserved for unauthenticated requests' })
    }

    const tenantDb = await getTenantDbById(access.tenantId)

    if (role !== "authenticated") {
      const known = await tenantDb.memberRole.findFirst({
        where: { tenantId: access.tenantId, slug: role },
        select: { id: true },
      })
      if (!known) return apiError("validation", { message: `Unknown member role: ${role}` })
    }

    const existing = await tenantDb.member.findFirst({ where: { tenantId: access.tenantId, email } })
    if (existing) return apiError("conflict", { message: "A member with this email already exists" })

    const passwordHash = await hashMemberPassword(password)
    const member = await tenantDb.member.create({
      data: { tenantId: access.tenantId, email, name, passwordHash, role, status, metadata: metadata as any },
      select: LIST_FIELDS,
    })
    logAudit({
      tenantId: access.tenantId,
      userId: session.user.id,
      action: "app_member.created",
      entity: "Member",
      entityId: member.id,
      data: { email, role, status },
    })
    return NextResponse.json({ member }, { status: 201, headers: { "Cache-Control": "private, no-store" } })
  },
  { minRole: "admin" },
)
