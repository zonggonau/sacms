import type { Metadata } from "next"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db, getTenantDb } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { redirect, notFound } from "next/navigation"
import { ContentEntriesManager } from "@/components/cms/content-entries-manager"
import { redactPasswordFields } from "@/lib/content/password-redaction"
import { parseSchemaFieldOptions } from "@/actions/content-pipeline"
import { isStudioFieldEnabled } from "@/lib/field-visibility"
import { resolveRelationTargetSlug } from "@/lib/relation-labels"
import { TenantDatabaseUnavailableError } from "@/lib/tenant-database-error"
import { WorkspaceDbUnavailable } from "@/components/dashboard/workspace-db-unavailable"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenant: string; slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const label = slug
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
  return {
    title: `${label} — Content Manager | SaCMS`,
  }
}

export default async function CMSContentTypeEntriesPage({ 
  params 
}: { 
  params: Promise<{ tenant: string; slug: string }> 
}) {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect("/auth/login")

  const { tenant: tenantSlug, slug: contentTypeSlug } = await params

  const access = await getTenantAccess(session, tenantSlug)
  if (!access) redirect("/dashboard")

  const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
  if (!rbac.allowed) redirect(`/dashboard/${tenantSlug}/cms`)

  let tenantDb: Awaited<ReturnType<typeof getTenantDb>>
  try {
    tenantDb = await getTenantDb(tenantSlug)
  } catch (error) {
    if (error instanceof TenantDatabaseUnavailableError) {
      return (
        <WorkspaceDbUnavailable
          tenantSlug={access.tenant.slug || tenantSlug}
          canManageOwnerInfra={isWorkspaceAdmin(access.role)}
        />
      )
    }
    throw error
  }

  const contentType = await tenantDb.contentType.findFirst({
    where: {
      slug: contentTypeSlug,
      draftTemplateId: null,
      OR: [
        { tenantId: access.tenantId },
        { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
      ]
    },
    include: { schemaFields: { orderBy: { order: 'asc' } } },
  })

  if (!contentType) notFound()
  
  const normalizedFields = parseSchemaFieldOptions(contentType.schemaFields)
  const mappedContentType = {
    ...contentType,
    fields: normalizedFields,
  }

  // First page only — ContentEntriesManager's "Muat Lebih Banyak" button
  // fetches subsequent pages client-side via getEntriesAction once the user
  // scrolls past this initial batch, so collections larger than 200 stay
  // fully searchable instead of being silently truncated.
  const [entries, totalEntriesCount] = await Promise.all([
    tenantDb.contentEntry.findMany({
      where: {
        contentTypeId: contentType.id,
        tenantId: access.tenantId,
        deletedAt: null,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 200,
    }),
    tenantDb.contentEntry.count({
      where: {
        contentTypeId: contentType.id,
        tenantId: access.tenantId,
        deletedAt: null,
      },
    }),
  ])

  // Parse JSON data robustly and redact password fields before passing to Client Component
  const parsedEntries = entries.map((e) => {
    let parsedData = e.data
    if (typeof e.data === 'string') {
      try { parsedData = JSON.parse(e.data) } catch { parsedData = {} }
    }
    return {
      ...e,
      data: redactPasswordFields(parsedData, mappedContentType.fields),
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
      publishedAt: e.publishedAt ? e.publishedAt.toISOString() : null,
      scheduledAt: e.scheduledAt ? e.scheduledAt.toISOString() : null,
    }
  })

  // Batch fetch human-readable labels for relations (pass master `db` as schema fallback for BYODB workspaces)
  const { batchFetchRelationLabels } = await import("@/lib/relation-labels")
  const relationLabels = await batchFetchRelationLabels(
    tenantDb,
    access.tenantId,
    parsedEntries,
    mappedContentType.fields,
    { schemaDb: db },
  )

  // Load schemas of all related content types (and Member targets) for column configurator
  const relationSlugs = Array.from(
    new Set(
      mappedContentType.fields
        .filter((f) => (f.type === "relation" || f.relationSlug) && (f.options as any)?.targetModel !== "member")
        .map((f) => resolveRelationTargetSlug(f))
        .filter(Boolean)
    )
  ) as string[]

  const hasMemberRelation = mappedContentType.fields.some(
    (f) => f.type === "relation" && (f.options as any)?.targetModel === "member"
  )

  const relatedSchemas: Record<string, { name: string; slug: string; fields: any[] }> = {}
  if (hasMemberRelation) {
    relatedSchemas["__member__"] = {
      name: "Member",
      slug: "__member__",
      fields: [
        { id: "member-name", name: "Nama", slug: "name", type: "text", required: false },
        { id: "member-email", name: "Email", slug: "email", type: "email", required: false },
        { id: "member-role", name: "Peran", slug: "role", type: "text", required: false },
      ],
    }
  }
  if (relationSlugs.length > 0) {
    const relWhere = {
      slug: { in: relationSlugs },
      draftTemplateId: null,
      OR: [
        { tenantId: access.tenantId },
        { tenantId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } },
      ]
    }
    let relatedTypes = await tenantDb.contentType.findMany({
      where: relWhere,
      include: { schemaFields: { orderBy: { order: "asc" } } }
    })
    if (relatedTypes.length === 0 && tenantDb !== db) {
      relatedTypes = await db.contentType.findMany({
        where: relWhere,
        include: { schemaFields: { orderBy: { order: "asc" } } }
      })
    }

    for (const rt of relatedTypes) {
      const safeRelFields = parseSchemaFieldOptions(rt.schemaFields)
        .filter((f) => f.type !== "password" && isStudioFieldEnabled(f))
        .map((f) => ({
          id: f.id,
          name: f.name,
          slug: f.slug,
          type: f.type,
          required: f.required,
          options: f.options,
        }))
      relatedSchemas[rt.slug] = {
        name: rt.name,
        slug: rt.slug,
        fields: safeRelFields,
      }
    }
  }

  // Author filter dropdown — TenantMember/User always live in the shared
  // `db`, never a tenant's dedicated DB (same reason resolveWriteContext in
  // actions/content.ts looks up membership via `db`, not `tenantDb`).
  const tenantMembers = await db.tenantMember.findMany({
    where: { tenantId: access.tenantId },
    include: { user: { select: { id: true, name: true, email: true } } },
  })
  const authors = tenantMembers.map((m) => ({
    id: m.user.id,
    name: m.user.name,
    email: m.user.email,
  }))

  // Enforce plan limits for content entries
  const { enforcePlanLimit } = await import("@/lib/plan-enforcement")
  const enforcement = await enforcePlanLimit(access.tenantId, "content_entries", session.user.id)
  const isLimitReached = !enforcement.allowed
  const limit = enforcement.max
  const currentCount = enforcement.current

  return (
    <ContentEntriesManager 
      contentType={mappedContentType}
      initialEntries={parsedEntries}
      initialTotalCount={totalEntriesCount}
      initialRelationLabels={relationLabels}
      relatedSchemas={relatedSchemas}
      authors={authors}
      tenantSlug={tenantSlug}
      contentTypeSlug={contentTypeSlug}
      isLimitReached={isLimitReached}
      limit={limit}
      currentCount={currentCount}
      userRole={access.role}
      customPermissions={access.customPermissions ?? null}
    />
  )
}

