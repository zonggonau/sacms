"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import {
  Rocket,
  Search,
  RefreshCw,
  Trash2,
  Building2,
  ExternalLink,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  Layers,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const

interface VercelProjectItem {
  id: string
  name: string
  framework: string | null
  nodeVersion: string | null
  url: string
  latestDeploymentState: string | null
  latestDeploymentUrl: string | null
  latestDeploymentAt: number | null
  createdAt: number | null
  gitRepo: string | null
  ownership: "tenant" | "template_demo" | "orphan"
  tenant: { id: string; name: string; slug: string } | null
  templateDemo: { id: string; name: string; slug: string } | null
}

function stateBadge(state: string | null) {
  if (!state) {
    return (
      <Badge variant="outline" className="text-[10px] font-bold rounded-full text-muted-foreground border-border/70">
        Belum Deploy
      </Badge>
    )
  }
  const s = state.toUpperCase()
  if (s === "READY") {
    return (
      <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold rounded-full">
        <CheckCircle2 className="h-3 w-3 mr-1" /> Ready
      </Badge>
    )
  }
  if (s === "ERROR" || s === "CANCELED") {
    return (
      <Badge className="bg-destructive/10 text-destructive border-destructive/20 text-[10px] font-bold rounded-full">
        <XCircle className="h-3 w-3 mr-1" /> {s}
      </Badge>
    )
  }
  return (
    <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[10px] font-bold rounded-full">
      <Clock className="h-3 w-3 mr-1" /> {s}
    </Badge>
  )
}

export default function AdminVercelProjectsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()

  const [projects, setProjects] = useState<VercelProjectItem[]>([])
  const [configured, setConfigured] = useState(true)
  const [linkedTenantCount, setLinkedTenantCount] = useState(0)
  const [templateDemoCount, setTemplateDemoCount] = useState(0)
  const [orphanedCount, setOrphanedCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState("")
  const [ownershipFilter, setOwnershipFilter] = useState<string>("all")
  const [deployFilter, setDeployFilter] = useState<string>("all")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(20)

  const [projectToDelete, setProjectToDelete] = useState<VercelProjectItem | null>(null)
  const [confirmText, setConfirmText] = useState("")
  const [isDeleting, setIsDeleting] = useState(false)

  const isAdmin = session?.user?.role === "super_admin"

  useEffect(() => {
    if (status === "unauthenticated") router.push("/auth/login")
  }, [status, router])

  const fetchProjects = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await fetch("/api/admin/vercel-projects", { signal })
        const data = await res.json().catch(() => ({}))
        if (res.ok) {
          setProjects(data.projects || [])
          setConfigured(data.configured !== false)
          setLinkedTenantCount(Number(data.linkedTenantCount || 0))
          setTemplateDemoCount(Number(data.templateDemoCount || 0))
          setOrphanedCount(Number(data.orphanedCount || 0))
        } else {
          toast({
            variant: "destructive",
            title: "Gagal",
            description: data.error || "Gagal memuat daftar project Vercel",
          })
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
        toast({
          variant: "destructive",
          title: "Terjadi Kesalahan",
          description: "Terjadi kesalahan jaringan",
        })
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [toast]
  )

  useEffect(() => {
    if (!isAdmin) {
      if (status === "authenticated") setLoading(false)
      return
    }
    const controller = new AbortController()
    fetchProjects(controller.signal)
    return () => controller.abort()
  }, [isAdmin, status, fetchProjects])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return projects.filter((p) => {
      if (ownershipFilter !== "all" && p.ownership !== ownershipFilter) return false
      if (deployFilter !== "all") {
        const s = (p.latestDeploymentState || "NONE").toUpperCase()
        if (deployFilter === "NONE" && p.latestDeploymentState) return false
        if (deployFilter === "ERROR" && s !== "ERROR" && s !== "CANCELED") return false
        if (deployFilter === "READY" && s !== "READY") return false
        if (deployFilter === "BUILDING" && (s === "READY" || s === "ERROR" || s === "CANCELED" || !p.latestDeploymentState)) {
          return false
        }
      }
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        p.tenant?.name.toLowerCase().includes(q) ||
        p.tenant?.slug.toLowerCase().includes(q) ||
        p.templateDemo?.name.toLowerCase().includes(q) ||
        p.templateDemo?.slug.toLowerCase().includes(q) ||
        p.url.toLowerCase().includes(q)
      )
    })
  }, [projects, search, ownershipFilter, deployFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filtered, currentPage, pageSize]
  )

  const handleSearchChange = (value: string) => {
    setSearch(value)
    setPage(1)
  }

  const handlePageSizeChange = (value: string) => {
    setPageSize(Number(value))
    setPage(1)
  }

  const openDeleteDialog = (project: VercelProjectItem) => {
    setProjectToDelete(project)
    setConfirmText("")
  }

  const handleDelete = async () => {
    if (!projectToDelete || confirmText !== projectToDelete.name) return
    setIsDeleting(true)
    try {
      const res = await fetch(
        `/api/admin/vercel-projects?id=${encodeURIComponent(projectToDelete.id)}&name=${encodeURIComponent(projectToDelete.name)}`,
        { method: "DELETE" }
      )
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        toast({ title: "Berhasil", description: `Project ${projectToDelete.name} dihapus dari Vercel.` })
        setProjectToDelete(null)
        setConfirmText("")
        fetchProjects()
      } else {
        toast({
          variant: "destructive",
          title: "Gagal",
          description: data.error || "Gagal menghapus project",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setIsDeleting(false)
    }
  }

  if (status === "loading") {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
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

  if (loading) {
    return (
      <div className="flex flex-1 min-h-[80vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col w-full">
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">Project Vercel</h1>
                <Badge
                  variant="outline"
                  className="text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary border-primary/20 rounded-full"
                >
                  Hosting
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
                Seluruh project pada akun/team Vercel yang terhubung — dipisahkan antara workspace aktif, demo katalog template, dan orphan.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setRefreshing(true)
                  fetchProjects()
                }}
                disabled={refreshing}
                className="rounded-xl h-9 text-xs font-bold shadow-xs border-border/80"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${refreshing ? "animate-spin" : ""}`} />
                Muat Ulang
              </Button>
            </div>
          </div>

          {!configured && (
            <div className="flex items-start gap-2 p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Vercel Access Token belum dikonfigurasi di Admin &gt; Platform Settings &gt; Mesin AI. Daftar project tidak dapat dimuat.
              </span>
            </div>
          )}

          {/* 4-Card KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="rounded-2xl border border-border/80 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Total Project
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Rocket className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-foreground tracking-tight">{projects.length}</div>
                <p className="text-[11px] text-muted-foreground mt-1">Project terdaftar di akun Vercel</p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-emerald-500/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Workspace Aktif
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Building2 className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight">
                  {linkedTenantCount}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">Hosting frontend milik tenant</p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-primary/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-primary">
                  Demo Katalog
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Layers className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-primary tracking-tight">{templateDemoCount}</div>
                <p className="text-[11px] text-muted-foreground mt-1">Preview live Website Template</p>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border border-amber-500/20 bg-card shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2 p-5">
                <CardTitle className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Orphan Sejati
                </CardTitle>
                <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <AlertTriangle className="h-4 w-4" />
                </div>
              </CardHeader>
              <CardContent className="p-5 pt-0">
                <div className="text-2xl font-black text-amber-600 dark:text-amber-400 tracking-tight">
                  {orphanedCount}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">Tanpa tenant maupun template aktif</p>
              </CardContent>
            </Card>
          </div>

          {/* Search & Filter Controls */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Cari nama project, workspace, template, atau URL..."
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                className="pl-9 h-9 rounded-xl text-xs bg-muted/20 border-border/80"
              />
            </div>

            <Select
              value={ownershipFilter}
              onValueChange={(val) => {
                setOwnershipFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-9 w-full sm:w-[180px] rounded-xl text-xs bg-muted/20 border-border/80">
                <SelectValue placeholder="Kepemilikan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Kepemilikan</SelectItem>
                <SelectItem value="tenant">Workspace Aktif</SelectItem>
                <SelectItem value="template_demo">Demo Katalog</SelectItem>
                <SelectItem value="orphan">Orphan Sejati</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={deployFilter}
              onValueChange={(val) => {
                setDeployFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-9 w-full sm:w-[160px] rounded-xl text-xs bg-muted/20 border-border/80">
                <SelectValue placeholder="Status Deploy" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Deploy</SelectItem>
                <SelectItem value="READY">Ready</SelectItem>
                <SelectItem value="ERROR">Error / Canceled</SelectItem>
                <SelectItem value="BUILDING">Building / Queued</SelectItem>
                <SelectItem value="NONE">Belum Deploy</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <span className="text-xs text-muted-foreground font-medium">Tampilkan</span>
              <Select value={String(pageSize)} onValueChange={handlePageSizeChange}>
                <SelectTrigger className="h-9 w-[72px] rounded-xl text-xs bg-muted/20 border-border/80">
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

          <Card className="border border-border/80 shadow-xs overflow-hidden rounded-2xl bg-card">
            <Table className="border-collapse">
              <TableHeader>
                <TableRow className="bg-muted/30 border-b border-border/60 hover:bg-muted/30">
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[220px]">
                    Project
                  </TableHead>
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[200px]">
                    Kepemilikan
                  </TableHead>
                  <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[120px]">
                    Status Deploy
                  </TableHead>
                  <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[140px]">
                    Dibuat
                  </TableHead>
                  <TableHead className="p-4 h-auto text-right text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-[100px]">
                    Aksi
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border/40">
                {paginated.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="p-12 text-center text-muted-foreground whitespace-normal">
                      <Rocket className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
                      <p className="text-xs font-semibold">
                        {projects.length === 0
                          ? "Tidak ada project di akun Vercel"
                          : "Tidak ada project yang cocok dengan filter"}
                      </p>
                    </TableCell>
                  </TableRow>
                ) : (
                  paginated.map((p) => (
                    <TableRow key={p.id} className="hover:bg-muted/10 transition-colors border-b-0">
                      <TableCell className="p-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                            <Rocket className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-xs text-foreground font-mono truncate">{p.name}</span>
                              {p.url && (
                                <a
                                  href={p.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Buka ${p.name} di tab baru`}
                                  className="text-muted-foreground hover:text-primary transition-colors shrink-0"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                            {p.framework && (
                              <Badge
                                variant="outline"
                                className="text-[9px] font-bold px-1.5 py-0 h-4 border-border/60 text-muted-foreground mt-0.5"
                              >
                                {p.framework}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="p-4 whitespace-normal">
                        {p.tenant ? (
                          <div className="flex items-center gap-2">
                            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <div>
                              <Link
                                href={`/admin/tenants?search=${encodeURIComponent(p.tenant.slug)}`}
                                className="text-xs font-bold text-foreground hover:text-primary transition-colors"
                              >
                                {p.tenant.name}
                              </Link>
                              <p className="text-[10px] text-muted-foreground font-mono">/{p.tenant.slug}</p>
                            </div>
                          </div>
                        ) : p.templateDemo ? (
                          <div className="space-y-0.5">
                            <Badge className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold rounded-full">
                              <Layers className="h-3 w-3 mr-1" /> Demo Katalog
                            </Badge>
                            <p className="text-[10px] text-muted-foreground font-mono">
                              {p.templateDemo.name} (/{p.templateDemo.slug})
                            </p>
                          </div>
                        ) : (
                          <Badge className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[10px] font-bold rounded-full">
                            <AlertTriangle className="h-3 w-3 mr-1" /> Orphan Sejati
                          </Badge>
                        )}
                      </TableCell>

                      <TableCell className="p-4 text-center">{stateBadge(p.latestDeploymentState)}</TableCell>

                      <TableCell className="p-4 text-xs text-muted-foreground">
                        {p.createdAt
                          ? new Date(p.createdAt).toLocaleDateString("id-ID", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })
                          : "-"}
                      </TableCell>

                      <TableCell className="p-4 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Hapus project Vercel ${p.name}`}
                          onClick={() => openDeleteDialog(p)}
                          className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>

          {filtered.length > 0 && (
            <div className="flex items-center justify-between pt-2">
              <div className="text-xs text-muted-foreground">
                Menampilkan <span className="font-bold text-foreground">{paginated.length}</span> dari{" "}
                <span className="font-bold text-foreground">{filtered.length}</span> project &bull; Halaman{" "}
                <span className="font-bold text-foreground">{currentPage}</span> dari{" "}
                <span className="font-bold text-foreground">{totalPages}</span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Halaman sebelumnya"
                  className="h-8 w-8 rounded-lg"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Halaman berikutnya"
                  className="h-8 w-8 rounded-lg"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Permanent Delete Confirmation — requires manual typing of exact project name */}
      <Dialog
        open={!!projectToDelete}
        onOpenChange={(open) => {
          if (!open && !isDeleting) {
            setProjectToDelete(null)
            setConfirmText("")
          }
        }}
      >
        <DialogContent className="rounded-2xl border border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive flex items-center gap-2">
              <Trash2 className="h-4 w-4" /> Hapus Project Vercel?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Project <strong className="text-foreground font-bold font-mono">{projectToDelete?.name}</strong>
              {projectToDelete?.tenant ? (
                <>
                  {" "}
                  milik workspace <strong className="text-foreground font-bold">{projectToDelete.tenant.name}</strong>
                </>
              ) : projectToDelete?.templateDemo ? (
                <>
                  {" "}
                  (<strong>Demo Live Katalog Template: {projectToDelete.templateDemo.name}</strong>)
                </>
              ) : null}{" "}
              beserta seluruh riwayat deployment-nya akan dihapus permanen di Vercel. Tidak bisa dibatalkan.
              {projectToDelete?.tenant && " Website workspace tersebut akan offline sampai di-deploy ulang."}
              {projectToDelete?.templateDemo && " Pratinjau demo katalog akan offline sampai di-redeploy."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="p-3 bg-destructive/10 rounded-xl border border-destructive/20 text-xs">
              <p className="font-semibold text-destructive">Ketik nama project persis secara manual untuk konfirmasi:</p>
              <p className="font-mono font-bold mt-1 text-foreground select-all">{projectToDelete?.name}</p>
            </div>
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              disabled={isDeleting}
              placeholder="Ketik nama project persis di sini"
              className="h-9 text-xs rounded-xl font-mono"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => {
                setProjectToDelete(null)
                setConfirmText("")
              }}
              className="rounded-xl h-9 text-xs"
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isDeleting || confirmText !== projectToDelete?.name}
              onClick={handleDelete}
              className="rounded-xl h-9 text-xs font-bold"
            >
              {isDeleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : (
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
              )}
              {isDeleting ? "Menghapus..." : "Hapus Permanen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
