import { UserProfile } from "@/components/dashboard/user-profile"
import { getProfileAction } from "@/actions/profile"
import { redirect } from "next/navigation"

export default async function CMSProfilePage() {
  const data = await getProfileAction()
  if (data.error === "Unauthorized") redirect("/auth/login")

  if (data.error || !data.user) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4">
        <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          Gagal memuat data profil akun. Silakan muat ulang halaman beberapa saat lagi.
        </div>
      </div>
    )
  }

  return (
    <UserProfile
      initialData={{
        name: data.user.name || "",
        email: data.user.email,
        role: data.user.role,
        image: data.user.image ?? null,
      }}
    />
  )
}
