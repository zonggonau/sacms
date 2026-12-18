"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Save,
  KeyRound,
  LogOut,
  Trash2,
  Mail,
  Monitor,
  Shield,
  Code2,
  Loader2,
  AlertTriangle,
} from "lucide-react"
import { PageContainer } from "@/components/ui/page-container"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "sonner"
import type { MemberField } from "@/lib/member-fields"
import { MemberFieldInputs } from "../member-field-inputs"

interface MemberDetail {
  id: string
  email: string
  name: string | null
  avatar: string | null
  role: string
  status: string
  metadata: Record<string, unknown>
  createdAt: string
  updatedAt: string
  lastLoginAt: string | null
  emailVerified: string | null
}

interface MemberSessionItem {
  id: string
  userAgent: string | null
  ipAddress: string | null
  createdAt: string
  expiresAt: string
  revokedAt: string | null
}

interface RoleOption {
  id: string
  name: string
  slug: string
  isSystem: boolean
}

const STATUS_BADGES: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  active: { label: "Aktif", variant: "default" },
  suspended: { label: "Ditangguhkan", variant: "destructive" },
  pending_verification: { label: "Menunggu Verifikasi", variant: "secondary" },
}

const MAX_METADATA_BYTES = 16384

/** The JSON being edited, or null while it does not parse. */
function parseMetadata(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function MemberDetailClient({
  tenantSlug,
  initialMember,
  initialSessions,
  roles,
  memberFields,
}: {
  memberFields: MemberField[]
  tenantSlug: string
  initialMember: MemberDetail
  initialSessions: MemberSessionItem[]
  roles: RoleOption[]
}) {
  const router = useRouter()
  const [member, setMember] = useState<MemberDetail>(initialMember)
  const [sessions, setSessions] = useState<MemberSessionItem[]>(initialSessions)

  // Profile form state
  const [name, setName] = useState(initialMember.name ?? "")
  const [role, setRole] = useState(initialMember.role)
  const [status, setStatus] = useState(initialMember.status)
  const [savingProfile, setSavingProfile] = useState(false)
  const [togglingVerify, setTogglingVerify] = useState(false)
  const [resendingVerify, setResendingVerify] = useState(false)

  // Password reset state
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [savingPassword, setSavingPassword] = useState(false)

  // Metadata JSON state
  const [metadataText, setMetadataText] = useState(() =>
    JSON.stringify(initialMember.metadata ?? {}, null, 2),
  )
  const [metadataError, setMetadataError] = useState<string | null>(null)
  const [savingMetadata, setSavingMetadata] = useState(false)

  // Session & delete state
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const activeSessionCount = sessions.filter(
    (s) => !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now(),
  ).length

  const refreshSessions = async () => {
    const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}/sessions`)
    if (res.ok) {
      const data = await res.json().catch(() => ({}))
      if (Array.isArray(data.sessions)) setSessions(data.sessions)
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingProfile(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, role, status }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal memperbarui profil pengguna")
      setMember((prev) => ({ ...prev, ...data.member }))
      if (data.revokedSessions > 0) {
        toast.success(`Profil disimpan & ${data.revokedSessions} sesi aktif otomatis dicabut.`)
        await refreshSessions()
      } else {
        toast.success("Profil & akses pengguna diperbarui")
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan profil")
    } finally {
      setSavingProfile(false)
    }
  }

  const handleToggleVerified = async () => {
    setTogglingVerify(true)
    const nextVerified = !member.emailVerified
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailVerified: nextVerified }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal memperbarui status verifikasi")
      setMember((prev) => ({ ...prev, ...data.member }))
      setStatus(data.member.status)
      toast.success(nextVerified ? "Email ditandai terverifikasi" : "Status verifikasi email dibatalkan")
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal memperbarui verifikasi")
    } finally {
      setTogglingVerify(false)
    }
  }

  const handleResendVerification = async () => {
    setResendingVerify(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}/resend-verification`, {
        method: "POST",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal mengirim email verifikasi")
      toast.success(`Email verifikasi berhasil dikirim ulang ke ${member.email}`)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal mengirim ulang verifikasi")
    } finally {
      setResendingVerify(false)
    }
  }

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 8) {
      toast.error("Kata sandi minimal 8 karakter")
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error("Konfirmasi kata sandi tidak cocok")
      return
    }
    setSavingPassword(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPassword }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal mengatur ulang kata sandi")
      setNewPassword("")
      setConfirmPassword("")
      toast.success(
        data.revokedSessions > 0
          ? `Kata sandi diperbarui & ${data.revokedSessions} sesi aktif dicabut.`
          : "Kata sandi pengguna berhasil diatur ulang.",
      )
      await refreshSessions()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal mengatur ulang kata sandi")
    } finally {
      setSavingPassword(false)
    }
  }

  const handleSaveMetadata = async () => {
    setMetadataError(null)
    let parsed: unknown
    try {
      parsed = JSON.parse(metadataText)
    } catch {
      setMetadataError("Format JSON tidak valid. Pastikan tanda kutip dan koma benar.")
      return
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setMetadataError("Metadata harus berupa objek JSON (contoh: {\"phone\": \"0812...\"}).")
      return
    }
    const serialized = JSON.stringify(parsed)
    if (serialized.length > MAX_METADATA_BYTES) {
      setMetadataError(`Ukuran metadata (${serialized.length.toLocaleString("id-ID")} B) melebihi batas 16 KB.`)
      return
    }

    setSavingMetadata(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ metadata: parsed }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal menyimpan metadata")
      setMember((prev) => ({ ...prev, ...data.member }))
      setMetadataText(JSON.stringify(data.member.metadata ?? {}, null, 2))
      toast.success("Metadata pengguna disimpan")
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan metadata")
    } finally {
      setSavingMetadata(false)
    }
  }

  const handleRevokeSession = async (sessionId?: string) => {
    setRevokingId(sessionId ?? "all")
    try {
      const url = sessionId
        ? `/api/tenant/${tenantSlug}/app-members/${member.id}/sessions?sessionId=${encodeURIComponent(sessionId)}`
        : `/api/tenant/${tenantSlug}/app-members/${member.id}/sessions`
      const res = await fetch(url, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal mencabut sesi")
      toast.success(
        sessionId
          ? "Sesi login berhasil dicabut"
          : `${data.revokedCount ?? 0} sesi aktif berhasil dicabut`,
      )
      await refreshSessions()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal mencabut sesi")
    } finally {
      setRevokingId(null)
    }
  }

  const handleDeleteMember = async () => {
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/app-members/${member.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal menghapus pengguna")
      toast.success("Pengguna dihapus secara permanen")
      router.push(`/dashboard/${tenantSlug}/users-permissions/members`)
      router.refresh()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus pengguna")
    }
  }

  const metadataBytes = new TextEncoder().encode(metadataText).length

  return (
    <PageContainer>
      <div className="mb-1">
        <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground hover:text-foreground">
          <Link href={`/dashboard/${tenantSlug}/users-permissions/members`} className="gap-1.5">
            <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Pengguna
          </Link>
        </Button>
      </div>

      <div className="flex flex-col gap-3 pb-2 border-b border-border/60">
        <div className="flex items-start gap-3">
          <Avatar className="h-10 w-10 border shrink-0 mt-0.5">
            <AvatarImage src={member.avatar ?? undefined} />
            <AvatarFallback>{(member.name ?? member.email).slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground break-words">
                {member.name || member.email}
              </h1>
              <Badge variant={STATUS_BADGES[member.status]?.variant ?? "outline"} className="text-xs">
                {STATUS_BADGES[member.status]?.label ?? member.status}
              </Badge>
              <Badge variant="outline" className="text-xs font-mono">
                {member.role}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 break-all">{member.email}</p>
            <p className="text-xs text-muted-foreground mt-1">
              Bergabung {new Date(member.createdAt).toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" })} &middot; Login terakhir:{" "}
              {member.lastLoginAt ? new Date(member.lastLoginAt).toLocaleString("id-ID") : "Belum pernah"}
            </p>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRevokeAll}
        onOpenChange={setConfirmRevokeAll}
        title="Cabut semua sesi aktif?"
        description="Pengguna akan otomatis keluar di semua perangkat pada pembaruan token berikutnya dan wajib login ulang."
        confirmLabel="Cabut Semua Sesi"
        variant="destructive"
        onConfirm={() => handleRevokeSession()}
      />

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Hapus pengguna ${member.email}?`}
        description="Seluruh profil, metadata, dan riwayat sesi login pengguna ini akan dihapus permanen. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus Permanen"
        variant="destructive"
        onConfirm={handleDeleteMember}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Card 1: Profile, Role & Status */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" /> Profil, Peran &amp; Status
            </CardTitle>
            <CardDescription>
              Kelola informasi dasar, peran RBAC public API, serta status akses akun end-user ini.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="detail-name">Nama Lengkap</Label>
                <Input
                  id="detail-name"
                  placeholder="Tanpa nama"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="detail-role">Peran (Role)</Label>
                  <Select value={role} onValueChange={setRole}>
                    <SelectTrigger id="detail-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((r) => (
                        <SelectItem key={r.id} value={r.slug}>
                          {r.name} ({r.slug})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="detail-status">Status Akun</Label>
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger id="detail-status">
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

              {status === "suspended" && member.status !== "suspended" && (
                <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Menangguhkan akun akan otomatis mencabut seluruh sesi login aktif pengguna ini.
                </p>
              )}

              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={savingProfile} className="gap-1.5">
                  {savingProfile ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  {savingProfile ? "Menyimpan..." : "Simpan Perubahan"}
                </Button>
              </div>
            </form>

            <div className="border-t pt-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm">
                  {member.emailVerified ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      <span className="font-medium">Email terverifikasi</span>
                      <span className="text-xs text-muted-foreground">
                        ({new Date(member.emailVerified).toLocaleDateString("id-ID")})
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-4 w-4 text-muted-foreground" />
                      <span className="font-medium text-muted-foreground">Email belum terverifikasi</span>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!member.emailVerified && member.status !== "suspended" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={resendingVerify}
                      onClick={handleResendVerification}
                      className="h-8 text-xs gap-1.5"
                    >
                      {resendingVerify ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                      Kirim Ulang Verifikasi
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={togglingVerify}
                    onClick={handleToggleVerified}
                    className="h-8 text-xs"
                  >
                    {member.emailVerified ? "Batalkan Verifikasi" : "Verifikasi Manual"}
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Admin Password Reset */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" /> Atur Ulang Kata Sandi (Admin)
            </CardTitle>
            <CardDescription>
              Tetapkan kata sandi baru secara langsung. Semua sesi refresh token aktif akan otomatis dicabut demi keamanan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="new-pw">Kata Sandi Baru</Label>
                <Input
                  id="new-pw"
                  type="password"
                  minLength={8}
                  maxLength={128}
                  required
                  placeholder="Minimal 8 karakter"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-pw">Konfirmasi Kata Sandi Baru</Label>
                <Input
                  id="confirm-pw"
                  type="password"
                  minLength={8}
                  maxLength={128}
                  required
                  placeholder="Ulangi kata sandi baru"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <Button type="submit" size="sm" variant="secondary" disabled={savingPassword} className="gap-1.5">
                  {savingPassword ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
                  {savingPassword ? "Menyimpan..." : "Reset Kata Sandi & Cabut Sesi"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Card 3: Metadata JSON Editor */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Code2 className="h-4 w-4 text-primary" /> Metadata Kustom (JSON)
            </CardTitle>
            <CardDescription>
              Atribut tambahan end-user seperti nomor telepon, alamat, preferensi, atau ID eksternal (maks. 16 KB).
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono text-[11px] shrink-0">
            {metadataBytes.toLocaleString("id-ID")} / {MAX_METADATA_BYTES.toLocaleString("id-ID")} B
          </Badge>
        </CardHeader>
        <CardContent className="space-y-3">
          {memberFields.length > 0 && (
            <MemberFieldInputs
              fields={memberFields}
              values={parseMetadata(metadataText)}
              onChange={(next) => {
                setMetadataText(JSON.stringify(next, null, 2))
                setMetadataError(null)
              }}
            />
          )}
          <Textarea
            aria-label="Metadata JSON"
            value={metadataText}
            onChange={(e) => {
              setMetadataText(e.target.value)
              setMetadataError(null)
            }}
            rows={7}
            className="font-mono text-xs"
            placeholder='{"phone": "+62812...", "tier": "gold"}'
          />
          {metadataError && <p className="text-xs text-destructive">{metadataError}</p>}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                try {
                  setMetadataText(JSON.stringify(JSON.parse(metadataText), null, 2))
                  setMetadataError(null)
                } catch {
                  setMetadataError("JSON tidak valid — tidak bisa diformat.")
                }
              }}
            >
              Format JSON
            </Button>
            <Button type="button" size="sm" disabled={savingMetadata} onClick={handleSaveMetadata} className="gap-1.5">
              {savingMetadata ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {savingMetadata ? "Menyimpan..." : "Simpan Metadata"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Card 4: Login Sessions */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Monitor className="h-4 w-4 text-primary" /> Sesi Login ({activeSessionCount} Aktif)
            </CardTitle>
            <CardDescription>
              Riwayat refresh token sesi end-user pada aplikasi headless Anda.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={activeSessionCount === 0 || revokingId !== null}
            onClick={() => setConfirmRevokeAll(true)}
            className="text-destructive border-destructive/30 hover:bg-destructive/10 gap-1.5"
          >
            <LogOut className="h-3.5 w-3.5" /> Cabut Semua Sesi
          </Button>
        </CardHeader>
        <CardContent>
          <div className="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead>Perangkat / User-Agent</TableHead>
                  <TableHead>Alamat IP</TableHead>
                  <TableHead>Dibuat</TableHead>
                  <TableHead>Kedaluwarsa</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-24 text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground text-xs">
                      Belum ada riwayat sesi login untuk pengguna ini.
                    </TableCell>
                  </TableRow>
                ) : (
                  sessions.map((s) => {
                    const isRevoked = Boolean(s.revokedAt)
                    const isExpired = new Date(s.expiresAt).getTime() <= Date.now()
                    const isActive = !isRevoked && !isExpired
                    return (
                      <TableRow key={s.id}>
                        <TableCell className="text-xs max-w-[260px] truncate" title={s.userAgent ?? undefined}>
                          {s.userAgent || <span className="text-muted-foreground italic">Tidak diketahui</span>}
                        </TableCell>
                        <TableCell className="text-xs font-mono text-muted-foreground">
                          {s.ipAddress || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(s.createdAt).toLocaleString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(s.expiresAt).toLocaleDateString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </TableCell>
                        <TableCell>
                          {isActive ? (
                            <Badge className="text-[10px] bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30" variant="outline">
                              Aktif
                            </Badge>
                          ) : isRevoked ? (
                            <Badge variant="outline" className="text-[10px] text-muted-foreground">
                              Dicabut
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-amber-600 dark:text-amber-400">
                              Kedaluwarsa
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {isActive && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={revokingId !== null}
                              onClick={() => handleRevokeSession(s.id)}
                              className="h-7 text-xs text-destructive hover:text-destructive"
                            >
                              {revokingId === s.id ? <Loader2 className="h-3 w-3 animate-spin" /> : "Cabut"}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Card 5: Danger Zone */}
      <Card className="border-destructive/30">
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="text-base text-destructive">Zona Berbahaya</CardTitle>
            <CardDescription>
              Menghapus pengguna akan memutus seluruh akses aplikasi headless dan menghapus data profil secara permanen.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => setConfirmDelete(true)}
            className="gap-1.5 shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" /> Hapus Pengguna
          </Button>
        </CardHeader>
      </Card>
    </PageContainer>
  )
}
