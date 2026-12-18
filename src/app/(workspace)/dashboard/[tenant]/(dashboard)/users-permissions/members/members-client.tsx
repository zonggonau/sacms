"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import Link from "next/link"
import {
  Users,
  UserPlus,
  Search,
  Shield,
  MoreHorizontal,
  CheckCircle,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  ExternalLink,
  Mail,
  Download,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
  X,
  Save,
  Code2,
  UserCheck,
  Clock,
  Ban,
  Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { copyToClipboard } from "@/lib/clipboard"
import { downloadSafeCsv } from "@/lib/csv-client"
import { toast } from "sonner"
import type { MemberField } from "@/lib/member-fields"
import { MemberFieldsCard } from "./member-fields-card"

interface Member {
  id: string
  email: string
  name: string | null
  avatar: string | null
  role: string
  status: string
  metadata?: Record<string, unknown>
  createdAt: string
  lastLoginAt: string | null
  emailVerified: string | null
}

interface Role {
  id: string
  name: string
  slug: string
  isSystem: boolean
}

interface MemberStats {
  total: number
  active: number
  pending_verification: number
  suspended: number
}

interface MemberAuthPolicy {
  allowMemberRegistration: boolean
  requireMemberEmailVerification: boolean
  memberEmailConfirmationRedirect: string
  memberPasswordResetRedirect: string
  allowedAuthOrigins: string[]
  memberDefaultRole: string
}

interface Props {
  tenantSlug: string
  canonicalSlug: string
  initialMembers: Member[]
  roles: Role[]
  total: number
  initialStats: MemberStats
  initialRoleFilter?: string
  policy: MemberAuthPolicy
  memberFields: MemberField[]
}

const STATUS_BADGES: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  active: { label: "Aktif", variant: "default" },
  suspended: { label: "Ditangguhkan", variant: "destructive" },
  pending_verification: { label: "Menunggu", variant: "secondary" },
}

const AUTH_ENDPOINTS = [
  { method: "POST", path: "register", desc: "Daftar pengguna baru (native SaCMS)" },
  { method: "POST", path: "login", desc: "Login & dapatkan JWT + refresh token" },
  { method: "POST", path: "refresh", desc: "Rotasi refresh token → JWT baru" },
  { method: "GET / PATCH", path: "me", desc: "Baca / ubah profil pengguna login" },
  { method: "POST", path: "change-password", desc: "Ubah kata sandi saat login" },
  { method: "POST", path: "forgot-password", desc: "Kirim email kode reset kata sandi" },
  { method: "POST", path: "reset-password", desc: "Terapkan kata sandi baru dengan kode" },
  { method: "POST", path: "email-confirmation", desc: "Konfirmasi kode verifikasi email" },
  { method: "POST", path: "send-email-confirmation", desc: "Kirim ulang email verifikasi" },
  { method: "GET / DELETE", path: "sessions", desc: "Lihat / cabut sesi perangkat milik sendiri" },
  { method: "POST", path: "logout", desc: "Cabut refresh token saat logout" },
] as const

function RegistrationPolicyCard({
  tenantSlug,
  canonicalSlug,
  initial,
  roles,
}: {
  tenantSlug: string
  canonicalSlug: string
  initial: MemberAuthPolicy
  roles: Role[]
}) {
  const [policy, setPolicy] = useState<MemberAuthPolicy>(initial)
  const [savingToggle, setSavingToggle] = useState<string | null>(null)
  const [savingAdvanced, setSavingAdvanced] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [showEndpoints, setShowEndpoints] = useState(false)
  const [originInput, setOriginInput] = useState("")
  const [copiedPath, setCopiedPath] = useState<string | null>(null)

  const patchPolicy = async (
    patch: Partial<MemberAuthPolicy>,
    opts?: { toggleKey?: string; successMsg?: string },
  ) => {
    if (opts?.toggleKey) setSavingToggle(opts.toggleKey)
    else setSavingAdvanced(true)

    const prev = policy
    setPolicy((p) => ({ ...p, ...patch }))
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error ?? "Terjadi kesalahan. Silakan coba lagi.")
      }
      if (data.policy) {
        setPolicy({
          allowMemberRegistration: data.policy.allowMemberRegistration ?? true,
          requireMemberEmailVerification: data.policy.requireMemberEmailVerification ?? false,
          memberEmailConfirmationRedirect: data.policy.memberEmailConfirmationRedirect ?? "",
          memberPasswordResetRedirect: data.policy.memberPasswordResetRedirect ?? "",
          allowedAuthOrigins: Array.isArray(data.policy.allowedAuthOrigins) ? data.policy.allowedAuthOrigins : [],
          memberDefaultRole: data.policy.memberDefaultRole ?? "authenticated",
        })
      }
      toast.success(opts?.successMsg ?? "Kebijakan Auth Headless diperbarui")
    } catch (err: unknown) {
      setPolicy(prev)
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan kebijakan")
    } finally {
      setSavingToggle(null)
      setSavingAdvanced(false)
    }
  }

  const handleAddOrigin = () => {
    const raw = originInput.trim()
    if (!raw) return
    try {
      const parsed = new URL(raw)
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        toast.error("Origin harus dimulai dengan http:// atau https://")
        return
      }
      const normalized = parsed.origin
      if (policy.allowedAuthOrigins.includes(normalized)) {
        setOriginInput("")
        return
      }
      if (policy.allowedAuthOrigins.length >= 20) {
        toast.error("Maksimal 20 origin CORS diizinkan")
        return
      }
      setPolicy((p) => ({ ...p, allowedAuthOrigins: [...p.allowedAuthOrigins, normalized] }))
      setOriginInput("")
    } catch {
      toast.error("Format URL origin tidak valid (contoh: https://app.domain.com)")
    }
  }

  const handleRemoveOrigin = (origin: string) => {
    setPolicy((p) => ({
      ...p,
      allowedAuthOrigins: p.allowedAuthOrigins.filter((item) => item !== origin),
    }))
  }

  const handleCopyEndpoint = (path: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://sacms.cloud"
    const fullUrl = `${origin}/api/public/${canonicalSlug}/auth/${path}`
    copyToClipboard(fullUrl)
    setCopiedPath(path)
    setTimeout(() => setCopiedPath(null), 2000)
    toast.success("URL endpoint disalin!")
  }

  return (
    <Card>
      <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base">Kebijakan Auth Headless</CardTitle>
          <CardDescription className="text-xs">
            Atur alur pendaftaran end-user, verifikasi email, redirect tautan email, serta whitelist origin CORS.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowEndpoints((v) => !v)}
            className="h-8 text-xs gap-1.5"
          >
            <Code2 className="h-3.5 w-3.5" />
            Endpoint API
            {showEndpoints ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowAdvanced((v) => !v)}
            className="h-8 text-xs gap-1.5"
          >
            Redirect &amp; CORS
            {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-4 p-3 rounded-lg border bg-muted/20">
            <div className="space-y-0.5">
              <Label htmlFor="allow-reg" className="text-sm font-medium">
                Izinkan registrasi mandiri
              </Label>
              <p className="text-xs text-muted-foreground">
                Pengguna baru dapat mendaftar sendiri melalui endpoint <code className="text-[11px]">/auth/register</code>.
              </p>
            </div>
            <Switch
              id="allow-reg"
              checked={policy.allowMemberRegistration}
              disabled={savingToggle === "allowMemberRegistration"}
              onCheckedChange={(v) =>
                patchPolicy({ allowMemberRegistration: v }, { toggleKey: "allowMemberRegistration" })
              }
            />
          </div>
          <div className="flex items-center justify-between gap-4 p-3 rounded-lg border bg-muted/20">
            <div className="space-y-0.5">
              <Label htmlFor="require-verify" className="text-sm font-medium">
                Wajibkan verifikasi email
              </Label>
              <p className="text-xs text-muted-foreground">
                Akun baru berstatus <code className="text-[11px]">pending_verification</code> hingga mengonfirmasi tautan email.
              </p>
            </div>
            <Switch
              id="require-verify"
              checked={policy.requireMemberEmailVerification}
              disabled={savingToggle === "requireMemberEmailVerification"}
              onCheckedChange={(v) =>
                patchPolicy(
                  { requireMemberEmailVerification: v },
                  { toggleKey: "requireMemberEmailVerification" },
                )
              }
            />
          </div>
          <div className="flex items-center justify-between gap-4 p-3 rounded-lg border bg-muted/20 sm:col-span-2">
            <div className="space-y-0.5">
              <Label htmlFor="default-role" className="text-sm font-medium">
                Peran bawaan pendaftar baru
              </Label>
              <p className="text-xs text-muted-foreground">
                Diberikan otomatis kepada pengguna yang mendaftar sendiri. Pengguna lama tidak berubah.
              </p>
            </div>
            <Select
              value={policy.memberDefaultRole}
              disabled={savingToggle === "memberDefaultRole"}
              onValueChange={(v) =>
                patchPolicy({ memberDefaultRole: v }, { toggleKey: "memberDefaultRole", successMsg: "Peran bawaan diperbarui" })
              }
            >
              <SelectTrigger id="default-role" className="w-44 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.id} value={r.slug}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {showAdvanced && (
          <div className="border-t pt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="verify-redirect" className="text-xs font-semibold">
                  URL Redirect Verifikasi Email
                </Label>
                <Input
                  id="verify-redirect"
                  type="url"
                  placeholder="https://website-anda.com/verify-email"
                  value={policy.memberEmailConfirmationRedirect}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, memberEmailConfirmationRedirect: e.target.value }))
                  }
                  className="text-xs font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  SaCMS otomatis menambahkan <code className="font-mono">?code=&lt;token&gt;</code>. Kosongkan untuk memakai halaman bawaan SaCMS.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reset-redirect" className="text-xs font-semibold">
                  URL Redirect Reset Kata Sandi
                </Label>
                <Input
                  id="reset-redirect"
                  type="url"
                  placeholder="https://website-anda.com/reset-password"
                  value={policy.memberPasswordResetRedirect}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, memberPasswordResetRedirect: e.target.value }))
                  }
                  className="text-xs font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  Tujuan tautan email lupa kata sandi (<code className="font-mono">?code=&lt;token&gt;</code>).
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cors-origin" className="text-xs font-semibold">
                Allowed Auth Origins (CORS Whitelist)
              </Label>
              <div className="flex gap-2">
                <Input
                  id="cors-origin"
                  placeholder="https://app.domain-anda.com"
                  value={originInput}
                  onChange={(e) => setOriginInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      handleAddOrigin()
                    }
                  }}
                  className="text-xs font-mono"
                />
                <Button type="button" variant="outline" size="sm" onClick={handleAddOrigin} className="shrink-0 gap-1">
                  <Plus className="h-3.5 w-3.5" /> Tambah Origin
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Origin frontend eksternal (mis. staging, subdomain lain, atau app mobile webview) yang diizinkan memanggil endpoint auth. Domain workspace &amp; domain kustom Anda sudah otomatis diizinkan.
              </p>
              {policy.allowedAuthOrigins.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {policy.allowedAuthOrigins.map((origin) => (
                    <Badge key={origin} variant="secondary" className="font-mono text-[11px] gap-1 pr-1.5">
                      {origin}
                      <button
                        type="button"
                        onClick={() => handleRemoveOrigin(origin)}
                        className="hover:text-destructive ml-0.5 cursor-pointer"
                        aria-label={`Hapus origin ${origin}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={savingAdvanced}
                onClick={() =>
                  patchPolicy(
                    {
                      memberEmailConfirmationRedirect: policy.memberEmailConfirmationRedirect,
                      memberPasswordResetRedirect: policy.memberPasswordResetRedirect,
                      allowedAuthOrigins: policy.allowedAuthOrigins,
                    },
                    { successMsg: "Pengaturan Redirect & CORS berhasil disimpan" },
                  )
                }
                className="gap-1.5"
              >
                {savingAdvanced ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {savingAdvanced ? "Menyimpan..." : "Simpan Redirect & CORS"}
              </Button>
            </div>
          </div>
        )}

        {showEndpoints && (
          <div className="border-t pt-4 space-y-2">
            <p className="text-xs text-muted-foreground">
              Gunakan endpoint berikut di frontend Next.js / mobile app Anda (Strapi-compat juga tersedia di <code className="font-mono">/auth/local</code> &amp; <code className="font-mono">/users/me</code>):
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {AUTH_ENDPOINTS.map((ep) => (
                <div
                  key={ep.path}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border bg-muted/20 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
                        {ep.method}
                      </Badge>
                      <code className="font-mono text-[11px] truncate">/api/public/{canonicalSlug}/auth/{ep.path}</code>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{ep.desc}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    onClick={() => handleCopyEndpoint(ep.path)}
                    title="Salin URL endpoint"
                  >
                    {copiedPath === ep.path ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function AddMemberDialog({
  tenantSlug,
  roles,
  onSuccess,
}: {
  tenantSlug: string
  roles: Role[]
  onSuccess: () => void
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "authenticated",
    status: "active" as "active" | "pending_verification",
  })

  const assignableRoles = roles.filter((r) => r.slug !== "public")

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const payload: Record<string, unknown> = {
        email: form.email.trim(),
        password: form.password,
        role: form.role,
        status: form.status,
      }
      if (form.name.trim()) payload.name = form.name.trim()

      const res = await fetch(`/api/tenant/${tenantSlug}/app-members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Terjadi kesalahan. Silakan coba lagi.")
      toast.success("Pengguna berhasil dibuat")
      setOpen(false)
      setForm({ name: "", email: "", password: "", role: "authenticated", status: "active" })
      onSuccess()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal membuat pengguna")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <UserPlus className="h-4 w-4" /> Tambah Pengguna
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Tambah Pengguna Aplikasi</DialogTitle>
          <DialogDescription>Buat akun end-user baru untuk mengakses aplikasi headless Anda.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="space-y-1">
            <Label htmlFor="add-name">Nama (Opsional)</Label>
            <Input
              id="add-name"
              placeholder="Nama lengkap"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="add-email">Email *</Label>
            <Input
              id="add-email"
              type="email"
              placeholder="user@example.com"
              required
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="add-password">Kata Sandi *</Label>
            <Input
              id="add-password"
              type="password"
              placeholder="Min. 8 karakter"
              required
              minLength={8}
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="add-role">Peran</Label>
              <Select value={form.role} onValueChange={(v) => setForm((f) => ({ ...f, role: v }))}>
                <SelectTrigger id="add-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {assignableRoles.map((r) => (
                    <SelectItem key={r.id} value={r.slug}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="add-status">Status Awal</Label>
              <Select
                value={form.status}
                onValueChange={(v) => setForm((f) => ({ ...f, status: v as "active" | "pending_verification" }))}
              >
                <SelectTrigger id="add-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Aktif (Terverifikasi)</SelectItem>
                  <SelectItem value="pending_verification">Menunggu Verifikasi</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Membuat…" : "Buat Pengguna"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EditMemberDialog({
  tenantSlug,
  member,
  roles,
  onClose,
  onSaved,
}: {
  tenantSlug: string
  member: Member | null
  roles: Role[]
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState("")
  const [role, setRole] = useState("authenticated")
  const [status, setStatus] = useState("active")
  const [password, setPassword] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!member) return
    setName(member.name ?? "")
    setRole(member.role)
    setStatus(member.status)
    setPassword("")
  }, [member])

  const assignableRoles = roles.filter((r) => r.slug !== "public")

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!member) return
    setSaving(true)
    try {
      const payload: Record<string, unknown> = { name, role, status }
      if (password.trim()) payload.password = password.trim()

      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal memperbarui pengguna")
      toast.success(
        data.revokedSessions > 0
          ? `Pengguna diperbarui & ${data.revokedSessions} sesi aktif dicabut`
          : "Data pengguna diperbarui",
      )
      onClose()
      onSaved()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal memperbarui pengguna")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Pengguna</DialogTitle>
          <DialogDescription>{member?.email}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="space-y-1">
            <Label htmlFor="edit-name">Nama</Label>
            <Input
              id="edit-name"
              placeholder="Tanpa nama"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="edit-role">Peran</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger id="edit-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {assignableRoles.map((r) => (
                    <SelectItem key={r.id} value={r.slug}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-status">Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger id="edit-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Aktif</SelectItem>
                  <SelectItem value="pending_verification">Menunggu Verifikasi</SelectItem>
                  <SelectItem value="suspended">Ditangguhkan</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-password">Reset Kata Sandi (Opsional)</Label>
            <Input
              id="edit-password"
              type="password"
              minLength={8}
              maxLength={128}
              placeholder="Kosongkan jika tidak ingin mengubah"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              Mengubah kata sandi atau menangguhkan akun akan langsung mencabut semua sesi login aktif pengguna ini.
            </p>
          </div>
          <div className="flex items-center justify-between pt-2">
            {member ? (
              <Button variant="link" size="sm" asChild className="px-0 text-xs">
                <Link href={`/dashboard/${tenantSlug}/users-permissions/members/${member.id}`}>
                  Kelola Metadata &amp; Sesi →
                </Link>
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Menyimpan…" : "Simpan"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function MembersClient({
  tenantSlug,
  canonicalSlug,
  initialMembers,
  roles,
  total,
  initialStats,
  initialRoleFilter = "all",
  policy,
  memberFields,
}: Props) {
  const [members, setMembers] = useState<Member[]>(initialMembers)
  const [stats, setStats] = useState<MemberStats>(initialStats)
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [roleFilter, setRoleFilter] = useState(initialRoleFilter)
  const [editingMember, setEditingMember] = useState<Member | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageCount, setPageCount] = useState(Math.max(1, Math.ceil(total / 25)))
  const [totalMembers, setTotalMembers] = useState(total)
  const [loading, setLoading] = useState(false)
  const [refreshNonce, setRefreshNonce] = useState(0)

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkRole, setBulkRole] = useState("authenticated")
  const [bulkBusy, setBulkBusy] = useState(false)
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)
  const [confirmBulkSuspend, setConfirmBulkSuspend] = useState(false)
  const [pendingSuspendMember, setPendingSuspendMember] = useState<Member | null>(null)

  const isFirstRender = useRef(true)
  const isFirstSearch = useRef(true)
  const assignableRoles = roles.filter((r) => r.slug !== "public")

  useEffect(() => {
    if (isFirstSearch.current) {
      isFirstSearch.current = false
      return
    }
    const handler = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 350)
    return () => clearTimeout(handler)
  }, [search])

  const triggerReload = useCallback(() => {
    setRefreshNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    const controller = new AbortController()
    const fetchMembers = async () => {
      setLoading(true)
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: "25" })
        if (debouncedSearch) params.set("search", debouncedSearch)
        if (statusFilter !== "all") params.set("status", statusFilter)
        if (roleFilter !== "all") params.set("role", roleFilter)
        const res = await fetch(`/api/tenant/${tenantSlug}/app-members?${params.toString()}`, {
          signal: controller.signal,
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          toast.error(data.error || "Gagal memuat daftar pengguna")
          return
        }
        const nextList: Member[] = data.members ?? []
        const nextPageCount = Math.max(1, data.pagination?.pageCount ?? 1)
        if (page > nextPageCount) {
          setPage(nextPageCount)
          return
        }
        setMembers(nextList)
        setTotalMembers(data.pagination?.total ?? 0)
        setPageCount(nextPageCount)
        if (data.stats) setStats(data.stats)
        setSelectedIds([])
      } catch (err: unknown) {
        if ((err as { name?: string })?.name !== "AbortError") {
          toast.error("Gagal memuat daftar pengguna")
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }
    fetchMembers()
    return () => controller.abort()
  }, [tenantSlug, page, debouncedSearch, statusFilter, roleFilter, refreshNonce])

  const handleStatusFilterChange = (next: string) => {
    setStatusFilter(next)
    setPage(1)
  }

  const handleRoleFilterChange = (next: string) => {
    setRoleFilter(next)
    setPage(1)
  }

  const handleSuspendToggle = async (member: Member) => {
    const newStatus = member.status === "active" ? "suspended" : "active"
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        toast.success(
          newStatus === "active"
            ? "Pengguna diaktifkan kembali"
            : data.revokedSessions > 0
              ? `Pengguna ditangguhkan & ${data.revokedSessions} sesi aktif dicabut`
              : "Pengguna ditangguhkan",
        )
        triggerReload()
      } else {
        toast.error(data.error || "Gagal mengubah status pengguna")
      }
    } catch {
      toast.error("Gagal mengubah status pengguna karena kesalahan jaringan")
    }
  }

  const handleVerifyManual = async (member: Member) => {
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailVerified: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Gagal memverifikasi email")
      toast.success(`Email ${member.email} berhasil diverifikasi manual`)
      triggerReload()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal memverifikasi email")
    }
  }

  const handleResendVerify = async (member: Member) => {
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}/resend-verification`, {
        method: "POST",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Gagal mengirim email verifikasi")
      toast.success(`Email verifikasi dikirim ulang ke ${member.email}`)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal mengirim email verifikasi")
    }
  }

  const handleDelete = async (memberId: string) => {
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${memberId}`, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        toast.success("Pengguna dihapus")
        triggerReload()
      } else {
        toast.error(data.error || "Gagal menghapus pengguna")
      }
    } catch {
      toast.error("Gagal menghapus pengguna karena kesalahan jaringan")
    }
  }

  const runBulkAction = async (action: "suspend" | "activate" | "delete" | "set_role", role?: string) => {
    if (selectedIds.length === 0) return
    setBulkBusy(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, memberIds: selectedIds, ...(role ? { role } : {}) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Gagal memproses aksi massal")
      const labelMap = {
        suspend: `${data.count ?? selectedIds.length} pengguna ditangguhkan`,
        activate: `${data.count ?? selectedIds.length} pengguna diaktifkan`,
        delete: `${data.count ?? selectedIds.length} pengguna dihapus`,
        set_role: `Peran ${data.count ?? selectedIds.length} pengguna diubah ke ${role}`,
      }
      toast.success(labelMap[action])
      setSelectedIds([])
      triggerReload()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal menjalankan aksi massal")
    } finally {
      setBulkBusy(false)
    }
  }

  const handleExportCsv = () => {
    if (members.length === 0) {
      toast.error("Tidak ada data pengguna untuk diekspor")
      return
    }
    const headers = ["ID", "Nama", "Email", "Peran", "Status", "Email Terverifikasi", "Bergabung", "Login Terakhir"]
    const rows = members.map((m) => [
      m.id,
      m.name ?? "",
      m.email,
      m.role,
      m.status,
      m.emailVerified ? "Ya" : "Tidak",
      m.createdAt,
      m.lastLoginAt ?? "",
    ])
    downloadSafeCsv(`pengguna-${canonicalSlug}-hal-${page}.csv`, headers, rows)
    toast.success(`${members.length} pengguna diekspor ke CSV`)
  }

  const allOnPageSelected = members.length > 0 && members.every((m) => selectedIds.includes(m.id))
  const toggleSelectAll = () => {
    if (allOnPageSelected) setSelectedIds([])
    else setSelectedIds(members.map((m) => m.id))
  }
  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <PageContainer>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Users className="h-6 w-6" /> Pengguna Aplikasi
          </span>
        }
        description={`${stats.total} anggota end-user terdaftar di aplikasi headless Anda`}
        action={
          <>
            <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={members.length === 0} className="gap-1.5">
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/dashboard/${tenantSlug}/users-permissions/roles`} className="gap-2 flex items-center">
                <Shield className="h-4 w-4" /> Kelola Peran
              </Link>
            </Button>
            <AddMemberDialog
              tenantSlug={tenantSlug}
              roles={roles}
              onSuccess={() => {
                setPage(1)
                triggerReload()
              }}
            />
          </>
        }
      />

      <EditMemberDialog
        tenantSlug={tenantSlug}
        member={editingMember}
        roles={roles}
        onClose={() => setEditingMember(null)}
        onSaved={triggerReload}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="Hapus pengguna ini?"
        description="Seluruh profil dan sesi login pengguna akan dihapus permanen. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus pengguna"
        variant="destructive"
        onConfirm={async () => {
          if (pendingDelete) await handleDelete(pendingDelete)
        }}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={setConfirmBulkDelete}
        title={`Hapus ${selectedIds.length} pengguna terpilih?`}
        description="Tindakan ini akan menghapus seluruh akun dan sesi login pengguna terpilih secara permanen."
        confirmLabel="Hapus Semua Terpilih"
        variant="destructive"
        onConfirm={() => runBulkAction("delete")}
      />

      <ConfirmDialog
        open={confirmBulkSuspend}
        onOpenChange={setConfirmBulkSuspend}
        title={`Tangguhkan ${selectedIds.length} pengguna terpilih?`}
        description="Pengguna yang ditangguhkan akan langsung kehilangan akses login hingga diaktifkan kembali."
        confirmLabel="Tangguhkan Terpilih"
        variant="destructive"
        onConfirm={() => runBulkAction("suspend")}
      />

      <ConfirmDialog
        open={pendingSuspendMember !== null}
        onOpenChange={(open) => !open && setPendingSuspendMember(null)}
        title={`Tangguhkan akun ${pendingSuspendMember?.email ?? ""}?`}
        description="Pengguna tidak akan dapat login ke aplikasi sampai akun diaktifkan kembali."
        confirmLabel="Tangguhkan Akun"
        variant="destructive"
        onConfirm={async () => {
          const target = pendingSuspendMember
          setPendingSuspendMember(null)
          if (target) await handleSuspendToggle(target)
        }}
      />

      {/* KPI Summary Cards */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => handleStatusFilterChange("all")}
          className={`text-left p-4 rounded-xl border bg-card transition-colors cursor-pointer ${
            statusFilter === "all" ? "border-primary ring-1 ring-primary/30" : "hover:border-border/80"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Total Pengguna</span>
            <Users className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-bold mt-1">{stats.total.toLocaleString("id-ID")}</div>
        </button>

        <button
          type="button"
          onClick={() => handleStatusFilterChange("active")}
          className={`text-left p-4 rounded-xl border bg-card transition-colors cursor-pointer ${
            statusFilter === "active" ? "border-emerald-500 ring-1 ring-emerald-500/30" : "hover:border-border/80"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Aktif</span>
            <UserCheck className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold mt-1">{stats.active.toLocaleString("id-ID")}</div>
        </button>

        <button
          type="button"
          onClick={() => handleStatusFilterChange("pending_verification")}
          className={`text-left p-4 rounded-xl border bg-card transition-colors cursor-pointer ${
            statusFilter === "pending_verification"
              ? "border-amber-500 ring-1 ring-amber-500/30"
              : "hover:border-border/80"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Menunggu Verifikasi</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold mt-1">{stats.pending_verification.toLocaleString("id-ID")}</div>
        </button>

        <button
          type="button"
          onClick={() => handleStatusFilterChange("suspended")}
          className={`text-left p-4 rounded-xl border bg-card transition-colors cursor-pointer ${
            statusFilter === "suspended" ? "border-destructive ring-1 ring-destructive/30" : "hover:border-border/80"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Ditangguhkan</span>
            <Ban className="h-4 w-4 text-destructive" />
          </div>
          <div className="text-2xl font-bold mt-1">{stats.suspended.toLocaleString("id-ID")}</div>
        </button>
      </div>

      <RegistrationPolicyCard tenantSlug={tenantSlug} canonicalSlug={canonicalSlug} initial={policy} roles={assignableRoles} />
      <MemberFieldsCard tenantSlug={tenantSlug} initial={memberFields} />

      {/* Filters */}
      <div className="flex gap-3 flex-wrap items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Cari berdasarkan email atau nama…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={statusFilter} onValueChange={handleStatusFilterChange}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua Status</SelectItem>
            <SelectItem value="active">Aktif</SelectItem>
            <SelectItem value="pending_verification">Menunggu Verifikasi</SelectItem>
            <SelectItem value="suspended">Ditangguhkan</SelectItem>
          </SelectContent>
        </Select>
        <Select value={roleFilter} onValueChange={handleRoleFilterChange}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder="Peran" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua Peran</SelectItem>
            {assignableRoles.map((r) => (
              <SelectItem key={r.id} value={r.slug}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {loading && (
          <span className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Memuat...
          </span>
        )}
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-primary/30 bg-primary/5 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <Badge variant="default" className="text-xs">
              {selectedIds.length} dipilih
            </Badge>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-muted-foreground hover:text-foreground underline cursor-pointer"
            >
              Batalkan pilihan
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Select value={bulkRole} onValueChange={setBulkRole}>
                <SelectTrigger className="h-8 w-36 text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {assignableRoles.map((r) => (
                    <SelectItem key={r.id} value={r.slug}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={bulkBusy}
                onClick={() => runBulkAction("set_role", bulkRole)}
                className="h-8 text-xs"
              >
                Ubah Peran
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={bulkBusy}
              onClick={() => runBulkAction("activate")}
              className="h-8 text-xs"
            >
              Aktifkan
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={bulkBusy}
              onClick={() => setConfirmBulkSuspend(true)}
              className="h-8 text-xs"
            >
              Tangguhkan
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={bulkBusy}
              onClick={() => setConfirmBulkDelete(true)}
              className="h-8 text-xs gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" /> Hapus
            </Button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="border rounded-lg overflow-x-auto relative">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="w-10">
                <Checkbox
                  checked={allOnPageSelected}
                  onCheckedChange={toggleSelectAll}
                  aria-label="Pilih semua pengguna di halaman ini"
                />
              </TableHead>
              <TableHead>Pengguna</TableHead>
              <TableHead>Peran</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Bergabung</TableHead>
              <TableHead>Login Terakhir</TableHead>
              <TableHead className="w-12"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className={loading ? "opacity-60 transition-opacity" : undefined}>
            {members.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                  {search || statusFilter !== "all" || roleFilter !== "all"
                    ? "Tidak ada pengguna yang cocok dengan filter"
                    : "Belum ada pengguna aplikasi terdaftar"}
                </TableCell>
              </TableRow>
            ) : (
              members.map((member) => {
                const isSelected = selectedIds.includes(member.id)
                return (
                  <TableRow key={member.id} className="hover:bg-muted/30">
                    <TableCell>
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => toggleSelectOne(member.id)}
                        aria-label={`Pilih ${member.email}`}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="h-8 w-8">
                          <AvatarImage src={member.avatar ?? undefined} />
                          <AvatarFallback className="text-xs">
                            {(member.name ?? member.email).slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <Link
                            href={`/dashboard/${tenantSlug}/users-permissions/members/${member.id}`}
                            className="font-medium text-sm hover:underline text-foreground block truncate"
                          >
                            {member.name ?? <span className="text-muted-foreground italic">Tanpa nama</span>}
                          </Link>
                          <div className="text-xs text-muted-foreground truncate">{member.email}</div>
                        </div>
                        {member.emailVerified ? (
                          <span title="Email terverifikasi">
                            <CheckCircle className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                          </span>
                        ) : (
                          <span title="Email belum terverifikasi">
                            <XCircle className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs font-mono">
                        {member.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_BADGES[member.status]?.variant ?? "outline"} className="text-xs">
                        {STATUS_BADGES[member.status]?.label ?? member.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(member.createdAt).toLocaleDateString("id-ID", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {member.lastLoginAt ? (
                        new Date(member.lastLoginAt).toLocaleDateString("id-ID", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })
                      ) : (
                        <span className="italic">Belum pernah</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Menu aksi ${member.email}`}
                            className="h-8 w-8"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem asChild>
                            <Link href={`/dashboard/${tenantSlug}/users-permissions/members/${member.id}`} className="gap-2">
                              <ExternalLink className="h-3.5 w-3.5" /> Detail, Metadata &amp; Sesi
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setEditingMember(member)} className="gap-2">
                            <Pencil className="h-3.5 w-3.5" /> Edit / Ubah Peran
                          </DropdownMenuItem>
                          {!member.emailVerified && member.status !== "suspended" && (
                            <>
                              <DropdownMenuItem onClick={() => handleVerifyManual(member)} className="gap-2">
                                <CheckCircle className="h-3.5 w-3.5" /> Verifikasi Email Manual
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleResendVerify(member)} className="gap-2">
                                <Mail className="h-3.5 w-3.5" /> Kirim Ulang Verifikasi
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => {
                              if (member.status === "active") {
                                setPendingSuspendMember(member)
                              } else {
                                handleSuspendToggle(member)
                              }
                            }}
                          >
                            {member.status === "active" ? "Tangguhkan Akun" : "Aktifkan Kembali"}
                          </DropdownMenuItem>
                          <DropdownMenuItem className="text-destructive" onClick={() => setPendingDelete(member.id)}>
                            Hapus Pengguna
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Menampilkan {members.length} dari {totalMembers.toLocaleString("id-ID")} pengguna
          {pageCount > 1 ? ` · Halaman ${page} dari ${pageCount}` : ""}
        </span>
        {pageCount > 1 && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
            >
              <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Sebelumnya
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              disabled={page >= pageCount || loading}
            >
              Berikutnya <ChevronRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>
        )}
      </div>
    </PageContainer>
  )
}
