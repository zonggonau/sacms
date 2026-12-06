"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import dynamic from "next/dynamic"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  ArrowLeft,
  Loader2,
  Plus,
  Pencil,
  Trash2,
  Newspaper,
  ImageIcon,
  Search,
  ExternalLink,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { MediaLibraryDialog } from "@/components/media-library-dialog"
import { useToast } from "@/hooks/use-toast"
import {
  listCmsBlogPostsAction,
  createCmsBlogPostAction,
  updateCmsBlogPostAction,
  deleteCmsBlogPostAction,
} from "@/actions/cms-frontend"

const RichTextEditor = dynamic(
  () => import("@/components/rich-text-editor").then((mod) => mod.RichTextEditor),
  { ssr: false }
)

const CATEGORIES = ["Berita", "Artikel", "Pengumuman"]

interface BlogPost {
  id: string
  status: string
  title?: string
  slug?: string
  content?: string
  category?: string
  cover_image?: string
  excerpt?: string
  author?: string
  is_featured?: boolean
  updatedAt: string | Date
}

const EMPTY_FORM = {
  title: "",
  slug: "",
  content: "",
  category: "Artikel",
  cover_image: "",
  excerpt: "",
  author: "",
  is_featured: false,
}

function slugify(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
}

export default function AdminCmsBlogPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { toast } = useToast()

  const [loading, setLoading] = useState(true)
  const [posts, setPosts] = useState<BlogPost[]>([])
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [categoryFilter, setCategoryFilter] = useState("all")

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [publishOnSave, setPublishOnSave] = useState(false)
  const [saving, setSaving] = useState(false)
  const [mediaOpen, setMediaOpen] = useState(false)
  const [postToDelete, setPostToDelete] = useState<BlogPost | null>(null)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)

  const isAdmin = session?.user?.role === "super_admin"

  useEffect(() => {
    if (status === "unauthenticated") router.push("/auth/login")
  }, [status, router])

  const fetchPosts = useCallback(async () => {
    const res = await listCmsBlogPostsAction()
    if ("error" in res) {
      toast({ variant: "destructive", title: "Gagal", description: res.error })
    } else {
      setPosts((res.posts || []) as BlogPost[])
    }
    setLoading(false)
  }, [toast])

  useEffect(() => {
    if (!isAdmin) {
      if (status === "authenticated") setLoading(false)
      return
    }
    fetchPosts()
  }, [status, isAdmin, fetchPosts])

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return posts.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false
      if (categoryFilter !== "all" && p.category !== categoryFilter) return false
      if (!q) return true
      return (
        (p.title || "").toLowerCase().includes(q) ||
        (p.slug || "").toLowerCase().includes(q) ||
        (p.author || "").toLowerCase().includes(q)
      )
    })
  }, [posts, search, statusFilter, categoryFilter])

  const openCreate = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setPublishOnSave(false)
    setDialogOpen(true)
  }

  const openEdit = (post: BlogPost) => {
    setEditingId(post.id)
    setForm({
      title: post.title || "",
      slug: post.slug || "",
      content: post.content || "",
      category: post.category || "Artikel",
      cover_image: post.cover_image || "",
      excerpt: post.excerpt || "",
      author: post.author || "",
      is_featured: post.is_featured || false,
    })
    setPublishOnSave(post.status === "PUBLISHED")
    setDialogOpen(true)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const nextStatus = publishOnSave ? "PUBLISHED" : "DRAFT"
      const res = editingId
        ? await updateCmsBlogPostAction(editingId, form, nextStatus)
        : await createCmsBlogPostAction(form, nextStatus)

      if ("error" in res && res.error) {
        toast({ variant: "destructive", title: "Gagal Menyimpan", description: res.error })
      } else {
        toast({ title: "Berhasil", description: "Post berhasil disimpan." })
        setDialogOpen(false)
        fetchPosts()
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Terjadi kesalahan jaringan" })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!postToDelete) return
    const res = await deleteCmsBlogPostAction(postToDelete.id)
    if ("error" in res && res.error) {
      toast({ variant: "destructive", title: "Gagal", description: res.error })
    } else {
      toast({ title: "Berhasil", description: "Post dipindahkan ke trash." })
      fetchPosts()
    }
    setPostToDelete(null)
  }

  if (status === "loading" || loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-center text-muted-foreground p-6">
        <p>Akses dibatasi khusus untuk Super Administrator.</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="border-b border-border bg-card px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Button variant="ghost" size="icon" aria-label="Kembali ke CMS Frontend" className="h-8 w-8 rounded-lg shrink-0" asChild>
            <Link href="/admin/cms"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div className="min-w-0">
            <p className="text-sm font-black tracking-tight truncate">Blog ({posts.length})</p>
            <p className="text-[10px] text-muted-foreground truncate">Kelola artikel blog publik SaCMS</p>
          </div>
        </div>
        <Button size="sm" onClick={openCreate} className="h-8 rounded-lg text-[11px] font-bold">
          <Plus className="h-3.5 w-3.5 mr-1.5" /> Post Baru
        </Button>
      </div>

      <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-4">
        {/* Search & Filter Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Cari judul, slug, atau penulis..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9 rounded-xl text-xs bg-muted/20 border-border/80"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full sm:w-[150px] h-9 rounded-xl text-xs border-border/80">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="PUBLISHED">Published</SelectItem>
              <SelectItem value="DRAFT">Draft</SelectItem>
            </SelectContent>
          </Select>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-full sm:w-[160px] h-9 rounded-xl text-xs border-border/80">
              <SelectValue placeholder="Kategori" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Kategori</SelectItem>
              {CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Card className="border border-border/80 shadow-xs overflow-hidden rounded-2xl bg-card">
          <Table className="border-collapse">
            <TableHeader>
              <TableRow className="bg-muted/30 border-b border-border/60 hover:bg-muted/30">
                <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground">Judul</TableHead>
                <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground">Kategori</TableHead>
                <TableHead className="p-4 h-auto text-center text-xs font-bold uppercase tracking-wider text-muted-foreground">Status</TableHead>
                <TableHead className="p-4 h-auto text-left text-xs font-bold uppercase tracking-wider text-muted-foreground">Diperbarui</TableHead>
                <TableHead className="p-4 h-auto text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border/40">
              {filteredPosts.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={5} className="p-12 text-center text-muted-foreground">
                    <Newspaper className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
                    <p className="text-xs font-semibold">
                      {posts.length === 0 ? "Belum ada post blog" : "Tidak ada artikel yang cocok dengan filter"}
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                filteredPosts.map((p) => (
                  <TableRow key={p.id} className="hover:bg-muted/10 transition-colors border-b-0">
                    <TableCell className="p-4 whitespace-normal">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-bold text-foreground">{p.title}</p>
                        {p.is_featured && (
                          <Badge variant="outline" className="text-[9px] font-bold rounded-full border-primary/30 text-primary">
                            Unggulan
                          </Badge>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground font-mono">/blog/{p.slug}</p>
                    </TableCell>
                    <TableCell className="p-4 text-xs text-muted-foreground whitespace-normal">{p.category}</TableCell>
                    <TableCell className="p-4 text-center">
                      {p.status === "PUBLISHED" ? (
                        <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold rounded-full">
                          Published
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] font-bold rounded-full">Draft</Badge>
                      )}
                    </TableCell>
                    <TableCell className="p-4 text-xs text-muted-foreground">
                      {new Date(p.updatedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                    </TableCell>
                    <TableCell className="p-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {p.status === "PUBLISHED" && p.slug && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Buka artikel ${p.title}`}
                            className="h-8 w-8 text-muted-foreground hover:text-primary rounded-lg"
                            asChild
                          >
                            <a href={`/blog/${p.slug}`} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit artikel ${p.title}`}
                          onClick={() => openEdit(p)}
                          className="h-8 w-8 text-muted-foreground hover:text-foreground rounded-lg"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Hapus artikel ${p.title}`}
                          onClick={() => {
                            setPostToDelete(p)
                            setDeleteConfirmOpen(true)
                          }}
                          className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      </div>

      <Dialog open={dialogOpen} onOpenChange={(open) => !saving && setDialogOpen(open)}>
        <DialogContent className="rounded-2xl sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">{editingId ? "Edit Post" : "Post Baru"}</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Perubahan tampil di /blog setelah disimpan.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Judul *</Label>
              <Input
                value={form.title}
                onChange={(e) => {
                  const title = e.target.value
                  setForm((f) => ({ ...f, title, slug: editingId ? f.slug : slugify(title) }))
                }}
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Slug *</Label>
              <Input
                value={form.slug}
                onChange={(e) => setForm((f) => ({ ...f, slug: slugify(e.target.value) }))}
                className="h-9 text-xs rounded-xl font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Kategori</Label>
                <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}>
                  <SelectTrigger className="h-9 text-xs rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c} className="text-xs">{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Cover Image</Label>
                <div className="flex items-center gap-2">
                  <Input
                    value={form.cover_image}
                    onChange={(e) => setForm((f) => ({ ...f, cover_image: e.target.value }))}
                    className="h-9 text-xs rounded-xl font-mono flex-1"
                    placeholder="https://..."
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="Pilih atau unggah cover image"
                    onClick={() => setMediaOpen(true)}
                    className="h-9 text-[11px] font-bold rounded-xl border-border/80 shrink-0"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
            {form.cover_image && (
              <div className="rounded-xl border border-border/60 bg-muted/20 p-2 flex items-center gap-3">
                <img
                  src={form.cover_image}
                  alt="Preview cover"
                  className="h-12 w-20 object-cover rounded-lg border border-border/60"
                />
                <span className="text-[11px] font-mono text-muted-foreground truncate flex-1">{form.cover_image}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Penulis</Label>
                <Input
                  value={form.author}
                  onChange={(e) => setForm((f) => ({ ...f, author: e.target.value }))}
                  className="h-9 text-xs rounded-xl"
                  placeholder="Tim SaCMS"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">Post Unggulan</Label>
                <div className="h-9 flex items-center gap-2 px-3 rounded-xl border border-border/80">
                  <Switch
                    checked={form.is_featured}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, is_featured: v }))}
                  />
                  <span className="text-xs text-muted-foreground">Spotlight di /blog</span>
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Excerpt</Label>
              <Textarea
                value={form.excerpt}
                onChange={(e) => setForm((f) => ({ ...f, excerpt: e.target.value }))}
                className="text-xs rounded-xl min-h-[70px]"
                placeholder="Ringkasan singkat (opsional) — jika kosong, diambil otomatis dari awal konten."
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Isi Konten</Label>
              <RichTextEditor value={form.content} onChange={(v) => setForm((f) => ({ ...f, content: v }))} minHeight={240} />
            </div>
          </div>

          <DialogFooter className="pt-2 flex items-center sm:justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPublishOnSave((p) => !p)}
              className="rounded-xl h-9 text-xs font-bold border-border/80"
            >
              {publishOnSave ? "Status: Published" : "Status: Draft"}
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => setDialogOpen(false)} className="rounded-xl h-9 text-xs">
                Batal
              </Button>
              <Button type="button" onClick={handleSave} disabled={saving} className="rounded-xl h-9 text-xs font-bold">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                Simpan
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MediaLibraryDialog
        open={mediaOpen}
        onOpenChange={setMediaOpen}
        mediaType="image"
        onSelect={(media) => {
          setForm((f) => ({ ...f, cover_image: media.url }))
          setMediaOpen(false)
        }}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Hapus post ini?"
        description={`"${postToDelete?.title}" akan dipindahkan ke trash dan hilang dari /blog.`}
        confirmLabel="Hapus"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </div>
  )
}
