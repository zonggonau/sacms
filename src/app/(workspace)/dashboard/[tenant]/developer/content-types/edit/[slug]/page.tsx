import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import { redirect } from "next/navigation"
import EditContentTypeClient from "./edit-content-type-client"
import { getContentTypeBySlugAction } from "@/actions/content-types"
import { getTenantAccess } from "@/lib/tenant-access"
import { isSchemaFinalized } from "@/lib/schema-lock"

export default async function EditContentTypePage({
  params,
}: {
  params: Promise<{ tenant: string; slug: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session) {
    redirect("/login")
  }

  const resolvedParams = await params
  const tenantSlug = resolvedParams.tenant
  const contentTypeSlug = resolvedParams.slug

  let initialContentType: any = null
  let initialFields: any[] = []
  let notFound = false

  try {
    const response = await getContentTypeBySlugAction(tenantSlug, contentTypeSlug)
    if (!response.contentType) {
      notFound = true
    } else {
      initialContentType = response.contentType

      initialFields = (response.contentType.fields || []).map((f: any) => {
        let showInCms = f.showInCms !== false
        let extra: any = {
          relationType: f.type === "relation" ? "manyToOne" : "",
          targetModel: f.type === "relation" ? "content-type" : "",
          targetSlug: f.type === "relation" ? (f.relationSlug || "") : "",
          componentSlug: "",
          repeatable: false,
          autoGenerate: false,
          sourceField: "",
          showInCms: true,
        }
        if (f.options) {
          try {
            const opts = typeof f.options === "string" ? JSON.parse(f.options) : f.options
            if (opts?.showInCms !== undefined) {
              showInCms = opts.showInCms !== false
            }
            if (f.type === "relation") {
              extra.relationType = opts.relationType || "manyToOne"
              extra.targetModel = opts.targetModel || "content-type"
              extra.targetSlug = opts.targetSlug || f.relationSlug || ""
            } else if (f.type === "component") {
              extra.componentSlug = opts.componentSlug || ""
              extra.repeatable = opts.repeatable || false
            } else if (f.type === "slug") {
              extra.autoGenerate = opts.autoGenerate || false
              extra.sourceField = opts.sourceField || ""
            }
          } catch {}
        }
        extra.showInCms = showInCms
        return { ...f, ...extra, showInCms }
      })
    }
  } catch (error) {
    console.error("Failed to fetch content type for edit:", error)
    notFound = true
  }

  if (notFound) {
    redirect(`/dashboard/${tenantSlug}/developer/content-types`)
  }

  const access = await getTenantAccess(session, tenantSlug)
  const schemaFinalized = access ? await isSchemaFinalized(access.tenantId) : false

  return (
    <EditContentTypeClient
      tenantSlug={tenantSlug}
      contentTypeSlug={contentTypeSlug}
      initialContentType={initialContentType}
      initialFields={initialFields}
      schemaFinalized={schemaFinalized}
    />
  )
}
