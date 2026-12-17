"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { Search, ChevronLeft, ChevronRight, Plus, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useAdminTenants, Tenant } from "@/hooks/admin/use-admin-tenants"
import { TenantTable } from "@/components/admin/tenants/tenant-table"
import { TenantFormModal } from "@/components/admin/tenants/tenant-form-modal"
import { TenantDeleteModal } from "@/components/admin/tenants/tenant-delete-modal"
import { TenantOverrideModal } from "@/components/admin/tenants/tenant-override-modal"

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const

export default function AdminTenantsPage() {
  const { data: session, status: sessionStatus } = useSession()
  const router = useRouter()
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const isSuperAdmin = session?.user?.role === "super_admin"

  useEffect(() => {
    if (sessionStatus === "authenticated" && !isSuperAdmin) {
      router.replace("/admin")
    }
  }, [sessionStatus, isSuperAdmin, router])

  const {
    tenants,
    loading,
    error,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    planFilter,
    setPlanFilter,
    sort,
    setSort,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    totalTenants,
    refetch,
  } = useAdminTenants()

  useEffect(() => {
    if (typeof window !== "undefined") {
      const initialSearch = new URLSearchParams(window.location.search).get("search")
      if (initialSearch) setSearchQuery(initialSearch)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Modal States
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [isOverrideOpen, setIsOverrideOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [overrideLoading, setOverrideLoading] = useState(false)

  // Selection States
  const [selectedTenant, setSelectedTenant] = useState<Tenant | null>(null)
  const [tenantToDelete, setTenantToDelete] = useState<Tenant | null>(null)
  const [overrideTenant, setOverrideTenant] = useState<Tenant | null>(null)
  const [deleteConfirmation, setDeleteConfirmation] = useState("")

  // Form States
  const [formData, setFormData] = useState({
    name: "",
    slug: "",
    description: "",
    plan: "free",
    status: "active",
    databaseUrl: "",
  })

  const [overrideFormData, setOverrideFormData] = useState({
    maxContentTypes: "",
    maxContentEntries: "",
    maxTeamMembers: "",
    maxStorage: "",
    maxApiCalls: "",
    note: "",
  })

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)
    try {
      const res = await fetch("/api/admin/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name,
          description: formData.description || null,
          plan: formData.plan,
          status: formData.status,
          databaseUrl: formData.databaseUrl || "",
        }),
      })
      if (res.ok) {
        toast({ title: "Berhasil", description: "Workspace berhasil dibuat" })
        setIsCreateOpen(false)
        refetch()
        setFormData({ name: "", slug: "", description: "", plan: "free", status: "active", databaseUrl: "" })
      } else {
        const err = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Gagal", description: err?.error || "Gagal membuat workspace" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan yang tidak terduga" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTenant) return
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/admin/tenants/${selectedTenant.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name,
          description: formData.description || null,
          plan: formData.plan,
          status: formData.status,
          databaseUrl: formData.databaseUrl,
        }),
      })
      if (res.ok) {
        toast({ title: "Berhasil", description: "Workspace berhasil diperbarui" })
        setIsEditOpen(false)
        refetch()
      } else {
        const err = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Gagal", description: err?.error || "Gagal memperbarui workspace" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan yang tidak terduga" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async (forceDelete: boolean) => {
    if (!tenantToDelete) return
    const confirmation = (deleteConfirmation || "").trim().toLowerCase()
    const validMatch =
      confirmation === tenantToDelete.name.trim().toLowerCase() ||
      confirmation === tenantToDelete.id.trim().toLowerCase() ||
      confirmation === (tenantToDelete.slug || "").trim().toLowerCase()

    if (!validMatch) {
      toast({ variant: "destructive", title: "Gagal", description: "Nama konfirmasi tidak cocok" })
      return
    }
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/admin/tenants/${tenantToDelete.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: deleteConfirmation, force: forceDelete }),
      })
      if (res.ok) {
        toast({ title: "Berhasil", description: "Workspace berhasil dihapus permanen" })
        setIsDeleteOpen(false)
        setTenantToDelete(null)
        setDeleteConfirmation("")
        refetch()
      } else {
        const err = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Gagal", description: err?.error || "Gagal menghapus workspace" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan saat menghapus workspace" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleStatusChange = async (id: string, status: string) => {
    if (status === "suspended") {
      const target = tenants.find((t) => t.id === id)
      const ok = await confirm({
        title: `Tangguhkan workspace "${target?.name || id}"?`,
        description: "Workspace yang ditangguhkan akan langsung terkunci untuk seluruh pengguna dan API publiknya sampai diaktifkan kembali.",
        confirmLabel: "Tangguhkan Workspace",
        variant: "destructive",
      })
      if (!ok) return
    }
    try {
      const res = await fetch(`/api/admin/tenants/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      })
      if (res.ok) {
        toast({ title: "Status Diperbarui", description: `Workspace sekarang dalam status ${status}` })
        refetch()
      } else {
        const err = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Gagal", description: err?.error || "Gagal mengubah status" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan saat mengubah status" })
    }
  }

  const handleSaveOverrides = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!overrideTenant) return
    setOverrideLoading(true)
    try {
      const toNullableInt = (v: string) => {
        if (v.trim() === "") return null
        const n = Number(v)
        return Number.isInteger(n) && n >= 0 ? n : NaN
      }
      const parsed = {
        maxContentTypes: toNullableInt(overrideFormData.maxContentTypes),
        maxContentEntries: toNullableInt(overrideFormData.maxContentEntries),
        maxTeamMembers: toNullableInt(overrideFormData.maxTeamMembers),
        maxStorage: toNullableInt(overrideFormData.maxStorage),
        maxApiCalls: toNullableInt(overrideFormData.maxApiCalls),
      }
      if (Object.values(parsed).some((v) => typeof v === "number" && Number.isNaN(v))) {
        toast({ variant: "destructive", title: "Input Tidak Valid", description: "Semua nilai kuota harus bilangan bulat >= 0." })
        return
      }
      const res = await fetch(`/api/admin/tenants/${overrideTenant.id}/override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...parsed,
          note: overrideFormData.note.trim() === "" ? null : overrideFormData.note,
        }),
      })
      if (res.ok) {
        toast({ title: "Berhasil", description: "Batas limit khusus workspace berhasil disimpan" })
        setIsOverrideOpen(false)
      } else {
        const err = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Gagal", description: err?.error || "Gagal menyimpan limit" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan saat menyimpan limit" })
    } finally {
      setOverrideLoading(false)
    }
  }

  const handleResetOverrides = async () => {
    if (!overrideTenant) return
    const ok = await confirm({
      title: `Reset override kuota "${overrideTenant.name}"?`,
      description: "Seluruh batas kuota kustom untuk workspace ini akan dihapus dan dikembalikan ke default paket langganan.",
      confirmLabel: "Ya, Reset ke Default",
      variant: "destructive",
    })
    if (!ok) return
    setOverrideLoading(true)
    try {
      const res = await fetch(`/api/admin/tenants/${overrideTenant.id}/override`, { method: "DELETE" })
      if (res.ok) {
        toast({ title: "Override Dihapus", description: "Workspace kini kembali mengikuti batas kuota default paket." })
        setIsOverrideOpen(false)
      } else {
        const err = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Gagal", description: err?.error || "Gagal mereset override" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setOverrideLoading(false)
    }
  }

  const openCreate = () => {
    setFormData({ name: "", slug: "", description: "", plan: "free", status: "active", databaseUrl: "" })
    setIsCreateOpen(true)
  }

  const openEdit = (tenant: Tenant) => {
    setSelectedTenant(tenant)
    setFormData({
      name: tenant.name,
      slug: tenant.slug,
      description: tenant.description || "",
      plan: tenant.plan,
      status: tenant.status,
      databaseUrl: tenant.databaseUrl || "",
    })
    setIsEditOpen(true)
  }

  const openDelete = (tenant: Tenant) => {
    setTenantToDelete(tenant)
    setDeleteConfirmation("")
    setIsDeleteOpen(true)
  }

  const openOverride = async (tenant: Tenant) => {
    setOverrideTenant(tenant)
    setOverrideFormData({
      maxContentTypes: "",
      maxContentEntries: "",
      maxTeamMembers: "",
      maxStorage: "",
      maxApiCalls: "",
      note: "",
    })
    setIsOverrideOpen(true)
    setOverrideLoading(true)

    try {
      const res = await fetch(`/api/admin/tenants/${tenant.id}/override`)
      if (res.ok) {
        const data = await res.json()
        if (data.override) {
          setOverrideFormData({
            maxContentTypes: data.override.maxContentTypes?.toString() || "",
            maxContentEntries: data.override.maxContentEntries?.toString() || "",
            maxTeamMembers: data.override.maxTeamMembers?.toString() || "",
            maxStorage: data.override.maxStorage?.toString() || "",
            maxApiCalls: data.override.maxApiCalls?.toString() || "",
            note: data.override.note || "",
          })
        }
      }
    } catch (err) {
      console.error("Failed to fetch overrides:", err)
    } finally {
      setOverrideLoading(false)
    }
  }

  if (sessionStatus === "authenticated" && !isSuperAdmin) {
    return null
  }

  return (
    <div className="flex flex-1 flex-col w-full">
      {confirmDialog}
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">Manajemen Workspace</h1>
                <Badge variant="orange" className="text-[10px]">
                  {totalTenants} Workspace
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Kelola tenant, kuota khusus, koneksi BYODB, dan status operasional workspace.
              </p>
            </div>
            <Button onClick={openCreate} size="sm" className="gap-1.5 self-start sm:self-auto">
              <Plus className="h-4 w-4" /> Tambah Workspace
            </Button>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Search, Filters & Sort */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Cari workspace berdasarkan nama atau slug..."
                className="pl-9 h-9 text-xs"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-9 w-[140px] text-xs">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">Semua Status</SelectItem>
                <SelectItem value="active" className="text-xs">Aktif</SelectItem>
                <SelectItem value="suspended" className="text-xs">Ditangguhkan</SelectItem>
              </SelectContent>
            </Select>

            <Select value={planFilter} onValueChange={setPlanFilter}>
              <SelectTrigger className="h-9 w-[135px] text-xs">
                <SelectValue placeholder="Paket" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">Semua Paket</SelectItem>
                <SelectItem value="free" className="text-xs">Free</SelectItem>
                <SelectItem value="starter" className="text-xs">Starter</SelectItem>
                <SelectItem value="pro" className="text-xs">Pro</SelectItem>
                <SelectItem value="enterprise" className="text-xs">Enterprise</SelectItem>
                <SelectItem value="custom" className="text-xs">Custom</SelectItem>
              </SelectContent>
            </Select>

            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger className="h-9 w-[150px] text-xs">
                <SelectValue placeholder="Urutkan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="createdAt:desc" className="text-xs">Terbaru</SelectItem>
                <SelectItem value="createdAt:asc" className="text-xs">Terlama</SelectItem>
                <SelectItem value="name:asc" className="text-xs">Nama A–Z</SelectItem>
                <SelectItem value="plan:asc" className="text-xs">Paket</SelectItem>
                <SelectItem value="status:asc" className="text-xs">Status</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex items-center gap-2 ml-auto shrink-0">
              <span className="text-xs text-muted-foreground font-medium">Per halaman</span>
              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                <SelectTrigger className="h-9 w-[72px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <SelectItem key={n} value={String(n)} className="text-xs">
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <TenantTable
            tenants={tenants}
            loading={loading}
            onEdit={openEdit}
            onDelete={openDelete}
            onOverride={openOverride}
            onStatusChange={handleStatusChange}
          />

          {/* Pagination */}
          {!loading && totalTenants > 0 && (
            <div className="flex items-center justify-between pt-2">
              <div className="text-xs text-muted-foreground">
                Menampilkan halaman <span className="font-semibold text-foreground">{page}</span> dari{" "}
                <span className="font-semibold text-foreground">{totalPages}</span> &bull; {totalTenants} workspace total
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {/* Modals */}
          <TenantFormModal
            isOpen={isCreateOpen}
            onClose={() => setIsCreateOpen(false)}
            onSubmit={handleCreate}
            formData={formData}
            setFormData={setFormData}
            isSubmitting={isSubmitting}
            mode="create"
          />

          <TenantFormModal
            isOpen={isEditOpen}
            onClose={() => setIsEditOpen(false)}
            onSubmit={handleUpdate}
            formData={formData}
            setFormData={setFormData}
            isSubmitting={isSubmitting}
            mode="edit"
            tenantId={selectedTenant?.id}
          />

          <TenantDeleteModal
            isOpen={isDeleteOpen}
            onClose={() => setIsDeleteOpen(false)}
            onConfirm={handleDelete}
            tenant={tenantToDelete}
            confirmation={deleteConfirmation}
            setConfirmation={setDeleteConfirmation}
            isSubmitting={isSubmitting}
          />

          <TenantOverrideModal
            isOpen={isOverrideOpen}
            onClose={() => setIsOverrideOpen(false)}
            onSubmit={handleSaveOverrides}
            onReset={handleResetOverrides}
            tenant={overrideTenant}
            formData={overrideFormData}
            setFormData={setOverrideFormData}
            loading={overrideLoading}
          />
        </div>
      </div>
    </div>
  )
}
