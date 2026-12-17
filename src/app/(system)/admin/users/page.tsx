"use client"

import { useEffect, useState, useCallback, useRef, Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { RbacMatrixView } from "@/components/admin/rbac-matrix-view"
import { AdminPageSkeleton } from "@/components/admin/admin-page-skeleton"
import { useConfirm } from "@/components/ui/confirm-dialog"
import {
  Loader2,
  Users,
  Search,
  Shield,
  Mail,
  Building2,
  MoreVertical,
  Edit,
  Trash2,
  Key,
  UserPlus,
  AlertCircle,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Sliders,
  ShieldCheck,
  RefreshCw,
  LogOut,
  Eye,
  Copy,
  Wand2,
  X,
  Sparkles,
  ExternalLink,
} from "lucide-react"
import Link from "next/link"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

interface TenantMembership {
  id?: string
  role?: string
  tenant: { id: string; name: string; slug: string; plan?: string; status?: string }
}

interface UserRecord {
  id: string
  email: string
  name: string | null
  role: string
  plan?: string
  image: string | null
  emailVerified: string | null
  aiCreditsUsed?: number
  aiCreditsExtra?: number
  ownedWorkspaceCount?: number
  hasCustomOverride?: boolean
  createdAt: string
  updatedAt?: string
  tenants: TenantMembership[]
}

interface UserDetailResponse {
  user: UserRecord
  override: { maxWorkspaces: number | null; maxAiCredits: number | null; note: string | null } | null
}

function getRoleBadge(role: string): { label: string; className: string } {
  switch (role) {
    case "super_admin":
      return { label: "SUPER ADMIN", className: "bg-primary text-primary-foreground border-primary" }
    case "admin":
    case "karyawan":
      return { label: `${role.toUpperCase()} (LEGACY)`, className: "bg-destructive/15 text-destructive border-destructive/30" }
    case "developer":
      return { label: "DEVELOPER", className: "bg-primary/15 text-primary border-primary/30" }
    case "employee":
      return { label: "STAF INTERNAL", className: "bg-secondary text-secondary-foreground border-border" }
    case "finance":
      return { label: "BENDAHARA", className: "bg-secondary text-secondary-foreground border-border" }
    case "user":
      return { label: "USER", className: "bg-muted text-muted-foreground border-border" }
    default:
      return { label: "ACCOUNT OWNER", className: "bg-card text-foreground border-border" }
  }
}

function generateStrongPassword(length = 14): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%"
  const arr = new Uint32Array(length)
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(arr)
  } else {
    for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * chars.length)
  }
  return Array.from(arr, (n) => chars[n % chars.length]).join("")
}

async function safeJson(res: Response): Promise<any> {
  try {
    return await res.json()
  } catch {
    return {}
  }
}

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const

function AdminUsersContent() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()
  const searchParams = useSearchParams()
  const tabParam = searchParams?.get("tab")
  const [activeTab, setActiveTab] = useState(tabParam === "rbac" ? "rbac" : "users")

  useEffect(() => {
    if (tabParam === "rbac") setActiveTab("rbac")
  }, [tabParam])

  const isSuperAdmin = session?.user?.role === "super_admin"
  const isAdmin = isSuperAdmin
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [users, setUsers] = useState<UserRecord[]>([])
  const [initialLoaded, setInitialLoaded] = useState(false)
  const [listLoading, setListLoading] = useState(true)

  // Filters & Pagination
  const [searchInput, setSearchInput] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [roleFilter, setRoleFilter] = useState("all")
  const [verifiedFilter, setVerifiedFilter] = useState("all")
  const [sortOrder, setSortOrder] = useState("newest")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(20)
  const [totalPages, setTotalPages] = useState(1)
  const [totalUsersCount, setTotalUsersCount] = useState(0)
  const [userStats, setUserStats] = useState({
    superAdminCount: 0,
    staffCount: 0,
    accountOwnerCount: 0,
    withWorkspaceCount: 0,
    unverifiedCount: 0,
  })

  // Dialog & Drawer States
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [isPasswordOpen, setIsPasswordOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [userToDelete, setUserToDelete] = useState<UserRecord | null>(null)
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState("")
  const [deleteForceAck, setDeleteForceAck] = useState(false)
  const [soleOwnedConflict, setSoleOwnedConflict] = useState<Array<{ id: string; name: string; slug: string }>>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [selectedUser, setSelectedUser] = useState<UserRecord | null>(null)
  const [newPassword, setNewPassword] = useState("")

  // User Detail Drawer
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailData, setDetailData] = useState<UserDetailResponse | null>(null)
  const [revokingSessionsId, setRevokingSessionsId] = useState<string | null>(null)

  // Override States
  const [isOverrideOpen, setIsOverrideOpen] = useState(false)
  const [isRemoveOverrideOpen, setIsRemoveOverrideOpen] = useState(false)
  const [overrideUser, setOverrideUser] = useState<UserRecord | null>(null)
  const [overrideLoading, setOverrideLoading] = useState(false)
  const [hasExistingOverride, setHasExistingOverride] = useState(false)
  const [overrideFormData, setOverrideFormData] = useState({
    maxWorkspaces: "",
    maxAiCredits: "",
    note: "",
  })

  // Create / Edit Form State
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    role: "owner",
    verifyImmediately: true,
  })

  const [verifyingUserId, setVerifyingUserId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/auth/login")
    } else if (status === "authenticated" && !isAdmin) {
      router.replace("/dashboard")
    }
  }, [status, isAdmin, router])

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [searchInput])

  const fetchUsers = useCallback(
    async (targetPage: number = page) => {
      if (!isAdmin) return
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      setListLoading(true)
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: String(pageSize),
          sort: sortOrder,
        })
        if (debouncedSearch) params.set("search", debouncedSearch)
        if (roleFilter !== "all") params.set("role", roleFilter)
        if (verifiedFilter !== "all") params.set("verified", verifiedFilter)

        const res = await fetch(`/api/admin/users?${params.toString()}`, { signal: controller.signal })
        const data = await safeJson(res)
        if (!res.ok) {
          throw new Error(data.error || `Gagal memuat daftar akun (HTTP ${res.status})`)
        }
        setUsers(data.users || [])
        if (data.pagination) {
          setTotalPages(data.pagination.totalPages)
          setPage(data.pagination.page)
          setTotalUsersCount(data.pagination.total)
        }
        if (data.stats) {
          setUserStats(data.stats)
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          toast({ variant: "destructive", title: "Gagal Memuat", description: err.message || "Gagal memuat pengguna" })
        }
      } finally {
        if (!controller.signal.aborted) {
          setListLoading(false)
          setInitialLoaded(true)
        }
      }
    },
    [isAdmin, page, pageSize, sortOrder, debouncedSearch, roleFilter, verifiedFilter, toast],
  )

  useEffect(() => {
    if (isAdmin) {
      void fetchUsers(page)
    }
    return () => abortRef.current?.abort()
  }, [isAdmin, page, pageSize, sortOrder, debouncedSearch, roleFilter, verifiedFilter, fetchUsers])

  const openUserDetail = async (user: UserRecord) => {
    setDetailOpen(true)
    setDetailLoading(true)
    setDetailData({ user, override: null })
    try {
      const res = await fetch(`/api/admin/users/${user.id}`)
      const data = await safeJson(res)
      if (!res.ok) throw new Error(data.error || `Gagal memuat detail akun (HTTP ${res.status})`)
      setDetailData({ user: data.user, override: data.override ?? null })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Memuat Detail", description: err.message })
    } finally {
      setDetailLoading(false)
    }
  }

  const handleRevokeSessions = async (targetUser: UserRecord) => {
    const ok = await confirm({
      title: `Putus semua sesi aktif ${targetUser.email}?`,
      description: "Pengguna akan otomatis keluar dari seluruh perangkat dan wajib masuk kembali.",
      confirmLabel: "Putus Semua Sesi",
      variant: "destructive",
    })
    if (!ok) return
    setRevokingSessionsId(targetUser.id)
    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}/revoke-sessions`, { method: "POST" })
      const data = await safeJson(res)
      if (res.ok && data.success) {
        toast({ title: "Sesi Diputus", description: data.message })
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal memutus sesi aktif" })
      }
    } catch {
      toast({ variant: "destructive", title: "Kesalahan Jaringan", description: "Gagal menghubungi server" })
    } finally {
      setRevokingSessionsId(null)
    }
  }

  const handleSendVerificationEmail = async (targetUser: UserRecord) => {
    setVerifyingUserId(targetUser.id)
    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_email" }),
      })
      const data = await safeJson(res)
      if (res.ok && data.success) {
        toast({
          title: "Tautan Aktivasi Terkirim",
          description: data.message || `Tautan aktivasi berhasil dikirim ke ${targetUser.email}.`,
        })
      } else {
        toast({ variant: "destructive", title: "Pengiriman Gagal", description: data.error || "Gagal mengirim email aktivasi." })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Kesalahan Jaringan", description: e.message || "Gagal menghubungi server." })
    } finally {
      setVerifyingUserId(null)
    }
  }

  const handleManualVerify = async (targetUser: UserRecord) => {
    setVerifyingUserId(targetUser.id)
    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "manual_verify" }),
      })
      const data = await safeJson(res)
      if (res.ok && data.success) {
        toast({ title: "Verifikasi Berhasil", description: data.message })
        setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? { ...u, emailVerified: new Date().toISOString() } : u)))
        if (detailData?.user.id === targetUser.id) {
          setDetailData((prev) => (prev ? { ...prev, user: { ...prev.user, emailVerified: new Date().toISOString() } } : prev))
        }
      } else {
        toast({ variant: "destructive", title: "Gagal Verifikasi", description: data.error || "Gagal memverifikasi akun." })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Kesalahan Jaringan", description: e.message || "Gagal menghubungi server." })
    } finally {
      setVerifyingUserId(null)
    }
  }

  const handleRevokeVerify = async (targetUser: UserRecord) => {
    const ok = await confirm({
      title: `Cabut status verifikasi email ${targetUser.email}?`,
      description: "Pengguna harus memverifikasi ulang alamat emailnya sebelum dapat menggunakan fitur yang mensyaratkan akun terverifikasi.",
      confirmLabel: "Cabut Verifikasi",
      variant: "destructive",
    })
    if (!ok) return
    setVerifyingUserId(targetUser.id)
    try {
      const res = await fetch(`/api/admin/users/${targetUser.id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke_verify" }),
      })
      const data = await safeJson(res)
      if (res.ok && data.success) {
        toast({ title: "Status Dicabut", description: data.message })
        setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? { ...u, emailVerified: null } : u)))
        if (detailData?.user.id === targetUser.id) {
          setDetailData((prev) => (prev ? { ...prev, user: { ...prev.user, emailVerified: null } } : prev))
        }
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal mencabut status verifikasi." })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Kesalahan", description: e.message || "Gagal menghubungi server." })
    } finally {
      setVerifyingUserId(null)
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (formData.password.length < 8) {
      toast({ variant: "destructive", title: "Kata Sandi Terlalu Pendek", description: "Kata sandi minimal 8 karakter." })
      return
    }
    setIsSubmitting(true)
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name.trim(),
          email: formData.email.trim().toLowerCase(),
          password: formData.password,
          role: formData.role,
          requireVerification: !formData.verifyImmediately,
        }),
      })
      const data = await safeJson(res)
      if (res.ok) {
        toast({ title: "Berhasil", description: "Akun pengguna berhasil didaftarkan." })
        setIsCreateOpen(false)
        setFormData({ name: "", email: "", password: "", role: "owner", verifyImmediately: true })
        void fetchUsers(1)
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal membuat pengguna" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedUser) return
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/admin/users/${selectedUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name.trim(),
          role: formData.role,
          email: formData.email.trim().toLowerCase(),
        }),
      })
      const data = await safeJson(res)
      if (res.ok) {
        toast({
          title: "Berhasil",
          description: data.sessionsRevoked
            ? "Profil diperbarui dan sesi aktif akun telah diputus."
            : "Profil pengguna berhasil diperbarui.",
        })
        setIsEditOpen(false)
        void fetchUsers(page)
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal memperbarui pengguna" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedUser) return
    if (newPassword.length < 8) {
      toast({ variant: "destructive", title: "Gagal", description: "Kata sandi minimal 8 karakter." })
      return
    }
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/admin/users/${selectedUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPassword }),
      })
      const data = await safeJson(res)
      if (res.ok) {
        toast({
          title: "Sandi Diperbarui",
          description: "Kata sandi berhasil diubah dan semua sesi aktif akun telah diputus.",
        })
        setIsPasswordOpen(false)
        setNewPassword("")
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal memperbarui sandi" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const isDeleteConfirmed = Boolean(
    userToDelete && deleteConfirmEmail.trim().toLowerCase() === userToDelete.email.trim().toLowerCase(),
  )

  const openDelete = (user: UserRecord) => {
    if (user.id === session?.user?.id) {
      toast({ variant: "destructive", title: "Dilarang", description: "Anda tidak dapat menghapus akun Anda sendiri." })
      return
    }
    setUserToDelete(user)
    setDeleteConfirmEmail("")
    setDeleteForceAck(false)
    setSoleOwnedConflict([])
    setIsDeleteOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (!userToDelete) return
    if (!isDeleteConfirmed) {
      toast({
        variant: "destructive",
        title: "Konfirmasi Diperlukan",
        description: "Silakan masukkan alamat email yang sesuai untuk mengonfirmasi penghapusan.",
      })
      return
    }
    if (soleOwnedConflict.length > 0 && !deleteForceAck) {
      toast({
        variant: "destructive",
        title: "Konfirmasi Paksa Hapus Diperlukan",
        description: "Centang konfirmasi paksa hapus atau pindahkan kepemilikan workspace terlebih dahulu.",
      })
      return
    }

    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/admin/users/${userToDelete.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmEmail: deleteConfirmEmail.trim(),
          force: deleteForceAck,
        }),
      })
      const data = await safeJson(res)
      if (res.ok) {
        toast({
          title: "Pengguna Dihapus",
          description: `Pengguna ${userToDelete.name || userToDelete.email} telah dihapus permanen.`,
        })
        setIsDeleteOpen(false)
        setUserToDelete(null)
        setDeleteConfirmEmail("")
        setDeleteForceAck(false)
        setSoleOwnedConflict([])
        if (detailData?.user.id === userToDelete.id) setDetailOpen(false)
        void fetchUsers(page)
      } else if (res.status === 409 && Array.isArray(data.details?.soleOwnedWorkspaces)) {
        setSoleOwnedConflict(data.details.soleOwnedWorkspaces)
        toast({
          variant: "destructive",
          title: "Akun Masih Pemilik Tunggal Workspace",
          description: data.error,
        })
      } else {
        toast({ variant: "destructive", title: "Gagal Menghapus", description: data.error || "Gagal menghapus pengguna" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const openOverride = async (user: UserRecord) => {
    setOverrideUser(user)
    setIsOverrideOpen(true)
    setOverrideLoading(true)
    setHasExistingOverride(false)
    setOverrideFormData({ maxWorkspaces: "", maxAiCredits: "", note: "" })
    try {
      const res = await fetch(`/api/admin/users/${user.id}/override`)
      const data = await safeJson(res)
      if (res.ok) {
        if (data.override) {
          setHasExistingOverride(true)
          setOverrideFormData({
            maxWorkspaces: data.override.maxWorkspaces !== null && data.override.maxWorkspaces !== undefined ? String(data.override.maxWorkspaces) : "",
            maxAiCredits: data.override.maxAiCredits !== null && data.override.maxAiCredits !== undefined ? String(data.override.maxAiCredits) : "",
            note: data.override.note || "",
          })
        }
      } else {
        toast({ variant: "destructive", title: "Gagal Memuat", description: data.error || `HTTP ${res.status}` })
      }
    } catch {
      toast({ variant: "destructive", title: "Kesalahan Jaringan", description: "Gagal menghubungi server." })
    } finally {
      setOverrideLoading(false)
    }
  }

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!overrideUser) return
    setIsSubmitting(true)
    try {
      const parseOptionalInt = (raw: string): number | null => {
        if (!raw.trim()) return null
        const n = Number(raw)
        return Number.isInteger(n) && n >= 0 ? n : NaN
      }
      const maxWorkspaces = parseOptionalInt(overrideFormData.maxWorkspaces)
      const maxAiCredits = parseOptionalInt(overrideFormData.maxAiCredits)
      if (Number.isNaN(maxWorkspaces) || Number.isNaN(maxAiCredits)) {
        toast({ variant: "destructive", title: "Input Tidak Valid", description: "Nilai kuota harus berupa bilangan bulat ≥ 0." })
        setIsSubmitting(false)
        return
      }

      const res = await fetch(`/api/admin/users/${overrideUser.id}/override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxWorkspaces,
          maxAiCredits,
          note: overrideFormData.note.trim() || null,
        }),
      })
      const data = await safeJson(res)
      if (res.ok) {
        toast({ title: "Berhasil", description: "Batas limit kustom akun berhasil disimpan." })
        setIsOverrideOpen(false)
        void fetchUsers(page)
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal menyimpan limit" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleConfirmRemoveOverride = async () => {
    if (!overrideUser) return
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/admin/users/${overrideUser.id}/override`, { method: "DELETE" })
      const data = await safeJson(res)
      if (res.ok) {
        toast({ title: "Berhasil", description: "Batas limit khusus berhasil dihapus." })
        setIsRemoveOverrideOpen(false)
        setIsOverrideOpen(false)
        setHasExistingOverride(false)
        void fetchUsers(page)
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal menghapus limit" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const openEdit = (user: UserRecord) => {
    setSelectedUser(user)
    setFormData({
      name: user.name || "",
      email: user.email,
      password: "",
      role: user.role,
      verifyImmediately: Boolean(user.emailVerified),
    })
    setIsEditOpen(true)
  }

  const openPassword = (user: UserRecord) => {
    setSelectedUser(user)
    setNewPassword("")
    setIsPasswordOpen(true)
  }

  const copyText = (value: string, label: string) => {
    navigator.clipboard?.writeText(value).then(() => {
      toast({ title: "Disalin", description: `${label} disalin ke clipboard.` })
    }).catch(() => {})
  }

  if (status === "loading") {
    return (
      <div className="flex flex-1 flex-col w-full">
        <AdminPageSkeleton layout="table" cardsCount={4} />
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-1 items-center justify-center p-12 text-center text-muted-foreground">
        <p>Akses dibatasi khusus untuk Super Administrator.</p>
      </div>
    )
  }

  if (!initialLoaded && listLoading) {
    return (
      <div className="flex flex-1 flex-col w-full">
        <AdminPageSkeleton layout="table" cardsCount={4} />
      </div>
    )
  }

  const hasActiveFilters = Boolean(searchInput || roleFilter !== "all" || verifiedFilter !== "all")

  return (
    <div className="flex flex-1 flex-col w-full">
      {confirmDialog}
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">Identitas &amp; Hak Akses (IAM)</h1>
                <Badge variant="outline" className="text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary border-primary/25 rounded-full">
                  Users &amp; RBAC
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
                Kelola akun pengguna, sesi aktif, kuota kustom, dan matriks perizinan RBAC platform.
              </p>
            </div>

            {activeTab === "users" && (
              <Dialog open={isCreateOpen} onOpenChange={(open) => { if (!isSubmitting) setIsCreateOpen(open) }}>
                <DialogTrigger asChild>
                  <Button className="font-bold text-xs h-9 rounded-xl shadow-xs shrink-0">
                    <UserPlus className="mr-1.5 h-3.5 w-3.5" /> Tambah Akun Baru
                  </Button>
                </DialogTrigger>
                <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[480px]">
                  <DialogHeader>
                    <DialogTitle className="text-base font-bold">Tambah Akun Platform Baru</DialogTitle>
                    <DialogDescription className="text-xs">
                      Buat akun pengguna atau staf platform secara manual dengan peran yang ditentukan.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleCreate} className="space-y-3 py-2">
                    <div className="space-y-1">
                      <Label htmlFor="name" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Nama Lengkap
                      </Label>
                      <Input
                        id="name"
                        placeholder="Budi Santoso"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        required
                        className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="email" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Alamat Email
                      </Label>
                      <Input
                        id="email"
                        type="email"
                        placeholder="budi@domain.com"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        required
                        className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="password" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Kata Sandi (Min. 8 Karakter)
                        </Label>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-[10px] gap-1"
                            onClick={() => setFormData((prev) => ({ ...prev, password: generateStrongPassword() }))}
                          >
                            <Wand2 className="h-3 w-3 text-primary" /> Generate
                          </Button>
                          {formData.password && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[10px] gap-1"
                              onClick={() => copyText(formData.password, "Kata sandi")}
                            >
                              <Copy className="h-3 w-3" /> Salin
                            </Button>
                          )}
                        </div>
                      </div>
                      <Input
                        id="password"
                        type="text"
                        placeholder="Minimal 8 karakter..."
                        value={formData.password}
                        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                        required
                        minLength={8}
                        className="h-9 rounded-xl text-xs font-mono bg-muted/20 border-border/80"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="create-role" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Peran Platform
                      </Label>
                      <Select value={formData.role || "owner"} onValueChange={(val) => setFormData({ ...formData, role: val })}>
                        <SelectTrigger id="create-role" className="h-9 rounded-xl text-xs bg-muted/20 border-border/80">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl border-border bg-card">
                          <SelectItem value="owner" className="text-xs rounded-lg font-medium">Account Owner (Pemilik Workspace)</SelectItem>
                          <SelectItem value="user" className="text-xs rounded-lg font-medium">User (Akun Registrasi Mandiri)</SelectItem>
                          <SelectItem value="employee" className="text-xs rounded-lg font-medium">Staf Internal (Support, Pricing, Penawaran)</SelectItem>
                          <SelectItem value="finance" className="text-xs rounded-lg font-medium">Bendahara (Billing &amp; Plans)</SelectItem>
                          {isSuperAdmin && (
                            <>
                              <SelectItem value="developer" className="text-xs rounded-lg font-medium">Developer (Tim SaCMS — Semua Workspace)</SelectItem>
                              <SelectItem value="super_admin" className="text-xs rounded-lg font-medium">Super Admin (Platform Master)</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5">
                      <div>
                        <Label htmlFor="verify-immediately" className="text-xs font-bold cursor-pointer">
                          Verifikasi Email Langsung
                        </Label>
                        <p className="text-[11px] text-muted-foreground">
                          Akun langsung aktif tanpa perlu klik link aktivasi email.
                        </p>
                      </div>
                      <Switch
                        id="verify-immediately"
                        checked={formData.verifyImmediately}
                        onCheckedChange={(checked) => setFormData({ ...formData, verifyImmediately: checked })}
                      />
                    </div>
                    <DialogFooter className="gap-2 sm:gap-0 pt-2">
                      <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)} disabled={isSubmitting} className="rounded-xl text-xs font-bold h-9">
                        Batal
                      </Button>
                      <Button type="submit" disabled={isSubmitting} className="font-bold text-xs h-9 rounded-xl shadow-xs">
                        {isSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        Buat Akun
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            )}
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
            <TabsList className="bg-muted/40 border border-border/80 p-1 rounded-2xl">
              <TabsTrigger
                value="users"
                className="rounded-xl font-bold text-xs px-5 py-2 flex items-center gap-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs transition-all"
              >
                <Users className="w-3.5 h-3.5" />
                Pengguna Platform ({totalUsersCount})
              </TabsTrigger>
              <TabsTrigger
                value="rbac"
                className="rounded-xl font-bold text-xs px-5 py-2 flex items-center gap-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs transition-all"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Matriks RBAC &amp; Peran Sistem
              </TabsTrigger>
            </TabsList>

            <TabsContent value="users" className="space-y-5">
              {/* Stats Cards */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
                  <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                    <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Total Akun</CardTitle>
                    <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                      <Users className="h-4 w-4" />
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 pt-0">
                    <div className="text-2xl font-black text-foreground tracking-tight">{totalUsersCount}</div>
                    <p className="text-xs text-muted-foreground mt-0.5">{userStats.withWorkspaceCount} terhubung ke workspace</p>
                  </CardContent>
                </Card>

                <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
                  <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                    <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Tim Platform</CardTitle>
                    <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                      <Shield className="h-4 w-4" />
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 pt-0">
                    <div className="text-2xl font-black text-foreground tracking-tight">
                      {userStats.superAdminCount + userStats.staffCount}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {userStats.superAdminCount} Super Admin • {userStats.staffCount} Staf/Dev/Finance
                    </p>
                  </CardContent>
                </Card>

                <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
                  <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                    <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Pelanggan (Owner/User)</CardTitle>
                    <div className="w-8 h-8 rounded-xl bg-muted text-foreground flex items-center justify-center">
                      <Building2 className="h-4 w-4" />
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 pt-0">
                    <div className="text-2xl font-black text-foreground tracking-tight">{userStats.accountOwnerCount}</div>
                    <p className="text-xs text-muted-foreground mt-0.5">Pemilik &amp; pendaftar mandiri</p>
                  </CardContent>
                </Card>

                <button
                  type="button"
                  onClick={() => {
                    setVerifiedFilter((prev) => (prev === "unverified" ? "all" : "unverified"))
                    setPage(1)
                  }}
                  className="text-left"
                >
                  <Card
                    className={cn(
                      "rounded-2xl border bg-card shadow-xs h-full transition-colors hover:border-primary/50",
                      verifiedFilter === "unverified" ? "border-primary bg-primary/5" : "border-border/80",
                    )}
                  >
                    <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                      <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Menunggu Aktivasi</CardTitle>
                      <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                        <AlertCircle className="h-4 w-4" />
                      </div>
                    </CardHeader>
                    <CardContent className="p-5 pt-0">
                      <div className="text-2xl font-black text-foreground tracking-tight">{userStats.unverifiedCount}</div>
                      <p className="text-xs text-muted-foreground mt-0.5">Klik untuk filter belum terverifikasi</p>
                    </CardContent>
                  </Card>
                </button>
              </div>

              {/* Filter Toolbar */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Cari berdasarkan nama atau email..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="pl-9 pr-8 h-9 rounded-xl text-xs bg-card border-border/80"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput("")}
                      aria-label="Hapus pencarian"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <Select value={roleFilter} onValueChange={(v) => { setRoleFilter(v); setPage(1) }}>
                  <SelectTrigger className="h-9 w-44 rounded-xl text-xs bg-card border-border/80">
                    <SelectValue placeholder="Filter Peran" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    <SelectItem value="all" className="text-xs">Semua Peran</SelectItem>
                    <SelectItem value="super_admin" className="text-xs">Super Admin</SelectItem>
                    <SelectItem value="developer" className="text-xs">Developer</SelectItem>
                    <SelectItem value="employee" className="text-xs">Staf Internal</SelectItem>
                    <SelectItem value="finance" className="text-xs">Bendahara</SelectItem>
                    <SelectItem value="owner" className="text-xs">Account Owner</SelectItem>
                    <SelectItem value="user" className="text-xs">User</SelectItem>
                    <SelectItem value="legacy" className="text-xs text-destructive font-semibold">Peran Legacy (admin/karyawan)</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={verifiedFilter} onValueChange={(v) => { setVerifiedFilter(v); setPage(1) }}>
                  <SelectTrigger className="h-9 w-40 rounded-xl text-xs bg-card border-border/80">
                    <SelectValue placeholder="Verifikasi" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    <SelectItem value="all" className="text-xs">Semua Verifikasi</SelectItem>
                    <SelectItem value="verified" className="text-xs">Terverifikasi</SelectItem>
                    <SelectItem value="unverified" className="text-xs">Menunggu Aktivasi</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={sortOrder} onValueChange={(v) => { setSortOrder(v); setPage(1) }}>
                  <SelectTrigger className="h-9 w-36 rounded-xl text-xs bg-card border-border/80">
                    <SelectValue placeholder="Urutan" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    <SelectItem value="newest" className="text-xs">Terbaru</SelectItem>
                    <SelectItem value="oldest" className="text-xs">Terlama</SelectItem>
                    <SelectItem value="name_asc" className="text-xs">Nama (A–Z)</SelectItem>
                    <SelectItem value="email_asc" className="text-xs">Email (A–Z)</SelectItem>
                  </SelectContent>
                </Select>

                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-9 rounded-xl text-xs"
                    onClick={() => {
                      setSearchInput("")
                      setRoleFilter("all")
                      setVerifiedFilter("all")
                      setPage(1)
                    }}
                  >
                    Reset Filter
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 rounded-xl ml-auto"
                  onClick={() => fetchUsers(page)}
                  disabled={listLoading}
                  title="Muat ulang daftar akun"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", listLoading && "animate-spin")} />
                </Button>
              </div>

              {/* Users List */}
              <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
                <CardHeader className="p-5 pb-3 border-b border-border/60 bg-muted/20 flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-sm font-bold text-foreground">Direktori Akun Platform</CardTitle>
                    <CardDescription className="text-xs text-muted-foreground mt-0.5">
                      {totalUsersCount} akun ditemukan
                    </CardDescription>
                  </div>
                  <Select
                    value={String(pageSize)}
                    onValueChange={(v) => {
                      setPageSize(Number(v))
                      setPage(1)
                    }}
                  >
                    <SelectTrigger className="h-8 w-28 rounded-xl text-xs bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {PAGE_SIZE_OPTIONS.map((n) => (
                        <SelectItem key={n} value={String(n)} className="text-xs">
                          {n} / hal
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CardHeader>
                <CardContent className="p-4 space-y-3">
                  {listLoading && users.length === 0 ? (
                    <div className="py-12 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" /> Memuat daftar akun...
                    </div>
                  ) : users.length === 0 ? (
                    <div className="text-center py-14 text-muted-foreground">
                      <AlertCircle className="h-10 w-10 mx-auto mb-2 opacity-20" />
                      <p className="text-xs font-bold text-foreground">
                        {hasActiveFilters ? "Tidak ada akun yang sesuai filter" : "Belum ada akun terdaftar"}
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-3">
                      {users.map((user) => {
                        const ownedCount = user.ownedWorkspaceCount ?? (user.tenants || []).filter((t) => t.role === "owner").length
                        const memberCount = (user.tenants || []).length - ownedCount

                        return (
                          <div
                            key={user.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between p-4 border border-border/70 rounded-2xl hover:bg-muted/20 transition-colors bg-card gap-4 shadow-xs"
                          >
                            <button
                              type="button"
                              onClick={() => openUserDetail(user)}
                              className="flex items-center gap-3.5 text-left min-w-0 flex-1 group"
                            >
                              <div className="w-11 h-11 rounded-xl overflow-hidden bg-primary/10 flex items-center justify-center border border-primary/20 shrink-0">
                                {user.image ? (
                                  <img
                                    src={user.image}
                                    alt={user.name || user.email}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <span className="font-bold text-primary text-base">
                                    {(user.name || user.email).charAt(0).toUpperCase()}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm text-foreground group-hover:text-primary transition-colors truncate">
                                    {user.name || "Pengguna Tanpa Nama"}
                                  </span>
                                  {user.emailVerified && (
                                    <CheckCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  )}
                                </div>
                                <div className="text-xs text-muted-foreground font-mono mt-0.5 truncate">{user.email}</div>
                                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                  <Badge
                                    className={cn(
                                      "text-[9px] font-bold uppercase rounded-full border shadow-none px-2 py-0",
                                      getRoleBadge(user.role).className,
                                    )}
                                  >
                                    {getRoleBadge(user.role).label}
                                  </Badge>

                                  {user.emailVerified ? (
                                    <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[9px] font-bold rounded-full gap-1">
                                      <CheckCircle className="w-2.5 h-2.5" /> Terverifikasi
                                    </Badge>
                                  ) : (
                                    <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[9px] font-bold rounded-full gap-1">
                                      <AlertCircle className="w-2.5 h-2.5" /> Menunggu Aktivasi
                                    </Badge>
                                  )}

                                  {user.plan && (
                                    <Badge variant="outline" className="text-[9px] font-bold uppercase rounded-full border-border/70 text-muted-foreground">
                                      Paket: {user.plan}
                                    </Badge>
                                  )}

                                  {ownedCount > 0 ? (
                                    <Badge variant="outline" className="bg-primary/10 text-primary border-primary/25 text-[9px] font-bold rounded-full">
                                      {ownedCount} dimiliki
                                    </Badge>
                                  ) : memberCount > 0 ? (
                                    <Badge variant="outline" className="text-muted-foreground text-[9px] font-bold rounded-full">
                                      Anggota di {memberCount} workspace
                                    </Badge>
                                  ) : (
                                    <Badge variant="outline" className="text-muted-foreground border-dashed text-[9px] rounded-full">
                                      Belum ada workspace
                                    </Badge>
                                  )}

                                  {user.hasCustomOverride && (
                                    <Badge variant="secondary" className="text-[9px] font-bold rounded-full gap-1">
                                      <Sliders className="w-2.5 h-2.5 text-primary" /> Kuota Kustom
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            </button>

                            <div className="flex items-center justify-between sm:justify-end gap-2.5 border-t sm:border-t-0 pt-2 sm:pt-0 shrink-0">
                              <div className="flex flex-col items-start sm:items-end text-left sm:text-right mr-1">
                                <span className="text-[10px] text-muted-foreground uppercase font-bold">Bergabung</span>
                                <span className="text-xs font-mono text-foreground">
                                  {new Date(user.createdAt).toLocaleDateString("id-ID")}
                                </span>
                              </div>

                              {!user.emailVerified && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 rounded-xl text-xs font-bold border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 gap-1.5 shadow-none shrink-0"
                                  onClick={() => handleSendVerificationEmail(user)}
                                  disabled={verifyingUserId === user.id}
                                  title="Kirim Tautan Aktivasi Email"
                                >
                                  {verifyingUserId === user.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Mail className="w-3.5 h-3.5" />
                                  )}
                                  <span className="hidden md:inline">Kirim Aktivasi</span>
                                </Button>
                              )}

                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg hover:bg-muted" aria-label="Menu aksi akun">
                                    <MoreVertical className="h-3.5 w-3.5" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-56 rounded-xl border-border bg-card">
                                  <DropdownMenuLabel className="text-xs font-bold text-muted-foreground">Aksi Akun</DropdownMenuLabel>
                                  <DropdownMenuItem onClick={() => openUserDetail(user)} className="cursor-pointer text-xs rounded-lg">
                                    <Eye className="mr-2 h-3.5 w-3.5" /> Lihat Detail Akun
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => openEdit(user)} className="cursor-pointer text-xs rounded-lg">
                                    <Edit className="mr-2 h-3.5 w-3.5" /> Edit Profil &amp; Peran
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => openPassword(user)} className="cursor-pointer text-xs rounded-lg">
                                    <Key className="mr-2 h-3.5 w-3.5" /> Ubah Kata Sandi
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => openOverride(user)} className="cursor-pointer text-xs rounded-lg">
                                    <Sliders className="mr-2 h-3.5 w-3.5 text-primary" /> Kustomisasi Kuota
                                  </DropdownMenuItem>
                                  <DropdownMenuItem asChild className="cursor-pointer text-xs rounded-lg">
                                    <Link href={`/admin/tenants?search=${encodeURIComponent(user.email)}`}>
                                      <Building2 className="mr-2 h-3.5 w-3.5" /> Kelola Workspace
                                    </Link>
                                  </DropdownMenuItem>

                                  <DropdownMenuSeparator />
                                  <DropdownMenuLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                                    Keamanan &amp; Verifikasi
                                  </DropdownMenuLabel>

                                  <DropdownMenuItem
                                    onClick={() => handleRevokeSessions(user)}
                                    disabled={revokingSessionsId === user.id}
                                    className="cursor-pointer text-xs rounded-lg"
                                  >
                                    <LogOut className="mr-2 h-3.5 w-3.5 text-primary" /> Paksa Logout Semua Sesi
                                  </DropdownMenuItem>

                                  <DropdownMenuItem
                                    onClick={() => handleSendVerificationEmail(user)}
                                    className="cursor-pointer text-xs rounded-lg text-primary font-medium"
                                    disabled={verifyingUserId === user.id}
                                  >
                                    <Mail className="mr-2 h-3.5 w-3.5" /> Kirim Link Aktivasi Email
                                  </DropdownMenuItem>

                                  {user.emailVerified ? (
                                    <DropdownMenuItem
                                      onClick={() => handleRevokeVerify(user)}
                                      className="cursor-pointer text-xs rounded-lg text-amber-600 dark:text-amber-400 font-medium"
                                      disabled={verifyingUserId === user.id || user.id === session?.user?.id}
                                    >
                                      <AlertCircle className="mr-2 h-3.5 w-3.5" /> Cabut Status Verifikasi
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem
                                      onClick={() => handleManualVerify(user)}
                                      className="cursor-pointer text-xs rounded-lg text-emerald-600 dark:text-emerald-400 font-medium"
                                      disabled={verifyingUserId === user.id}
                                    >
                                      <ShieldCheck className="mr-2 h-3.5 w-3.5" /> Verifikasi Manual (Instan)
                                    </DropdownMenuItem>
                                  )}

                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => openDelete(user)}
                                    className="text-destructive focus:text-destructive cursor-pointer text-xs rounded-lg"
                                    disabled={user.id === session?.user?.id}
                                  >
                                    <Trash2 className="mr-2 h-3.5 w-3.5" /> Hapus Akun
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </CardContent>

                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="p-3 bg-muted/20 border-t border-border/60 flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">
                      Halaman <span className="font-bold text-foreground">{page}</span> dari{" "}
                      <span className="font-bold text-foreground">{totalPages}</span> ({totalUsersCount} Total)
                    </p>
                    <div className="flex gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page <= 1 || listLoading}
                        className="h-8 rounded-lg text-xs font-bold"
                      >
                        <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Sebelumnya
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        disabled={page >= totalPages || listLoading}
                        className="h-8 rounded-lg text-xs font-bold"
                      >
                        Berikutnya <ChevronRight className="h-3.5 w-3.5 ml-1" />
                      </Button>
                    </div>
                  </div>
                )}
              </Card>

              {/* User Inspector Sheet / Drawer */}
              <Sheet open={detailOpen} onOpenChange={setDetailOpen}>
                <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
                  <SheetHeader>
                    <SheetTitle className="text-base font-bold">
                      {detailData?.user.name || detailData?.user.email || "Detail Akun"}
                    </SheetTitle>
                    <SheetDescription className="text-xs font-mono">
                      {detailData?.user.email}
                    </SheetDescription>
                  </SheetHeader>

                  {detailLoading && !detailData ? (
                    <div className="py-12 flex justify-center">
                      <Loader2 className="h-6 w-6 animate-spin text-primary" />
                    </div>
                  ) : detailData ? (
                    <div className="mt-5 space-y-5 text-xs">
                      <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Peran Platform</span>
                          <Badge className={cn("text-[9px] font-bold uppercase rounded-full border", getRoleBadge(detailData.user.role).className)}>
                            {getRoleBadge(detailData.user.role).label}
                          </Badge>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Paket Akun</span>
                          <Badge variant="outline" className="text-[10px] uppercase font-bold">{detailData.user.plan || "free"}</Badge>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Verifikasi Email</span>
                          <span className="font-semibold">
                            {detailData.user.emailVerified
                              ? `Aktif (${new Date(detailData.user.emailVerified).toLocaleDateString("id-ID")})`
                              : "Belum Terverifikasi"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Kredit AI (Terpakai / Ekstra)</span>
                          <span className="inline-flex items-center gap-1 font-mono font-bold">
                            <Sparkles className="h-3 w-3 text-primary" />
                            {detailData.user.aiCreditsUsed ?? 0} / +{detailData.user.aiCreditsExtra ?? 0}
                          </span>
                        </div>
                      </div>

                      {/* Override summary */}
                      <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Kuota Kustom</h4>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px] rounded-lg"
                            onClick={() => openOverride(detailData.user)}
                          >
                            Ubah Kuota
                          </Button>
                        </div>
                        {detailData.override ? (
                          <div className="space-y-1">
                            <p>Maks Workspace: <strong>{detailData.override.maxWorkspaces ?? "Default plan"}</strong></p>
                            <p>Maks Kredit AI: <strong>{detailData.override.maxAiCredits ?? "Default plan"}</strong></p>
                            {detailData.override.note && (
                              <p className="text-muted-foreground italic">&ldquo;{detailData.override.note}&rdquo;</p>
                            )}
                          </div>
                        ) : (
                          <p className="text-muted-foreground">Mengikuti kuota bawaan paket akun.</p>
                        )}
                      </div>

                      {/* Workspaces */}
                      <div className="space-y-2">
                        <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Workspace Terkait ({detailData.user.tenants?.length || 0})
                        </h4>
                        {detailData.user.tenants && detailData.user.tenants.length > 0 ? (
                          <div className="space-y-2">
                            {detailData.user.tenants.map((m, idx) => (
                              <div key={m.tenant.id || idx} className="flex items-center justify-between rounded-xl border border-border p-3 bg-card">
                                <div className="min-w-0">
                                  <p className="font-bold text-foreground truncate">{m.tenant.name}</p>
                                  <div className="flex items-center gap-1.5 mt-0.5">
                                    <code className="text-[10px] text-muted-foreground">{m.tenant.slug}</code>
                                    <Badge variant="outline" className="text-[9px] capitalize">{m.role || "member"}</Badge>
                                    {m.tenant.plan && <Badge variant="secondary" className="text-[9px] uppercase">{m.tenant.plan}</Badge>}
                                  </div>
                                </div>
                                <Button asChild variant="ghost" size="icon" className="h-7 w-7 shrink-0">
                                  <Link href={`/admin/tenants?search=${encodeURIComponent(m.tenant.slug)}`} title="Buka di Manajemen Workspace">
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </Link>
                                </Button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-muted-foreground">Belum tergabung di workspace mana pun.</p>
                        )}
                      </div>

                      {/* Quick Security Actions */}
                      <div className="pt-3 border-t border-border space-y-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full justify-start gap-2 rounded-xl h-9 text-xs"
                          disabled={revokingSessionsId === detailData.user.id}
                          onClick={() => handleRevokeSessions(detailData.user)}
                        >
                          {revokingSessionsId === detailData.user.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <LogOut className="h-3.5 w-3.5 text-primary" />
                          )}
                          Paksa Logout Semua Sesi Aktif
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full justify-start gap-2 rounded-xl h-9 text-xs"
                          onClick={() => openPassword(detailData.user)}
                        >
                          <Key className="h-3.5 w-3.5" />
                          Reset Kata Sandi
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </SheetContent>
              </Sheet>

              {/* Edit Dialog */}
              <Dialog open={isEditOpen} onOpenChange={(open) => { if (!isSubmitting) setIsEditOpen(open) }}>
                <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[460px]">
                  <DialogHeader>
                    <DialogTitle className="text-base font-bold">
                      Edit Akun: {selectedUser?.name || selectedUser?.email}
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                      Perubahan email atau peran akan otomatis memutus sesi aktif akun ini.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleUpdate} className="space-y-3 py-2">
                    <div className="space-y-1">
                      <Label htmlFor="edit-name" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Nama Lengkap
                      </Label>
                      <Input
                        id="edit-name"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        required
                        className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="edit-email" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Alamat Email
                      </Label>
                      <Input
                        id="edit-email"
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        required
                        className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="edit-role" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Peran Platform
                      </Label>
                      <Select
                        value={formData.role || "owner"}
                        onValueChange={(val) => setFormData({ ...formData, role: val })}
                        disabled={selectedUser?.id === session?.user?.id}
                      >
                        <SelectTrigger id="edit-role" className="h-9 rounded-xl text-xs bg-muted/20 border-border/80">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl border-border bg-card">
                          <SelectItem value="owner" className="text-xs rounded-lg">Account Owner</SelectItem>
                          <SelectItem value="user" className="text-xs rounded-lg">User (Akun Registrasi Mandiri)</SelectItem>
                          <SelectItem value="employee" className="text-xs rounded-lg">Staf Internal (Support, Pricing, Penawaran)</SelectItem>
                          <SelectItem value="finance" className="text-xs rounded-lg">Bendahara (Billing &amp; Plans)</SelectItem>
                          {isSuperAdmin && (
                            <>
                              <SelectItem value="developer" className="text-xs rounded-lg">Developer (Tim SaCMS — Semua Workspace)</SelectItem>
                              <SelectItem value="super_admin" className="text-xs rounded-lg">Super Admin</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <DialogFooter className="gap-2 sm:gap-0 pt-2">
                      <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)} disabled={isSubmitting} className="rounded-xl text-xs font-bold h-9">
                        Batal
                      </Button>
                      <Button type="submit" disabled={isSubmitting} className="font-bold text-xs h-9 rounded-xl shadow-xs">
                        {isSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        Simpan Perubahan
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>

              {/* Change Password Dialog */}
              <Dialog open={isPasswordOpen} onOpenChange={(open) => { if (!isSubmitting) setIsPasswordOpen(open) }}>
                <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[440px]">
                  <DialogHeader>
                    <DialogTitle className="text-base font-bold flex items-center gap-2">
                      <Key className="h-4 w-4 text-primary" /> Ubah Sandi: {selectedUser?.name || selectedUser?.email}
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                      Setelah kata sandi diubah, seluruh sesi login aktif akun ini akan langsung diputus.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleChangePassword} className="space-y-3 py-2">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="new-password" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Kata Sandi Baru (Min. 8 Karakter)
                        </Label>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-[10px] gap-1"
                            onClick={() => setNewPassword(generateStrongPassword())}
                          >
                            <Wand2 className="h-3 w-3 text-primary" /> Generate
                          </Button>
                          {newPassword && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[10px] gap-1"
                              onClick={() => copyText(newPassword, "Kata sandi baru")}
                            >
                              <Copy className="h-3 w-3" /> Salin
                            </Button>
                          )}
                        </div>
                      </div>
                      <Input
                        id="new-password"
                        type="text"
                        placeholder="Minimal 8 karakter..."
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        minLength={8}
                        className="h-9 rounded-xl text-xs font-mono bg-muted/20 border-border/80"
                      />
                    </div>
                    <DialogFooter className="gap-2 sm:gap-0 pt-2">
                      <Button type="button" variant="outline" onClick={() => setIsPasswordOpen(false)} disabled={isSubmitting} className="rounded-xl text-xs font-bold h-9">
                        Batal
                      </Button>
                      <Button type="submit" disabled={isSubmitting} className="font-bold text-xs h-9 rounded-xl shadow-xs">
                        {isSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        Perbarui Sandi
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>

              {/* Override Dialog */}
              <Dialog open={isOverrideOpen} onOpenChange={(open) => { if (!isSubmitting) setIsOverrideOpen(open) }}>
                <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-md">
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
                      <Sliders className="h-4 w-4 text-primary" />
                      Kustomisasi Kuota: {overrideUser?.name || overrideUser?.email}
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                      Sesuaikan batas maksimal workspace dan kredit AI akun ini. Kosongkan untuk mengikuti kuota paket bawaan.
                    </DialogDescription>
                  </DialogHeader>

                  {overrideLoading ? (
                    <div className="py-12 flex justify-center items-center">
                      <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    </div>
                  ) : (
                    <form onSubmit={handleSaveOverride} className="space-y-3 py-2">
                      <div className="space-y-1">
                        <Label htmlFor="user-maxWorkspaces" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Maksimal Workspace
                        </Label>
                        <Input
                          id="user-maxWorkspaces"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="Ikuti paket default"
                          value={overrideFormData.maxWorkspaces}
                          onChange={(e) => setOverrideFormData({ ...overrideFormData, maxWorkspaces: e.target.value })}
                          className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor="user-maxAiCredits" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Maksimal Kredit AI
                        </Label>
                        <Input
                          id="user-maxAiCredits"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="Ikuti paket default"
                          value={overrideFormData.maxAiCredits}
                          onChange={(e) => setOverrideFormData({ ...overrideFormData, maxAiCredits: e.target.value })}
                          className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor="user-note" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Catatan Administratif
                        </Label>
                        <Textarea
                          id="user-note"
                          placeholder="Alasan penyesuaian kuota akun..."
                          value={overrideFormData.note}
                          onChange={(e) => setOverrideFormData({ ...overrideFormData, note: e.target.value })}
                          rows={2}
                          className="rounded-xl text-xs bg-muted/20 border-border/80"
                        />
                      </div>

                      <DialogFooter className="flex sm:justify-between items-center w-full gap-2 pt-3 border-t border-border/60">
                        {hasExistingOverride ? (
                          <Button
                            type="button"
                            variant="destructive"
                            onClick={() => setIsRemoveOverrideOpen(true)}
                            disabled={isSubmitting}
                            className="mr-auto rounded-xl text-xs font-bold h-9"
                          >
                            Hapus Batas Kustom
                          </Button>
                        ) : (
                          <span />
                        )}
                        <div className="flex gap-2">
                          <Button type="button" variant="outline" onClick={() => setIsOverrideOpen(false)} disabled={isSubmitting} className="rounded-xl text-xs font-bold h-9">
                            Batal
                          </Button>
                          <Button type="submit" disabled={isSubmitting} className="font-bold text-xs h-9 rounded-xl shadow-xs">
                            {isSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                            Simpan Kuota
                          </Button>
                        </div>
                      </DialogFooter>
                    </form>
                  )}
                </DialogContent>
              </Dialog>

              {/* Delete User Confirmation Modal */}
              <AlertDialog
                open={isDeleteOpen}
                onOpenChange={(open) => {
                  if (!open && !isSubmitting) {
                    setIsDeleteOpen(false)
                    setUserToDelete(null)
                    setDeleteConfirmEmail("")
                    setDeleteForceAck(false)
                    setSoleOwnedConflict([])
                  }
                }}
              >
                <AlertDialogContent className="rounded-2xl border-border/80 shadow-xl bg-card max-w-md">
                  <AlertDialogHeader>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
                        <AlertCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <AlertDialogTitle className="text-base font-bold text-foreground">Hapus Pengguna Permanen</AlertDialogTitle>
                        <AlertDialogDescription className="text-xs text-muted-foreground mt-0.5">
                          Tindakan ini tidak dapat dibatalkan. Akun pengguna dan seluruh sesinya akan dihapus permanen.
                        </AlertDialogDescription>
                      </div>
                    </div>
                  </AlertDialogHeader>

                  <div className="p-3 my-2 border border-border/60 rounded-xl bg-muted/20 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Nama Pengguna:</span>
                      <span className="font-bold text-foreground">{userToDelete?.name || "—"}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Email Akun:</span>
                      <span className="font-mono font-bold text-destructive bg-destructive/10 px-1.5 py-0.5 rounded">
                        {userToDelete?.email}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Peran Platform:</span>
                      <Badge variant="outline" className="text-[9px] font-bold uppercase rounded-full">
                        {userToDelete?.role}
                      </Badge>
                    </div>
                    {userToDelete && (userToDelete.ownedWorkspaceCount ?? 0) > 0 && (
                      <div className="flex items-center justify-between pt-1 border-t border-border/60 text-amber-600 dark:text-amber-400 font-medium">
                        <span>Workspace Dimiliki:</span>
                        <span>{userToDelete.ownedWorkspaceCount} workspace</span>
                      </div>
                    )}
                  </div>

                  {soleOwnedConflict.length > 0 && (
                    <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs space-y-2">
                      <p className="font-bold text-destructive">
                        Pemilik tunggal dari {soleOwnedConflict.length} workspace aktif:
                      </p>
                      <ul className="list-disc pl-4 space-y-0.5 text-foreground">
                        {soleOwnedConflict.map((w) => (
                          <li key={w.id}>
                            {w.name} <code className="text-[10px]">({w.slug})</code>
                          </li>
                        ))}
                      </ul>
                      <label className="flex items-start gap-2 pt-1 cursor-pointer">
                        <Checkbox
                          checked={deleteForceAck}
                          onCheckedChange={(v) => setDeleteForceAck(Boolean(v))}
                          className="mt-0.5"
                        />
                        <span className="text-[11px] text-foreground">
                          Saya mengerti workspace di atas akan menjadi tanpa pemilik dan tetap ingin memaksa penghapusan akun ini.
                        </span>
                      </label>
                    </div>
                  )}

                  <div className="space-y-1.5 py-1">
                    <Label htmlFor="confirm-delete-email" className="text-xs font-semibold text-foreground">
                      Ketik email <span className="font-mono text-destructive underline">{userToDelete?.email}</span> untuk konfirmasi:
                    </Label>
                    <Input
                      id="confirm-delete-email"
                      type="email"
                      autoComplete="off"
                      placeholder={userToDelete?.email || "masukkan email pengguna..."}
                      value={deleteConfirmEmail}
                      onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                      className="rounded-xl font-mono text-xs border-destructive/40 focus-visible:ring-destructive/30 h-9"
                    />
                    {deleteConfirmEmail ? (
                      <p
                        className={cn(
                          "text-[11px] flex items-center gap-1",
                          isDeleteConfirmed ? "text-emerald-600 dark:text-emerald-400 font-medium" : "text-amber-600 dark:text-amber-400",
                        )}
                      >
                        {isDeleteConfirmed ? "✓ Email sesuai. Tombol hapus sekarang aktif." : "Email yang Anda ketik belum sesuai dengan akun di atas."}
                      </p>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        Tombol hapus akan aktif setelah Anda mengetik email pengguna dengan benar.
                      </p>
                    )}
                  </div>

                  <AlertDialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
                    <AlertDialogCancel disabled={isSubmitting} className="rounded-xl text-xs font-bold h-9">
                      Batal
                    </AlertDialogCancel>
                    <Button
                      variant="destructive"
                      disabled={isSubmitting || !isDeleteConfirmed || (soleOwnedConflict.length > 0 && !deleteForceAck)}
                      onClick={handleConfirmDelete}
                      className="rounded-xl text-xs font-bold h-9 gap-1.5"
                    >
                      {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      {soleOwnedConflict.length > 0 ? "Paksa Hapus Pengguna" : "Hapus Pengguna"}
                    </Button>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              {/* Remove Override Confirmation Modal */}
              <AlertDialog open={isRemoveOverrideOpen} onOpenChange={(open) => { if (!isSubmitting) setIsRemoveOverrideOpen(open) }}>
                <AlertDialogContent className="rounded-2xl border-border/80 shadow-xl bg-card max-w-md">
                  <AlertDialogHeader>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Sliders className="w-5 h-5" />
                      </div>
                      <div>
                        <AlertDialogTitle className="text-base font-bold text-foreground">Hapus Custom Override</AlertDialogTitle>
                        <AlertDialogDescription className="text-xs text-muted-foreground mt-0.5">
                          Kembalikan batasan akun ke pengaturan plan default.
                        </AlertDialogDescription>
                      </div>
                    </div>
                  </AlertDialogHeader>

                  <p className="text-xs text-muted-foreground leading-relaxed my-2">
                    Apakah Anda yakin ingin menghapus semua batasan khusus untuk pengguna{" "}
                    <strong>{overrideUser?.name || overrideUser?.email}</strong>? Pengguna ini akan kembali mengikuti kuota plan standarnya.
                  </p>

                  <AlertDialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
                    <AlertDialogCancel disabled={isSubmitting} className="rounded-xl text-xs font-bold h-9">
                      Batal
                    </AlertDialogCancel>
                    <Button
                      variant="destructive"
                      disabled={isSubmitting}
                      onClick={handleConfirmRemoveOverride}
                      className="rounded-xl text-xs font-bold h-9"
                    >
                      {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
                      Hapus Override
                    </Button>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </TabsContent>

            <TabsContent value="rbac">
              <RbacMatrixView />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  )
}

export default function AdminUsersPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 min-h-[80vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <AdminUsersContent />
    </Suspense>
  )
}
