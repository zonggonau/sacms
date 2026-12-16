import { notFound, redirect } from "next/navigation"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"

export default async function AdminTenantRedirectPage({
  params,
}: {
  params: Promise<{ tenant: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    redirect("/login")
  }

  const { tenant } = await params
  const found = await db.tenant.findFirst({
    where: { OR: [{ slug: tenant }, { id: tenant }] },
    select: { slug: true },
  })

  if (!found) {
    notFound()
  }

  redirect(`/dashboard/${encodeURIComponent(found.slug)}`)
}
