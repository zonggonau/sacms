"use client"

import React, { useCallback, useEffect, useMemo, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Loader2,
  Shield,
  Key,
  Plus,
  Lock,
  Info,
  RefreshCw,
  MoreVertical,
  Edit,
  Trash2,
  Building2,
  Users,
  CreditCard,
  Settings,
  ShieldCheck,
  Crown,
  UserCheck,
  Headphones,
  Search,
  X,
} from "lucide-react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { SYSTEM_PLATFORM_PERMISSION_NAMES } from "@/lib/rbac/platform-permissions"

interface Permission {
  id: string
  name: string
  displayName: string
  description: string | null
  category: string
}

interface Role {
  id: string
  displayName: string
  access: string
  isLocked?: boolean
  permissions: Array<{ id: string; name: string }>
}

const CATEGORY_CONFIG: Record<string, { label: string; icon: React.ElementType }> = {
  workspaces: { label: "Workspaces & Tenants", icon: Building2 },
  users: { label: "Pengguna & Akun Platform", icon: Users },
  billing: { label: "Billing & Langganan", icon: CreditCard },
  support: { label: "Support & Helpdesk CS", icon: Headphones },
  system: { label: "Sistem & Infrastruktur", icon: Settings },
  security: { label: "Keamanan & Lisensi", icon: ShieldCheck },
}

export function RbacMatrixView() {
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [permissions, setPermissions] = useState<Permission[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [savingAssignments, setSavingAssignments] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")

  // New/Edit Permission Dialog State
  const [isPermOpen, setIsPermOpen] = useState(false)
  const [isEditPermOpen, setIsEditPermOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [newPerm, setNewPerm] = useState({
    name: "",
    displayName: "",
    category: "workspaces",
    description: "",
  })
  const [editingPerm, setEditingPerm] = useState<Permission | null>(null)

  const fetchData = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/rbac/roles")
      if (!response.ok) throw new Error("Gagal memuat peran platform")
      const data = await response.json().catch(() => ({}))
      setPermissions(data.permissions ?? [])
      setRoles(data.roles ?? [])
      setLoadError(false)
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void fetchData()
  }, [fetchData])

  const filteredPermissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return permissions
    return permissions.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.displayName.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    )
  }, [permissions, searchQuery])

  const categories = useMemo(
    () => Array.from(new Set(filteredPermissions.map((p) => p.category))),
    [filteredPermissions],
  )

  const saveAssignments = async (roleId: string, permissionIds: string[], granted: boolean) => {
    if (roleId === "super_admin" || permissionIds.length === 0) return
    setSavingAssignments(true)
    try {
      const response = await fetch("/api/admin/rbac/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId, permissionIds, granted }),
      })
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.message || result?.error || "Gagal memperbarui pemetaan")
      }
      await fetchData()
      toast({ title: "Pemetaan disimpan" })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Gagal menyimpan",
        description: error instanceof Error ? error.message : "Coba lagi.",
      })
    } finally {
      setSavingAssignments(false)
    }
  }

  const handleCreatePermission = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)
    try {
      const res = await fetch("/api/admin/rbac/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newPerm),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        toast({ title: "Berhasil", description: "Kapabilitas izin baru berhasil ditambahkan." })
        setIsPermOpen(false)
        fetchData()
        setNewPerm({ name: "", displayName: "", category: "workspaces", description: "" })
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal menambahkan izin" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleUpdatePermission = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingPerm) return
    setIsSubmitting(true)
    try {
      const res = await fetch(`/api/admin/rbac/permissions/${editingPerm.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editingPerm.name,
          displayName: editingPerm.displayName,
          description: editingPerm.description,
          category: editingPerm.category,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        toast({ title: "Berhasil", description: "Izin berhasil diperbarui." })
        setIsEditPermOpen(false)
        fetchData()
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal memperbarui izin" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDeletePermission = async (perm: Permission) => {
    if (SYSTEM_PLATFORM_PERMISSION_NAMES.has(perm.name)) {
      toast({
        variant: "destructive",
        title: "Izin Terkunci",
        description: `Izin bawaan sistem "${perm.name}" tidak dapat dihapus.`,
      })
      return
    }
    if (
      !(await confirm({
        title: `Hapus izin "${perm.displayName}"?`,
        description: "Izin kustom ini akan dicabut dari seluruh peran di katalog.",
        confirmLabel: "Hapus izin",
        variant: "destructive",
      }))
    ) {
      return
    }
    try {
      const res = await fetch(`/api/admin/rbac/permissions/${perm.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        toast({ title: "Dihapus", description: "Izin telah berhasil dihapus." })
        fetchData()
      } else {
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Gagal menghapus izin" })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menghubungi server" })
    }
  }

  if (loading) {
    return (
      <div className="min-h-[400px] flex items-center justify-center flex-col w-full">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-xs text-muted-foreground mt-2">Memuat matriks perizinan RBAC...</p>
      </div>
    )
  }

  if (loadError) {
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-border p-4 text-sm">
        <p>Gagal memuat peran platform.</p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setRefreshing(true)
            void fetchData()
          }}
          disabled={refreshing}
        >
          Coba lagi
        </Button>
      </div>
    )
  }

  const editingIsSystem = editingPerm ? SYSTEM_PLATFORM_PERMISSION_NAMES.has(editingPerm.name) : false

  return (
    <div className="space-y-6">
      {confirmDialog}
      <section aria-label="Akses platform yang berlaku" className="space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-foreground">Kebijakan Akses Server Aktif</h2>
          <Badge variant="outline" className="text-[10px] font-bold bg-primary/10 text-primary border-primary/25 rounded-full">
            Ditegakkan di Server
          </Badge>
        </div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {roles.map((role) => (
            <div key={role.id} className="rounded-xl border border-border bg-card p-4">
              <dt className="flex items-center justify-between gap-2 text-xs font-bold text-foreground">
                <span>{role.displayName}</span>
                <code className="text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{role.id}</code>
              </dt>
              <dd className="mt-1.5 text-xs text-muted-foreground leading-relaxed">{role.access}</dd>
            </div>
          ))}
        </dl>
        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>
            <strong className="text-foreground">Catatan arsitektur:</strong> Batas akses panel Admin di atas ditegakkan langsung oleh guard peran di server (<code className="font-mono text-[11px]">withAdminAuth</code>). Tabel di bawah menyimpan <strong>katalog pemetaan kapabilitas</strong> lintas peran platform, sedangkan peran tim di dalam masing-masing workspace dikelola terpisah di menu <em>Team Members</em> workspace terkait.
          </p>
        </div>
      </section>

      <Tabs defaultValue="matrix" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <TabsList className="bg-muted/40 border border-border/80 p-1 rounded-2xl">
            <TabsTrigger value="matrix" className="rounded-xl font-bold text-xs px-4 py-1.5">
              Pemetaan Katalog
            </TabsTrigger>
            <TabsTrigger value="permissions" className="rounded-xl font-bold text-xs px-4 py-1.5">
              Definisi Kapabilitas ({permissions.length})
            </TabsTrigger>
          </TabsList>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Cari izin..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-7 h-8 rounded-xl text-xs bg-card border-border/80"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Hapus pencarian izin"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRefreshing(true)
                fetchData()
              }}
              disabled={refreshing}
              className="rounded-xl h-8 text-xs font-bold shadow-xs border-border/80"
            >
              <RefreshCw className={`h-3 w-3 mr-1.5 ${refreshing ? "animate-spin" : ""}`} /> Muat Ulang
            </Button>

            <Dialog open={isPermOpen} onOpenChange={setIsPermOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="font-bold text-xs h-8 rounded-xl shadow-xs">
                  <Plus className="mr-1.5 h-3 w-3" /> Tambah Izin Baru
                </Button>
              </DialogTrigger>
              <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[480px]">
                <DialogHeader>
                  <DialogTitle className="text-base font-bold">Tambah Kapabilitas Platform</DialogTitle>
                  <DialogDescription className="text-xs">
                    Buat izin tingkat platform baru yang dapat diterapkan ke peran.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleCreatePermission} className="space-y-3 py-2">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="perm-name" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Kode Slug
                      </Label>
                      <Input
                        id="perm-name"
                        placeholder="workspaces.export"
                        value={newPerm.name}
                        onChange={(e) => setNewPerm({ ...newPerm, name: e.target.value.toLowerCase() })}
                        required
                        className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="perm-display" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Nama Tampilan
                      </Label>
                      <Input
                        id="perm-display"
                        placeholder="Ekspor Workspace"
                        value={newPerm.displayName}
                        onChange={(e) => setNewPerm({ ...newPerm, displayName: e.target.value })}
                        required
                        className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="perm-cat" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Kategori
                    </Label>
                    <Select value={newPerm.category} onValueChange={(v) => setNewPerm({ ...newPerm, category: v })}>
                      <SelectTrigger id="perm-cat" className="h-9 rounded-xl text-xs bg-muted/20 border-border/80">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl border-border bg-card">
                        <SelectItem value="workspaces" className="text-xs rounded-lg">Workspaces &amp; Tenants</SelectItem>
                        <SelectItem value="users" className="text-xs rounded-lg">Pengguna &amp; Akun Platform</SelectItem>
                        <SelectItem value="billing" className="text-xs rounded-lg">Billing &amp; Langganan</SelectItem>
                        <SelectItem value="support" className="text-xs rounded-lg">Support &amp; Helpdesk CS</SelectItem>
                        <SelectItem value="system" className="text-xs rounded-lg">Sistem &amp; Infrastruktur</SelectItem>
                        <SelectItem value="security" className="text-xs rounded-lg">Keamanan &amp; Lisensi</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="perm-desc" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Deskripsi
                    </Label>
                    <Textarea
                      id="perm-desc"
                      placeholder="Penjelasan aksi atau hak yang diizinkan..."
                      value={newPerm.description}
                      onChange={(e) => setNewPerm({ ...newPerm, description: e.target.value })}
                      className="rounded-xl text-xs bg-muted/20 border-border/80"
                      rows={2}
                    />
                  </div>
                  <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
                    <Button type="button" variant="outline" onClick={() => setIsPermOpen(false)} disabled={isSubmitting} className="rounded-xl text-xs font-bold h-9">
                      Batal
                    </Button>
                    <Button type="submit" disabled={isSubmitting} className="font-bold text-xs h-9 rounded-xl shadow-xs">
                      {isSubmitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                      Simpan Izin
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <TabsContent value="matrix">
          <Card className="border border-border/80 shadow-xs overflow-x-auto rounded-2xl bg-card">
            <Table className="border-collapse">
              <TableHeader>
                <TableRow className="bg-muted/30 border-b border-border/60 hover:bg-muted/30">
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[260px]">
                    Kapabilitas Platform
                  </TableHead>
                  {roles.map((role) => (
                    <TableHead
                      key={role.id}
                      className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[140px]"
                    >
                      <div className="flex items-center justify-center gap-1.5">
                        {role.id === "super_admin" ? (
                          <Crown className="w-3.5 h-3.5 text-primary" />
                        ) : (
                          <UserCheck className="w-3.5 h-3.5 text-muted-foreground" />
                        )}
                        <span>{role.displayName}</span>
                      </div>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody className="bg-card">
                {categories.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={roles.length + 1} className="py-12 text-center text-xs text-muted-foreground">
                      Tidak ada izin yang sesuai pencarian.
                    </TableCell>
                  </TableRow>
                ) : (
                  categories.map((cat) => {
                    const catConfig = CATEGORY_CONFIG[cat] || { label: cat.toUpperCase(), icon: Shield }
                    const CatIcon = catConfig.icon
                    const catPerms = filteredPermissions.filter((p) => p.category === cat)

                    return (
                      <React.Fragment key={cat}>
                        <TableRow className="bg-muted/20 border-t border-b border-border/60 hover:bg-muted/20">
                          <TableCell className="px-4 py-2.5 text-xs font-bold text-foreground">
                            <div className="flex items-center gap-2">
                              <span className="p-1 rounded-lg border border-border bg-card text-primary">
                                <CatIcon className="w-3.5 h-3.5" />
                              </span>
                              <span className="font-bold uppercase tracking-wider text-[11px] text-foreground">
                                {catConfig.label}
                              </span>
                            </div>
                          </TableCell>
                          {roles.map((role) => {
                            const rolePermsInCat = role.permissions.filter((rp) => catPerms.some((p) => p.id === rp.id))
                            const allGranted = catPerms.length > 0 && rolePermsInCat.length === catPerms.length
                            const isSuperAdmin = role.id === "super_admin"

                            return (
                              <TableCell key={`toggle-${role.id}-${cat}`} className="px-4 py-2 text-center">
                                {!isSuperAdmin ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 text-[10px] uppercase font-bold text-muted-foreground hover:text-foreground rounded-lg"
                                    disabled={savingAssignments}
                                    onClick={() => saveAssignments(role.id, catPerms.map((p) => p.id), !allGranted)}
                                  >
                                    {allGranted ? "Lepas Semua" : "Pilih Semua"}
                                  </Button>
                                ) : (
                                  <span className="text-[10px] font-bold text-primary uppercase tracking-wider">
                                    Semua Diberikan
                                  </span>
                                )}
                              </TableCell>
                            )
                          })}
                        </TableRow>

                        {catPerms.map((perm) => (
                          <TableRow key={perm.id} className="border-b border-border/40 hover:bg-muted/10 transition-colors">
                            <TableCell className="p-3.5 pl-6 whitespace-normal">
                              <div className="flex flex-col">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-bold text-foreground">{perm.displayName}</span>
                                  {SYSTEM_PLATFORM_PERMISSION_NAMES.has(perm.name) && (
                                    <Badge variant="secondary" className="text-[9px] h-4 px-1.5 rounded-full">
                                      Sistem
                                    </Badge>
                                  )}
                                </div>
                                <span className="text-[10px] font-mono text-muted-foreground">{perm.name}</span>
                                {perm.description && (
                                  <span className="text-[11px] text-muted-foreground/80 mt-0.5">{perm.description}</span>
                                )}
                              </div>
                            </TableCell>
                            {roles.map((role) => {
                              const hasIt = role.permissions.some((rp) => rp.id === perm.id)
                              const isSuperAdmin = role.id === "super_admin"

                              return (
                                <TableCell key={`${role.id}-${perm.id}`} className="p-3.5 text-center">
                                  <div className="flex justify-center">
                                    {isSuperAdmin ? (
                                      <TooltipProvider>
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <div className="h-6 w-6 rounded-lg bg-primary/10 border border-primary/25 flex items-center justify-center cursor-not-allowed">
                                              <Lock className="h-3 w-3 text-primary" />
                                            </div>
                                          </TooltipTrigger>
                                          <TooltipContent className="rounded-xl text-xs">
                                            <p>Super Admin selalu memiliki akses penuh</p>
                                          </TooltipContent>
                                        </Tooltip>
                                      </TooltipProvider>
                                    ) : (
                                      <Checkbox
                                        checked={hasIt}
                                        disabled={savingAssignments}
                                        aria-label={`${role.displayName} — ${perm.displayName}`}
                                        onCheckedChange={() => saveAssignments(role.id, [perm.id], !hasIt)}
                                        className="rounded-md h-4 w-4"
                                      />
                                    )}
                                  </div>
                                </TableCell>
                              )
                            })}
                          </TableRow>
                        ))}
                      </React.Fragment>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="permissions">
          <div className="grid gap-3">
            {filteredPermissions.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card py-12 text-center text-xs text-muted-foreground">
                Tidak ada izin yang sesuai pencarian.
              </div>
            ) : (
              filteredPermissions.map((permission) => {
                const catConfig = CATEGORY_CONFIG[permission.category] || { label: permission.category, icon: Key }
                const CatIcon = catConfig.icon
                const isSystem = SYSTEM_PLATFORM_PERMISSION_NAMES.has(permission.name)

                return (
                  <Card key={permission.id} className="rounded-2xl border border-border/80 hover:border-primary/40 transition-colors shadow-xs bg-card">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl flex items-center justify-center border border-border bg-muted/40 text-primary shrink-0">
                            <CatIcon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-bold text-xs text-foreground">{permission.displayName}</h3>
                              <Badge variant="outline" className="text-[9px] font-bold uppercase tracking-tight rounded-full">
                                {catConfig.label}
                              </Badge>
                              {isSystem && (
                                <Badge variant="secondary" className="text-[9px] font-bold rounded-full gap-1">
                                  <Lock className="h-2.5 w-2.5" /> Sistem
                                </Badge>
                              )}
                            </div>
                            <p className="text-[10px] text-muted-foreground font-mono mt-0.5">{permission.name}</p>
                            {permission.description && (
                              <p className="text-xs text-muted-foreground mt-0.5 max-w-xl">{permission.description}</p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg hover:bg-muted" aria-label={`Aksi izin ${permission.displayName}`}>
                                <MoreVertical className="h-3.5 w-3.5" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44 rounded-xl border-border bg-card">
                              <DropdownMenuItem
                                className="cursor-pointer text-xs rounded-lg"
                                onClick={() => {
                                  setEditingPerm(permission)
                                  setIsEditPermOpen(true)
                                }}
                              >
                                <Edit className="h-3.5 w-3.5 mr-2" /> Edit Izin
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive cursor-pointer text-xs rounded-lg"
                                disabled={isSystem}
                                onClick={() => handleDeletePermission(permission)}
                              >
                                <Trash2 className="h-3.5 w-3.5 mr-2" />
                                {isSystem ? "Terkunci (Sistem)" : "Hapus Izin"}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )
              })
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Edit Permission Dialog */}
      <Dialog open={isEditPermOpen} onOpenChange={(open) => { if (!isSubmitting) setIsEditPermOpen(open) }}>
        <DialogContent className="rounded-2xl border-border/80 shadow-xl bg-card sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Edit Kapabilitas Platform</DialogTitle>
            <DialogDescription className="text-xs">
              Perbarui rincian izin untuk <code className="font-mono">{editingPerm?.name}</code>.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUpdatePermission} className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="edit-perm-name" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Kode Slug {editingIsSystem && "(Terkunci)"}
                </Label>
                <Input
                  id="edit-perm-name"
                  value={editingPerm?.name || ""}
                  onChange={(e) => editingPerm && setEditingPerm({ ...editingPerm, name: e.target.value.toLowerCase() })}
                  required
                  disabled={editingIsSystem || isSubmitting}
                  className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="edit-perm-display" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Nama Tampilan
                </Label>
                <Input
                  id="edit-perm-display"
                  value={editingPerm?.displayName || ""}
                  onChange={(e) => editingPerm && setEditingPerm({ ...editingPerm, displayName: e.target.value })}
                  required
                  disabled={isSubmitting}
                  className="h-9 rounded-xl text-xs bg-muted/20 border-border/80"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-perm-cat" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Kategori
              </Label>
              <Select
                value={editingPerm?.category || "workspaces"}
                onValueChange={(v) => editingPerm && setEditingPerm({ ...editingPerm, category: v })}
                disabled={isSubmitting}
              >
                <SelectTrigger id="edit-perm-cat" className="h-9 rounded-xl text-xs bg-muted/20 border-border/80">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-border bg-card">
                  <SelectItem value="workspaces" className="text-xs rounded-lg">Workspaces &amp; Tenants</SelectItem>
                  <SelectItem value="users" className="text-xs rounded-lg">Pengguna &amp; Akun Platform</SelectItem>
                  <SelectItem value="billing" className="text-xs rounded-lg">Billing &amp; Langganan</SelectItem>
                  <SelectItem value="support" className="text-xs rounded-lg">Support &amp; Helpdesk CS</SelectItem>
                  <SelectItem value="system" className="text-xs rounded-lg">Sistem &amp; Infrastruktur</SelectItem>
                  <SelectItem value="security" className="text-xs rounded-lg">Keamanan &amp; Lisensi</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-perm-desc" className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Deskripsi
              </Label>
              <Textarea
                id="edit-perm-desc"
                value={editingPerm?.description || ""}
                onChange={(e) => editingPerm && setEditingPerm({ ...editingPerm, description: e.target.value })}
                disabled={isSubmitting}
                className="rounded-xl text-xs bg-muted/20 border-border/80"
                rows={2}
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/60">
              <Button type="button" variant="outline" onClick={() => setIsEditPermOpen(false)} disabled={isSubmitting} className="rounded-xl text-xs font-bold h-9">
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
    </div>
  )
}
