import { getServerSession } from "next-auth"
import { redirect, notFound } from "next/navigation"
import { authOptions } from "@/lib/auth"
import { db, getTenantDb } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import { TenantDatabaseUnavailableError } from "@/lib/tenant-database-error"
import { WorkspaceDbUnavailable } from "@/components/dashboard/workspace-db-unavailable"
import { parseSchemaFieldOptions } from "@/actions/content-pipeline"
import { isStudioFieldEnabled } from "@/lib/field-visibility"
import { redactPasswordFields } from "@/lib/content/password-redaction"
import { batchFetchRelationLabels, extractEntryLabel } from "@/lib/relation-labels"
import { CmsPreviewClient, type PreviewFieldItem } from "@/components/cms/cms-preview-client"

function parseJsonRecord(raw: unknown): Record<string, unknown> {
  if (!raw) return {}
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
}

export default async function ContentPreview({
  params,
  searchParams,
}: {
  params: Promise<{ tenant: string; kind: string; id: string }>
  searchParams: Promise<{ locale?: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect("/auth/login")

  const [{ tenant, kind, id }, sp] = await Promise.all([params, searchParams])
  const requestedLocale = typeof sp?.locale === "string" && sp.locale.trim() ? sp.locale.trim() : undefined
  const access = await getTenantAccess(session, tenant)
  if (!access || !(await checkPermission(tenant, PERMISSIONS.CONTENT_READ)).allowed) notFound()

  // Single Types preview is restricted to workspace admins/owners
  if (kind === "single" && !isWorkspaceAdmin(access.role)) {
    notFound()
  }

  let tenantDb: Awaited<ReturnType<typeof getTenantDb>>
  try {
    tenantDb = await getTenantDb(tenant)
  } catch (error) {
    if (error instanceof TenantDatabaseUnavailableError) {
      return (
        <WorkspaceDbUnavailable
          tenantSlug={access.tenant.slug || tenant}
          canManageOwnerInfra={isWorkspaceAdmin(access.role)}
        />
      )
    }
    throw error
  }

  // Optional live site URL from verified custom domain or latest site deployment
  const [verifiedDomain, tenantMeta] = await Promise.all([
    db.customDomain
      .findFirst({
        where: { tenantId: access.tenantId, verifiedAt: { not: null } },
        select: { domain: true },
        orderBy: { createdAt: "desc" },
      })
      .catch(() => null),
    db.tenant
      .findUnique({
        where: { id: access.tenantId },
        select: { settings: true },
      })
      .catch(() => null),
  ])
  const settingsObj = parseJsonRecord(tenantMeta?.settings)
  const liveSiteUrl =
    (verifiedDomain?.domain ? `https://${verifiedDomain.domain}` : null) ||
    (typeof settingsObj.previewUrl === "string" ? settingsObj.previewUrl : null) ||
    (typeof settingsObj.vercelDeploymentUrl === "string" ? settingsObj.vercelDeploymentUrl : null)

  const tenantSlug = access.tenant.slug || tenant

  try {
    if (kind === "entry") {
      const entry = await tenantDb.contentEntry.findFirst({
        where: {
          tenantId: access.tenantId,
          id,
          deletedAt: null,
          contentType: { draftTemplateId: null, showInCms: true },
        },
        select: {
          id: true,
          data: true,
          status: true,
          updatedAt: true,
          contentType: {
            select: {
              name: true,
              slug: true,
              schemaFields: { orderBy: { order: "asc" } },
            },
          },
        },
      })
      if (!entry) notFound()

      const schemaFields = parseSchemaFieldOptions(entry.contentType.schemaFields)
      const visibleFields = schemaFields.filter((f) => isStudioFieldEnabled(f) && f.type !== "password")
      const cleanData = redactPasswordFields(parseJsonRecord(entry.data), schemaFields)
      const relationLabels = await batchFetchRelationLabels(
        tenantDb,
        access.tenantId,
        [{ data: cleanData }],
        schemaFields,
        { schemaDb: db },
      )

      const fields: PreviewFieldItem[] = visibleFields.map((f) => ({
        slug: f.slug,
        label: f.name || f.slug,
        type: f.type,
        value: cleanData[f.slug],
      }))

      const entryTitle = extractEntryLabel(cleanData, entry.contentType.name, { relationLabels })

      return (
        <CmsPreviewClient
          title={entryTitle}
          subtitle={`Koleksi: ${entry.contentType.name}`}
          status={entry.status}
          updatedAt={entry.updatedAt.toISOString()}
          editHref={`/dashboard/${tenantSlug}/cms/content/${entry.contentType.slug}/edit/${entry.id}`}
          backHref={`/dashboard/${tenantSlug}/cms/content/${entry.contentType.slug}`}
          fields={fields}
          relationLabels={relationLabels}
          liveSiteUrl={liveSiteUrl}
        />
      )
    }

    if (kind === "single") {
      const assignmentSelect = {
        locale: true,
        data: true,
        draftData: true,
        publishedAt: true,
        updatedAt: true,
        singleType: {
          select: {
            name: true,
            slug: true,
            schemaFields: { orderBy: { order: "asc" as const } },
          },
        },
      }
      const baseWhere = {
        tenantId: access.tenantId,
        enabled: true,
        singleType: { slug: id, draftTemplateId: null, showInCms: true },
      }
      const assignment =
        (requestedLocale
          ? await tenantDb.tenantSingleTypeAssignment.findFirst({
              where: { ...baseWhere, locale: requestedLocale },
              select: assignmentSelect,
            })
          : null) ??
        (await tenantDb.tenantSingleTypeAssignment.findFirst({
          where: baseWhere,
          select: assignmentSelect,
        }))
      if (!assignment) notFound()

      const schemaFields = parseSchemaFieldOptions(assignment.singleType.schemaFields)
      const visibleFields = schemaFields.filter((f) => isStudioFieldEnabled(f) && f.type !== "password")
      const rawData = parseJsonRecord(assignment.draftData ?? assignment.data)
      const cleanData = redactPasswordFields(rawData, schemaFields)
      const relationLabels = await batchFetchRelationLabels(
        tenantDb,
        access.tenantId,
        [{ data: cleanData }],
        schemaFields,
        { schemaDb: db },
      )

      const fields: PreviewFieldItem[] = visibleFields.map((f) => ({
        slug: f.slug,
        label: f.name || f.slug,
        type: f.type,
        value: cleanData[f.slug],
      }))

      const localeQuery = assignment.locale ? `?locale=${encodeURIComponent(assignment.locale)}` : ""

      return (
        <CmsPreviewClient
          title={`Pratinjau ${assignment.singleType.name}`}
          subtitle={`Halaman Statis${assignment.locale ? ` · Bahasa: ${assignment.locale.toUpperCase()}` : ""}`}
          status={assignment.publishedAt ? "PUBLISHED" : "DRAFT"}
          updatedAt={assignment.updatedAt.toISOString()}
          editHref={`/dashboard/${tenantSlug}/cms/single-types/${assignment.singleType.slug}${localeQuery}`}
          backHref={`/dashboard/${tenantSlug}/cms/single-types`}
          fields={fields}
          relationLabels={relationLabels}
          liveSiteUrl={liveSiteUrl}
        />
      )
    }
  } catch (error) {
    if (error instanceof TenantDatabaseUnavailableError) {
      return (
        <WorkspaceDbUnavailable
          tenantSlug={tenantSlug}
          canManageOwnerInfra={isWorkspaceAdmin(access.role)}
        />
      )
    }
    throw error
  }

  notFound()
}
