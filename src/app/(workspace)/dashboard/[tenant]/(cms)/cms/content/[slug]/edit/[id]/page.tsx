import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db, getTenantDb } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { redirect, notFound } from "next/navigation"
import { parseSchemaFieldOptions } from "@/actions/content-pipeline"
import { redactPasswordFields } from "@/lib/content/password-redaction"
import { TenantDatabaseUnavailableError } from "@/lib/tenant-database-error"
import { WorkspaceDbUnavailable } from "@/components/dashboard/workspace-db-unavailable"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import CMSEditEntryClient from "./edit-entry-client"

export default async function CMSEditEntryPage({
  params,
}: {
  params: Promise<{ tenant: string; slug: string; id: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session?.user) redirect("/auth/login")

  const { tenant: tenantSlug, slug: contentTypeSlug, id: entryId } = await params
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

  const formattedFields = parseSchemaFieldOptions(contentType.schemaFields)
  const mappedContentType = {
    ...contentType,
    fields: formattedFields
  }

  const [entry, previewSetting] = await Promise.all([
    tenantDb.contentEntry.findFirst({
      where: {
        id: entryId,
        contentTypeId: contentType.id,
        tenantId: access.tenantId,
        deletedAt: null,
      },
    }),
    db.setting.findUnique({
      where: { key: `${access.tenantId}_previewUrl` },
      select: { value: true },
    }),
  ])

  if (!entry) notFound()

  const sanitizedEntry = {
    ...entry,
    data: redactPasswordFields(
      typeof entry.data === "string"
        ? (() => { try { return JSON.parse(entry.data as string) } catch { return {} } })()
        : entry.data,
      formattedFields,
    ),
  }

  return (
    <CMSEditEntryClient 
      key={entry.id}
      tenantSlug={tenantSlug} 
      contentTypeSlug={contentTypeSlug} 
      entryId={entryId}
      initialEntry={sanitizedEntry}
      initialContentType={mappedContentType as any}
      previewUrl={previewSetting?.value}
      userRole={access.role}
      currentUserId={session.user.id}
      customPermissions={access.customPermissions ?? null}
    />
  )
}
