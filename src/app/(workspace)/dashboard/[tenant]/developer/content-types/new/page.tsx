import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import { redirect } from "next/navigation"
import { getTenantAccess } from "@/lib/tenant-access"
import { isSchemaFinalized } from "@/lib/schema-lock"
import NewContentTypeClient from "./new-content-type-client"

export default async function NewContentTypePage({
  params,
}: {
  params: Promise<{ tenant: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session) {
    redirect("/login")
  }

  const resolvedParams = await params
  const tenantSlug = resolvedParams.tenant

  const access = await getTenantAccess(session, tenantSlug)
  if (!access) {
    redirect("/dashboard")
  }

  const [{ enforcePlanLimit }, schemaFinalized] = await Promise.all([
    import("@/lib/plan-enforcement"),
    isSchemaFinalized(access.tenantId),
  ])
  const enforcement = await enforcePlanLimit(access.tenantId, "content_types", session.user.id)
  if (!enforcement.allowed) {
    redirect(`/dashboard/${tenantSlug}/developer/content-types`)
  }

  return (
    <NewContentTypeClient tenantSlug={tenantSlug} schemaFinalized={schemaFinalized} />
  )
}

