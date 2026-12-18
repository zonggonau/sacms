"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Shield,
  Plus,
  Users,
  Lock,
  Save,
  Trash2,
  Pencil,
  Search,
  AlertTriangle,
  Info,
  ShieldAlert,
  CheckSquare,
  ExternalLink,
} from "lucide-react"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { toast } from "sonner"
import { PendingMemberChanges } from "../pending-member-changes"

const ACTIONS = ["find", "findOne", "create", "update", "delete"] as const
type Action = (typeof ACTIONS)[number]

const ACTION_LABELS: Record<Action, string> = {
  find: "Daftar",
  findOne: "Baca",
  create: "Buat",
  update: "Ubah",
  delete: "Hapus",
}

const SYSTEM_DEFAULT_GRANTS: Record<string, Record<Action, boolean>> = {
  public: { find: true, findOne: true, create: false, update: false, delete: false },
  authenticated: { find: true, findOne: true, create: true, update: false, delete: false },
}

// Writes are limited to the member's own entries unless opened; reads cover all
// entries unless limited.
const OWNERSHIP_ACTIONS = new Set<Action>(["find", "findOne", "update", "delete"])
const WRITE_ACTIONS = new Set<Action>(["update", "delete"])
const isOwnerOnly = (action: Action, ownerOnly: boolean | undefined) =>
  WRITE_ACTIONS.has(action) ? ownerOnly !== false : ownerOnly === true

interface RolePermission {
  contentTypeSlug: string
  action: Action
  granted: boolean
  conditions?: { owner?: boolean } | null
}

interface Role {
  id: string
  name: string
  slug: string
  description: string | null
  isSystem: boolean
  memberCount: number
  permissions: RolePermission[]
  _count: { permissions: number }
}

interface ContentType {
  id: string
  name: string
  slug: string
}

interface Props {
  tenantSlug: string
  roles: Role[]
  contentTypes: ContentType[]
}

interface CellState {
  granted?: boolean
  ownerOnly?: boolean
}

type MatrixState = Record<string, CellState>

function buildInitialMatrix(role: Role): MatrixState {
  const m: MatrixState = {}
  if (role.permissions.length === 0 && role.isSystem) {
    const defaults = SYSTEM_DEFAULT_GRANTS[role.slug]
    if (defaults) {
      for (const action of ACTIONS) {
        if (defaults[action]) {
          m[`*:${action}`] = {
            granted: true,
            ...(OWNERSHIP_ACTIONS.has(action) && role.slug !== "public" ? { ownerOnly: WRITE_ACTIONS.has(action) } : {}),
          }
        }
      }
    }
    return m
  }

  for (const p of role.permissions) {
    // Skip wildcard deny-all sentinel rows (they just represent an explicitly empty set)
    if (p.contentTypeSlug === "*" && !p.granted) continue
    m[`${p.contentTypeSlug}:${p.action}`] = {
      granted: p.granted,
      ...(OWNERSHIP_ACTIONS.has(p.action) && role.slug !== "public"
        ? { ownerOnly: isOwnerOnly(p.action, p.conditions?.owner) }
        : {}),
    }
  }
  return m
}

function serializePayload(matrix: MatrixState, roleSlug: string, contentTypeSlugs: string[]): RolePermission[] {
  const out: RolePermission[] = []
  const allSlugs = ["*", ...contentTypeSlugs]
  for (const slug of allSlugs) {
    for (const action of ACTIONS) {
      const cell = matrix[`${slug}:${action}`]
      const wildGranted = Boolean(matrix[`*:${action}`]?.granted)
      if (slug === "*") {
        if (cell?.granted === true) {
          out.push({
            contentTypeSlug: "*",
            action,
            granted: true,
            ...(OWNERSHIP_ACTIONS.has(action) && roleSlug !== "public"
              ? { conditions: { owner: isOwnerOnly(action, cell.ownerOnly) } }
              : {}),
          })
        }
      } else if (cell?.granted === true) {
        out.push({
          contentTypeSlug: slug,
          action,
          granted: true,
          ...(OWNERSHIP_ACTIONS.has(action) && roleSlug !== "public"
            ? { conditions: { owner: isOwnerOnly(action, cell.ownerOnly) } }
            : {}),
        })
      } else if (cell?.granted === false && wildGranted) {
        // Explicit deny override for a specific content type when wildcard "*" is active
        out.push({
          contentTypeSlug: slug,
          action,
          granted: false,
        })
      }
    }
  }
  return out
}

function matrixSignature(matrix: MatrixState, roleSlug: string, contentTypeSlugs: string[]): string {
  const payload = serializePayload(matrix, roleSlug, contentTypeSlugs)
  return JSON.stringify(
    payload
      .map((p) => ({
        k: `${p.contentTypeSlug}:${p.action}`,
        g: p.granted,
        o: p.conditions?.owner ?? null,
      }))
      .sort((a, b) => a.k.localeCompare(b.k)),
  )
}

function countGrantedSummary(role: Role): { label: string; isDefault: boolean } {
  if (role.permissions.length === 0 && role.isSystem) {
    return { label: "Default", isDefault: true }
  }
  const grantedCount = role.permissions.filter((p) => p.granted).length
  return { label: grantedCount === 0 ? "Deny All" : `${grantedCount} izin`, isDefault: false }
}

function CreateRoleDialog({ tenantSlug, onCreated }: { tenantSlug: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({ name: "", slug: "", description: "" })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/member-roles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Terjadi kesalahan. Silakan coba lagi.")
      toast.success(`Peran "${form.name}" dibuat (default tanpa izin — atur di matriks)`)
      setOpen(false)
      setForm({ name: "", slug: "", description: "" })
      onCreated()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal membuat peran")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <Plus className="h-4 w-4" /> Peran Baru
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Buat Peran Anggota</DialogTitle>
          <DialogDescription>
            Peran khusus baru dibuat dengan status aman (tanpa izin) sampai Anda mengaktifkannya di matriks.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4 mt-2">
          <div className="space-y-1">
            <Label htmlFor="role-name">Nama *</Label>
            <Input
              id="role-name"
              placeholder="VIP Member"
              required
              value={form.name}
              onChange={(e) => {
                const name = e.target.value
                const autoSlug = name
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, "-")
                  .replace(/^-|-$/g, "")
                setForm((f) => {
                  const prevAuto = f.name
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, "")
                  return {
                    ...f,
                    name,
                    slug: !f.slug || f.slug === prevAuto ? autoSlug : f.slug,
                  }
                })
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="role-slug">Slug *</Label>
            <Input
              id="role-slug"
              placeholder="vip-member"
              required
              pattern="[a-z0-9-]+"
              value={form.slug}
              onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="role-desc">Deskripsi</Label>
            <Input
              id="role-desc"
              placeholder="Opsional"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Membuat…" : "Buat Peran"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EditRoleDialog({
  tenantSlug,
  role,
  onSaved,
}: {
  tenantSlug: string
  role: Role
  onSaved: (updated: { name: string; description: string | null }) => void
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [name, setName] = useState(role.name)
  const [description, setDescription] = useState(role.description ?? "")

  useEffect(() => {
    if (!open) return
    setName(role.name)
    setDescription(role.description ?? "")
  }, [open, role.name, role.description])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const trimmedName = name.trim()
      const trimmedDesc = description.trim()
      const res = await fetch(`/api/tenant/${tenantSlug}/member-roles/${role.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmedName, description: trimmedDesc }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal memperbarui peran.")
      toast.success(`Peran "${trimmedName}" diperbarui`)
      setOpen(false)
      onSaved({ name: trimmedName, description: trimmedDesc || null })
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal memperbarui peran.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Pencil className="h-3.5 w-3.5" /> Ubah
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ubah Peran Anggota</DialogTitle>
          <DialogDescription>Slug peran ({role.slug}) bersifat tetap agar izin tidak terputus.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4 mt-2">
          <div className="space-y-1">
            <Label htmlFor="edit-role-name">Nama *</Label>
            <Input id="edit-role-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-role-desc">Deskripsi</Label>
            <Input
              id="edit-role-desc"
              placeholder="Opsional"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Menyimpan…" : "Simpan"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PermissionMatrix({
  tenantSlug,
  role,
  contentTypes,
  onSaved,
  onDirtyChange,
}: {
  tenantSlug: string
  role: Role
  contentTypes: ContentType[]
  onSaved: (roleId: string, savedPermissions: RolePermission[]) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const contentTypeSlugs = useMemo(() => contentTypes.map((ct) => ct.slug), [contentTypes])
  const [matrix, setMatrix] = useState<MatrixState>(() => buildInitialMatrix(role))
  const [savedSignature, setSavedSignature] = useState<string>(() =>
    matrixSignature(buildInitialMatrix(role), role.slug, contentTypeSlugs),
  )
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState("")

  useEffect(() => {
    const next = buildInitialMatrix(role)
    setMatrix(next)
    setSavedSignature(matrixSignature(next, role.slug, contentTypeSlugs))
  }, [role, contentTypeSlugs])

  const isSystemDefaultActive = role.isSystem && role.permissions.length === 0
  const currentSignature = useMemo(
    () => matrixSignature(matrix, role.slug, contentTypeSlugs),
    [matrix, role.slug, contentTypeSlugs],
  )
  const dirty = currentSignature !== savedSignature || isSystemDefaultActive

  useEffect(() => {
    onDirtyChange(currentSignature !== savedSignature)
  }, [currentSignature, savedSignature, onDirtyChange])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const specific = contentTypes
      .filter((ct) => !q || ct.name.toLowerCase().includes(q) || ct.slug.toLowerCase().includes(q))
      .map((ct) => ({ slug: ct.slug, label: ct.name }))
    return [{ slug: "*", label: "Semua tipe konten (Wildcard)" }, ...specific]
  }, [contentTypes, search])

  const isPublicRole = role.slug === "public"

  const getEffective = (slug: string, action: Action) => {
    const wild = matrix[`*:${action}`]
    const wildGranted = wild?.granted === true
    if (slug === "*") {
      return {
        allowed: wildGranted,
        inherited: false,
        explicitDeny: false,
        ownerOnly: isOwnerOnly(action, wild?.ownerOnly),
      }
    }
    const cell = matrix[`${slug}:${action}`]
    if (cell?.granted === true) {
      return {
        allowed: true,
        inherited: false,
        explicitDeny: false,
        ownerOnly: isOwnerOnly(action, cell.ownerOnly),
      }
    }
    if (cell?.granted === false && wildGranted) {
      return {
        allowed: false,
        inherited: false,
        explicitDeny: true,
        ownerOnly: true,
      }
    }
    if (wildGranted) {
      return {
        allowed: true,
        inherited: true,
        explicitDeny: false,
        ownerOnly: isOwnerOnly(action, wild?.ownerOnly),
      }
    }
    return { allowed: false, inherited: false, explicitDeny: false, ownerOnly: true }
  }

  const hasPublicWriteRisk = useMemo(() => {
    if (!isPublicRole) return false
    const writeActions: Action[] = ["create", "update", "delete"]
    const slugs = ["*", ...contentTypeSlugs]
    return slugs.some((slug) =>
      writeActions.some((action) => {
        const wildGranted = matrix[`*:${action}`]?.granted === true
        if (slug === "*") return wildGranted
        const cell = matrix[`${slug}:${action}`]
        if (cell?.granted === true) return true
        if (cell?.granted === false) return false
        return wildGranted
      }),
    )
  }, [isPublicRole, matrix, contentTypeSlugs])

  const toggleCell = (slug: string, action: Action) => {
    setMatrix((prev) => {
      const next = { ...prev }
      const key = `${slug}:${action}`
      if (slug === "*") {
        const currentlyOn = prev[key]?.granted === true
        if (currentlyOn) {
          delete next[key]
          // Also clean up explicit deny overrides for this action since wildcard is now off
          for (const ctSlug of contentTypeSlugs) {
            if (next[`${ctSlug}:${action}`]?.granted === false) {
              delete next[`${ctSlug}:${action}`]
            }
          }
        } else {
          next[key] = {
            granted: true,
            ...(OWNERSHIP_ACTIONS.has(action) && !isPublicRole ? { ownerOnly: WRITE_ACTIONS.has(action) } : {}),
          }
        }
        return next
      }

      const wildGranted = prev[`*:${action}`]?.granted === true
      const current = prev[key]
      if (wildGranted) {
        // Under wildcard "*", clicking toggles between inherited-allow and explicit-deny override
        if (current?.granted === false) {
          delete next[key]
        } else {
          next[key] = { granted: false }
        }
      } else {
        if (current?.granted === true) {
          delete next[key]
        } else {
          next[key] = {
            granted: true,
            ...(OWNERSHIP_ACTIONS.has(action) && !isPublicRole ? { ownerOnly: WRITE_ACTIONS.has(action) } : {}),
          }
        }
      }
      return next
    })
  }

  const toggleOwnerScope = (slug: string, action: Action) => {
    setMatrix((prev) => {
      const key = `${slug}:${action}`
      const wild = prev[`*:${action}`]
      const current = prev[key]
      const currentOwnerOnly =
        isOwnerOnly(action, current?.granted === true ? current.ownerOnly : wild?.ownerOnly)
      return {
        ...prev,
        [key]: {
          granted: true,
          ownerOnly: !currentOwnerOnly,
        },
      }
    })
  }

  const toggleRowAll = (slug: string) => {
    const allAllowed = ACTIONS.every((a) => getEffective(slug, a).allowed)
    setMatrix((prev) => {
      const next = { ...prev }
      for (const action of ACTIONS) {
        const key = `${slug}:${action}`
        const wildGranted = prev[`*:${action}`]?.granted === true
        if (slug === "*") {
          if (allAllowed) {
            delete next[key]
            for (const ctSlug of contentTypeSlugs) {
              if (next[`${ctSlug}:${action}`]?.granted === false) {
                delete next[`${ctSlug}:${action}`]
              }
            }
          } else {
            next[key] = {
              granted: true,
              ...(OWNERSHIP_ACTIONS.has(action) && !isPublicRole ? { ownerOnly: WRITE_ACTIONS.has(action) } : {}),
            }
          }
        } else if (allAllowed) {
          if (wildGranted) next[key] = { granted: false }
          else delete next[key]
        } else {
          if (wildGranted) delete next[key]
          else {
            next[key] = {
              granted: true,
              ...(OWNERSHIP_ACTIONS.has(action) && !isPublicRole ? { ownerOnly: WRITE_ACTIONS.has(action) } : {}),
            }
          }
        }
      }
      return next
    })
  }

  const applyPreset = (preset: "read_only" | "contributor" | "deny_all") => {
    if (preset === "deny_all") {
      setMatrix({})
      return
    }
    if (preset === "read_only") {
      setMatrix({
        "*:find": { granted: true },
        "*:findOne": { granted: true },
      })
      return
    }
    // contributor: read all + create + update/delete own entries only
    setMatrix({
      "*:find": { granted: true },
      "*:findOne": { granted: true },
      "*:create": { granted: true },
      "*:update": { granted: true, ownerOnly: true },
      "*:delete": { granted: true, ownerOnly: true },
    })
  }

  const save = async () => {
    setSaving(true)
    try {
      const permissions = serializePayload(matrix, role.slug, contentTypeSlugs)
      const res = await fetch(`/api/tenant/${tenantSlug}/member-roles/${role.id}/permissions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissions }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Terjadi kesalahan. Silakan coba lagi.")

      const persisted: RolePermission[] =
        permissions.length > 0
          ? permissions
          : ACTIONS.map((action) => ({ contentTypeSlug: "*", action, granted: false }))

      setSavedSignature(currentSignature)
      toast.success(`Izin disimpan untuk "${role.name}"`)
      onSaved(role.id, persisted)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Terjadi kesalahan. Silakan coba lagi.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      {isSystemDefaultActive && (
        <div className="flex items-start gap-2.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2.5 text-xs text-blue-700 dark:text-blue-300">
          <Info className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            Peran ini sedang memakai <strong>izin default sistem</strong> (ditampilkan pada centang di bawah). Klik{" "}
            <strong>Simpan Perubahan</strong> untuk menyimpan konfigurasi eksplisit ke database.
          </span>
        </div>
      )}

      {hasPublicWriteRisk && (
        <div className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            <strong>Peringatan Keamanan:</strong> Peran <strong>Public</strong> diberi izin tulis/hapus (Buat, Ubah, atau Hapus). Pengunjung anonim tanpa login dapat mengirim atau memodifikasi konten via public API.
          </span>
        </div>
      )}

      {/* Toolbar: Search + Quick Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari tipe konten…"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground mr-1">Preset:</span>
          <Button type="button" variant="outline" size="sm" onClick={() => applyPreset("read_only")} className="h-7 text-xs">
            Read-Only
          </Button>
          {!isPublicRole && (
            <Button type="button" variant="outline" size="sm" onClick={() => applyPreset("contributor")} className="h-7 text-xs">
              Kontributor (Milik Sendiri)
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => applyPreset("deny_all")}
            className="h-7 text-xs text-destructive hover:text-destructive"
          >
            Cabut Semua
          </Button>
        </div>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="min-w-[200px]">Tipe Konten</TableHead>
              {ACTIONS.map((a) => (
                <TableHead key={a} className="text-center min-w-[96px]">
                  {ACTION_LABELS[a]}
                </TableHead>
              ))}
              <TableHead className="w-16 text-center">Semua</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredRows.map((row) => {
              const allRowAllowed = ACTIONS.every((a) => getEffective(row.slug, a).allowed)
              return (
                <TableRow
                  key={row.slug}
                  className={row.slug === "*" ? "bg-muted/25 font-medium" : "hover:bg-muted/30"}
                >
                  <TableCell className="text-sm">
                    {row.slug === "*" ? (
                      <span className="italic text-foreground">{row.label}</span>
                    ) : (
                      <div className="flex flex-col">
                        <span className="font-medium">{row.label}</span>
                        <span className="text-[11px] text-muted-foreground font-mono">{row.slug}</span>
                      </div>
                    )}
                  </TableCell>
                  {ACTIONS.map((a) => {
                    const eff = getEffective(row.slug, a)
                    const showOwnershipPill = !isPublicRole && OWNERSHIP_ACTIONS.has(a) && eff.allowed
                    return (
                      <TableCell key={a} className="text-center align-top py-2.5">
                        <div className="flex flex-col items-center gap-1">
                          <Checkbox
                            checked={eff.allowed}
                            onCheckedChange={() => toggleCell(row.slug, a)}
                            aria-label={`${row.label} ${ACTION_LABELS[a]}`}
                            className={eff.inherited ? "opacity-70" : undefined}
                          />
                          {eff.inherited && (
                            <span className="text-[10px] text-muted-foreground leading-none">Dari *</span>
                          )}
                          {eff.explicitDeny && (
                            <span className="text-[10px] text-destructive font-medium leading-none">Ditolak</span>
                          )}
                          {showOwnershipPill && (
                            <button
                              type="button"
                              onClick={() => toggleOwnerScope(row.slug, a)}
                              title={
                                !WRITE_ACTIONS.has(a)
                                  ? eff.ownerOnly
                                    ? "Hanya bisa melihat entri yang ia buat sendiri, termasuk yang masih draf. Klik untuk ubah ke Semua Entri."
                                    : "Bisa melihat semua entri yang terbit. Klik untuk batasi ke Milik Sendiri (mis. pendaftaran atau pesanan)."
                                  : eff.ownerOnly
                                  ? "Hanya boleh mengubah/menghapus entri miliknya sendiri. Klik untuk ubah ke Semua Entri."
                                  : "Peringatan: Boleh mengubah/menghapus entri milik siapa saja! Klik untuk batasi ke Milik Sendiri."
                              }
                              className={`text-[10px] px-1.5 py-0.5 rounded border leading-tight transition-colors cursor-pointer ${
                                eff.ownerOnly
                                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20"
                                  : !WRITE_ACTIONS.has(a)
                                  ? "border-border bg-muted/40 text-muted-foreground hover:bg-muted"
                                  : "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400 hover:bg-amber-500/25 font-semibold"
                              }`}
                            >
                              {eff.ownerOnly ? "Milik sendiri" : "Semua entri"}
                            </button>
                          )}
                        </div>
                      </TableCell>
                    )
                  })}
                  <TableCell className="text-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => toggleRowAll(row.slug)}
                      title={allRowAllowed ? "Cabut semua aksi pada baris ini" : "Izinkan semua aksi pada baris ini"}
                      className="h-7 w-7"
                    >
                      <CheckSquare className={`h-3.5 w-3.5 ${allRowAllowed ? "text-primary" : "text-muted-foreground"}`} />
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-[11px] text-muted-foreground">
          {!isPublicRole
            ? "Tip: Ubah & Hapus otomatis dibatasi ke \"Milik sendiri\". Untuk data pribadi seperti pendaftaran atau pesanan, batasi juga Daftar & Baca dengan mengklik labelnya."
            : "Tip: Centang baris \"Semua tipe konten\" lalu hapus centang pada tipe konten tertentu untuk membuat pengecualian (Ditolak)."}
        </p>
        <Button size="sm" onClick={save} disabled={!dirty || saving} className="gap-2 shrink-0">
          <Save className="h-4 w-4" />
          {saving ? "Menyimpan…" : dirty ? "Simpan Perubahan" : "Tersimpan"}
        </Button>
      </div>
    </div>
  )
}

/** Render a string with **bold** spans. */
function withBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      <span key={i}>{part}</span>
    ),
  )
}

export function RolesClient({ tenantSlug, roles: initialRoles, contentTypes }: Props) {
  const router = useRouter()
  const [roles, setRoles] = useState<Role[]>(initialRoles)
  const [selectedId, setSelectedId] = useState<string>(initialRoles[0]?.id ?? "")
  const [pendingRoleSwitch, setPendingRoleSwitch] = useState<string | null>(null)
  const [matrixDirty, setMatrixDirty] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Role | null>(null)
  const isDeletingRef = useRef(false)

  useEffect(() => {
    setRoles(initialRoles)
  }, [initialRoles])

  const selected = roles.find((role) => role.id === selectedId) ?? roles[0]

  const refresh = () => {
    router.refresh()
  }

  const handleSelectRole = (nextId: string) => {
    if (nextId === selected?.id) return
    if (matrixDirty) {
      setPendingRoleSwitch(nextId)
      return
    }
    setSelectedId(nextId)
  }

  const handlePermissionsSaved = (roleId: string, savedPermissions: RolePermission[]) => {
    setRoles((prev) =>
      prev.map((r) =>
        r.id === roleId
          ? {
              ...r,
              permissions: savedPermissions,
              _count: { permissions: savedPermissions.length },
            }
          : r,
      ),
    )
    setMatrixDirty(false)
    router.refresh()
  }

  const handleRoleMetaSaved = (roleId: string, updated: { name: string; description: string | null }) => {
    setRoles((prev) => prev.map((r) => (r.id === roleId ? { ...r, ...updated } : r)))
    router.refresh()
  }

  const deleteRole = async (role: Role) => {
    if (isDeletingRef.current) return
    isDeletingRef.current = true
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/member-roles/${role.id}`, { method: "DELETE" })
      if (res.ok) {
        toast.success("Peran dihapus")
        setRoles((prev) => prev.filter((r) => r.id !== role.id))
        setMatrixDirty(false)
        refresh()
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data.error ?? "Terjadi kesalahan. Silakan coba lagi.")
      }
    } catch {
      toast.error("Gagal menghapus peran karena kesalahan jaringan.")
    } finally {
      isDeletingRef.current = false
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Shield className="h-6 w-6" /> Peran &amp; Perizinan
          </span>
        }
        description="Kontrol akses tiap peran anggota terhadap konten via Public REST API (izin berlaku real-time dengan cache otomatis ter-invalidasi)."
        action={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link
                href={`/dashboard/${tenantSlug}/users-permissions/members`}
                className="gap-2 flex items-center"
              >
                <Users className="h-4 w-4" /> Anggota
              </Link>
            </Button>
            <CreateRoleDialog tenantSlug={tenantSlug} onCreated={refresh} />
          </>
        }
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={`Hapus peran "${pendingDelete?.name ?? ""}"?`}
        description="Peran hanya dapat dihapus jika tidak ada anggota aktif yang menggunakannya. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus peran"
        variant="destructive"
        onConfirm={async () => {
          if (pendingDelete) await deleteRole(pendingDelete)
        }}
      />

      <ConfirmDialog
        open={pendingRoleSwitch !== null}
        onOpenChange={(open) => !open && setPendingRoleSwitch(null)}
        title="Perubahan izin belum disimpan"
        description="Anda memiliki perubahan izin yang belum disimpan pada peran ini. Buang perubahan dan pindah ke peran lain?"
        confirmLabel="Buang & Pindah"
        variant="destructive"
        onConfirm={async () => {
          if (pendingRoleSwitch) {
            setMatrixDirty(false)
            setSelectedId(pendingRoleSwitch)
            setPendingRoleSwitch(null)
          }
        }}
      />

      <PendingMemberChanges tenantSlug={tenantSlug} />

      <div className="grid gap-6 md:grid-cols-[260px_1fr]">
        {/* Role list */}
        <div className="space-y-1.5">
          {roles.map((role) => {
            const grantInfo = countGrantedSummary(role)
            return (
              <button
                key={role.id}
                type="button"
                onClick={() => handleSelectRole(role.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  role.id === selected?.id
                    ? "bg-muted border-foreground/20 shadow-2xs"
                    : "border-transparent hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm truncate">{role.name}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <Badge
                      variant={grantInfo.isDefault ? "secondary" : "outline"}
                      className="text-[10px] px-1.5 py-0 font-normal"
                    >
                      {grantInfo.label}
                    </Badge>
                    {role.isSystem && <Lock className="h-3 w-3 text-muted-foreground" />}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1">
                  <Badge variant="outline" className="text-[10px] font-mono px-1">
                    {role.slug}
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">
                    {role.slug === "public" ? "Pengunjung anonim" : `${role.memberCount} anggota`}
                  </span>
                </div>
              </button>
            )
          })}
        </div>

        {/* Matrix */}
        {selected && (
          <div className="space-y-4 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold flex flex-wrap items-center gap-2">
                  {selected.name}
                  {selected.isSystem && (
                    <Badge variant="secondary" className="text-xs">
                      Sistem
                    </Badge>
                  )}
                  {selected.slug !== "public" && (
                    <Link
                      href={`/dashboard/${tenantSlug}/users-permissions/members?role=${encodeURIComponent(selected.slug)}`}
                      className="text-xs font-normal text-primary hover:underline inline-flex items-center gap-1"
                    >
                      {selected.memberCount} anggota <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </h2>
                {selected.description && (
                  <p className="text-sm text-muted-foreground mt-0.5">{selected.description}</p>
                )}
              </div>
              {!selected.isSystem && (
                <div className="flex items-center gap-1.5">
                  <EditRoleDialog
                    tenantSlug={tenantSlug}
                    role={selected}
                    onSaved={(updated) => handleRoleMetaSaved(selected.id, updated)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive gap-1"
                    onClick={() => setPendingDelete(selected)}
                  >
                    <Trash2 className="h-4 w-4" /> Hapus
                  </Button>
                </div>
              )}
            </div>

            {selected.isSystem && selected.slug === "public" && (
              <p className="text-xs text-muted-foreground bg-muted/40 rounded-md px-3 py-2">
                {withBold("Peran **Public** berlaku untuk permintaan API tanpa autentikasi. Secara default hanya boleh melihat dan membaca konten terbit.")}
              </p>
            )}
            {selected.isSystem && selected.slug === "authenticated" && (
              <p className="text-xs text-muted-foreground bg-muted/40 rounded-md px-3 py-2">
                {withBold("Peran **Authenticated** berlaku untuk anggota yang login melalui Headless Auth tanpa peran khusus lain.")}
              </p>
            )}
            {selected.memberCount > 0 && !selected.isSystem && (
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                Peran ini sedang dipakai oleh {selected.memberCount} anggota. Pindahkan peran mereka di halaman{" "}
                <Link
                  href={`/dashboard/${tenantSlug}/users-permissions/members?role=${encodeURIComponent(selected.slug)}`}
                  className="text-primary hover:underline font-medium"
                >
                  Pengguna Aplikasi
                </Link>{" "}
                sebelum menghapus peran ini.
              </p>
            )}

            <PermissionMatrix
              key={selected.id}
              tenantSlug={tenantSlug}
              role={selected}
              contentTypes={contentTypes}
              onSaved={handlePermissionsSaved}
              onDirtyChange={setMatrixDirty}
            />
          </div>
        )}
      </div>
    </PageContainer>
  )
}
