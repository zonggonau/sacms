"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Shield, Plus, Users, Lock, Save, Trash2, Pencil } from "lucide-react"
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

const ACTIONS = ["find", "findOne", "create", "update", "delete"] as const
type Action = (typeof ACTIONS)[number]


interface RolePermission {
  contentTypeSlug: string
  action: Action
  granted: boolean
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

/** Build a { "slug:action": boolean } lookup from a role's stored permissions. */
function toMatrix(permissions: RolePermission[]): Record<string, boolean> {
  const m: Record<string, boolean> = {}
  for (const p of permissions) m[`${p.contentTypeSlug}:${p.action}`] = p.granted
  return m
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
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Terjadi kesalahan. Silakan coba lagi.")
      toast.success(`Peran "${form.name}" dibuat`)
      setOpen(false)
      setForm({ name: "", slug: "", description: "" })
      onCreated()
    } catch (err: any) {
      toast.error(err.message)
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
          <DialogDescription>Peran khusus dengan izin konten sendiri.</DialogDescription>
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
                const autoSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
                setForm((f) => {
                  const prevAuto = f.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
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
  onSaved: () => void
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
      const res = await fetch(`/api/tenant/${tenantSlug}/member-roles/${role.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description: description.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal memperbarui peran.")
      toast.success(`Peran "${name.trim()}" diperbarui`)
      setOpen(false)
      onSaved()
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

function normalizeGrantedKeys(matrix: Record<string, boolean>): string {
  return JSON.stringify(
    Object.entries(matrix)
      .filter(([, granted]) => granted)
      .map(([key]) => key)
      .sort(),
  )
}

function PermissionMatrix({
  tenantSlug,
  role,
  contentTypes,
  onSaved,
}: {
  tenantSlug: string
  role: Role
  contentTypes: ContentType[]
  onSaved?: () => void
}) {
  const ACTION_LABELS: Record<Action, string> = {
    find: "Daftar",
    findOne: "Baca",
    create: "Buat",
    update: "Ubah",
    delete: "Hapus",
  }
  const [matrix, setMatrix] = useState<Record<string, boolean>>(() => toMatrix(role.permissions))
  const [savedSignature, setSavedSignature] = useState<string>(() => normalizeGrantedKeys(toMatrix(role.permissions)))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const next = toMatrix(role.permissions)
    setMatrix(next)
    setSavedSignature(normalizeGrantedKeys(next))
  }, [role.id, role.permissions])

  const currentSignature = useMemo(() => normalizeGrantedKeys(matrix), [matrix])
  const dirty = currentSignature !== savedSignature

  const rows: { slug: string; label: string }[] = [
    { slug: "*", label: "Semua tipe konten" },
    ...contentTypes.map((ct) => ({ slug: ct.slug, label: ct.name })),
  ]

  const toggle = (slug: string, action: Action) => {
    setMatrix((m) => ({ ...m, [`${slug}:${action}`]: !m[`${slug}:${action}`] }))
  }

  const save = async () => {
    setSaving(true)
    try {
      const permissions = Object.entries(matrix)
        .filter(([, granted]) => granted)
        .map(([key]) => {
          const [contentTypeSlug, action] = key.split(":")
          return { contentTypeSlug, action, granted: true }
        })
      const res = await fetch(`/api/tenant/${tenantSlug}/member-roles/${role.id}/permissions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissions }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Terjadi kesalahan. Silakan coba lagi.")
      setSavedSignature(currentSignature)
      toast.success(`Izin disimpan untuk "${role.name}"`)
      onSaved?.()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Terjadi kesalahan. Silakan coba lagi.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="min-w-[180px]">Tipe Konten</TableHead>
              {ACTIONS.map((a) => (
                <TableHead key={a} className="text-center">
                  {ACTION_LABELS[a]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.slug} className="hover:bg-muted/30">
                <TableCell className="font-medium text-sm">
                  {row.slug === "*" ? (
                    <span className="italic text-muted-foreground">{row.label}</span>
                  ) : (
                    row.label
                  )}
                  {row.slug !== "*" && (
                    <span className="ml-2 text-xs text-muted-foreground font-mono">{row.slug}</span>
                  )}
                </TableCell>
                {ACTIONS.map((a) => (
                  <TableCell key={a} className="text-center">
                    <Checkbox
                      checked={!!matrix[`${row.slug}:${a}`]}
                      onCheckedChange={() => toggle(row.slug, a)}
                      aria-label={`${row.label} ${ACTION_LABELS[a]}`}
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={save} disabled={!dirty || saving} className="gap-2">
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

export function RolesClient({ tenantSlug, roles, contentTypes }: Props) {
  const router = useRouter()
  const [selectedId, setSelectedId] = useState<string>(roles[0]?.id ?? "")
  const selected = roles.find((role) => role.id === selectedId) ?? roles[0]
  const [pendingDelete, setPendingDelete] = useState<Role | null>(null)
  const isDeletingRef = useRef(false)

  const refresh = () => {
    router.refresh()
  }

  const deleteRole = async (role: Role) => {
    if (isDeletingRef.current) return
    isDeletingRef.current = true
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/member-roles/${role.id}`, { method: "DELETE" })
      if (res.ok) {
        toast.success("Peran dihapus")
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
            <Shield className="h-6 w-6" /> Peran & Perizinan
          </span>
        }
        description="Kontrol akses tiap peran anggota terhadap konten via public API."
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
        onConfirm={async () => { if (pendingDelete) await deleteRole(pendingDelete) }}
      />

      <div className="grid gap-6 md:grid-cols-[240px_1fr]">
        {/* Role list */}
        <div className="space-y-1">
          {roles.map((role) => (
            <button
              key={role.id}
              onClick={() => setSelectedId(role.id)}
              className={`w-full text-left px-3 py-2 rounded-md border transition-colors ${
                role.id === selected?.id
                  ? "bg-muted border-foreground/20"
                  : "border-transparent hover:bg-muted/50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-sm truncate">{role.name}</span>
                {role.isSystem && <Lock className="h-3 w-3 text-muted-foreground shrink-0" />}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <Badge variant="outline" className="text-[10px] font-mono px-1">
                  {role.slug}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {`${role.memberCount} anggota`}
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Matrix */}
        {selected && (
          <div className="space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  {selected.name}
                  {selected.isSystem && (
                    <Badge variant="secondary" className="text-xs">
                      Sistem
                    </Badge>
                  )}
                </h2>
                {selected.description && (
                  <p className="text-sm text-muted-foreground mt-0.5">{selected.description}</p>
                )}
              </div>
              {!selected.isSystem && (
                <div className="flex items-center gap-1.5">
                  <EditRoleDialog tenantSlug={tenantSlug} role={selected} onSaved={refresh} />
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
                {withBold("Peran **Authenticated** berlaku untuk anggota yang login tanpa peran yang lebih spesifik.")}
              </p>
            )}

            <PermissionMatrix
              key={selected.id}
              tenantSlug={tenantSlug}
              role={selected}
              contentTypes={contentTypes}
            />
          </div>
        )}
      </div>
    </PageContainer>
  )
}
