import Link from "next/link"
import { getServerSession } from "next-auth"
import { redirect } from "next/navigation"
import { authOptions } from "@/lib/auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { ShieldAlert, ArrowLeft } from "lucide-react"

export default async function LegacyGraphQLPlaygroundPage({
  params,
}: {
  params: Promise<{ tenant: string }>
}) {
  const { tenant } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    redirect("/auth/login")
  }

  const access = await getTenantAccess(session, tenant)
  if (access && isWorkspaceAdmin(access.role)) {
    redirect(`/dashboard/${encodeURIComponent(access.tenant.slug || tenant)}/developer/api?tab=graphql`)
  }

  const cmsHref = `/dashboard/${encodeURIComponent(access?.tenant.slug || tenant)}/cms`

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <Card className="w-full max-w-md rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-bold text-foreground">Akses Developer Diperlukan</h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              GraphQL Playground hanya tersedia untuk Owner atau Admin workspace pada portal Developer.
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="rounded-xl text-xs font-bold gap-1.5">
            <Link href={cmsHref}>
              <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke CMS Studio
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
