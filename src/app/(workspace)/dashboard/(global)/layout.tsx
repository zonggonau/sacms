import { GlobalSidebar } from "@/components/dashboard/global-sidebar"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { redirect } from "next/navigation"
import { Metadata } from "next"
import { db, isOwnerEligibleForByoInfra } from "@/lib/database"

export const metadata: Metadata = {
  title: "Dashboard | SaCMS",
  description: "Global Dashboard",
}

export default async function GlobalDashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    redirect("/auth/login")
  }

  // "Infrastruktur" (BYODB/BYOS) nav item only shows for an owner who can
  // actually use it — Enterprise plan or an active enterprise license
  // (see isOwnerEligibleForByoInfra). The page itself still blocks
  // writes server-side for a direct URL visit either way.
  const canUseByoInfra = await isOwnerEligibleForByoInfra(session.user.id).catch(() => false)

  // Fetch brand name from footer content entry
  let brandName = ""
  try {
    const footerEntry = await db.contentEntry.findFirst({
      where: { contentType: { slug: "sacms-footer" }, status: "PUBLISHED" },
      select: { data: true }
    })
    if (footerEntry?.data && typeof footerEntry.data === "object" && !Array.isArray(footerEntry.data)) {
      const data = footerEntry.data as Record<string, unknown>
      brandName = typeof data.brand_name === "string" ? data.brand_name : ""
    }
  } catch (e) {
    console.error("Failed to fetch brand name", e)
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <GlobalSidebar session={session} brandName={brandName} canUseByoInfra={canUseByoInfra} />
      <div className="flex-1 overflow-y-auto flex flex-col bg-background text-foreground relative">
        <main className="flex-1 p-4 pt-16 md:p-10 w-full">
          {children}
        </main>
      </div>
    </div>
  )
}

