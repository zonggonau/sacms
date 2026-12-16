"use client"

import { useCallback, useState, useEffect, useMemo, useRef } from "react"
import { useRouter, useParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Loader2,
  Upload,
  Image as ImageIcon,
  File,
  Film,
  Music,
  Trash2,
  Download,
  Check,
  Grid,
  List,
  Search,
  Save,
  AlertTriangle,
  Server,
  Eye,
  Folder,
  FolderPlus,
  Sparkles,
  Copy,
  X,
} from "lucide-react"
import Link from "next/link"
import { Checkbox } from "@/components/ui/checkbox"
import { useToast } from "@/hooks/use-toast"
import { copyToClipboard } from "@/lib/clipboard"
import { cn } from "@/lib/utils"
import { isWorkspaceAdmin } from "@/lib/rbac/staff"
import { isPlatformStaff } from "@/lib/platform-roles"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export interface MediaFile {
  id: string
  name: string
  originalName: string
  mimeType: string
  size: number
  url: string
  thumbnailUrl?: string
  alt?: string
  caption?: string
  folderId?: string | null
  width?: number
  height?: number
  createdAt: string
}

interface MediaFolderItem {
  id: string
  name: string
  parentId: string | null
  count: number
}

interface MediaLibraryViewProps {
  tenantSlug?: string
  title?: string
  description?: string
}

export function MediaLibraryView({ 
  tenantSlug: propTenantSlug,
  title = "Pustaka Media",
  description
}: MediaLibraryViewProps) {
  const { data: session, status } = useSession()
  const router = useRouter()
  const params = useParams()
  const tenantSlug = propTenantSlug || (params?.tenant as string)
  const { toast } = useToast()

  const [media, setMedia] = useState<MediaFile[]>([])
  const [initialLoading, setInitialLoading] = useState(true)
  const [isFetchingMedia, setIsFetchingMedia] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const dragDepthRef = useRef(0)
  const [loadError, setLoadError] = useState(false)
  const [allMediaTotal, setAllMediaTotal] = useState<number | null>(null)
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [mediaPermissions, setMediaPermissions] = useState({ upload: false, delete: false })
  const uploadInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")
  const [selectedMedia, setSelectedMedia] = useState<MediaFile[]>([])
  const [previewMedia, setPreviewMedia] = useState<MediaFile | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [mimeFilter, setMimeFilter] = useState<string>("all")
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalItems, setTotalItems] = useState(0)
  const [folders, setFolders] = useState<MediaFolderItem[]>([])
  const [activeFolderId, setActiveFolderId] = useState<string>("all")
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState("")
  const [showNewFolderDialog, setShowNewFolderDialog] = useState(false)
  const [folderToDelete, setFolderToDelete] = useState<{ id: string; name: string } | null>(null)
  const [deletingFolder, setDeletingFolder] = useState(false)
  const [analyzingAi, setAnalyzingAi] = useState(false)
  
  // Storage usage states
  const [storageLimit, setStorageLimit] = useState<number>(0)
  const [currentStorage, setCurrentStorage] = useState<number>(0)
  const [isLimitReached, setIsLimitReached] = useState<boolean>(false)
  const [storageProvider, setStorageProvider] = useState<string>("Storage bersama SaCMS")
  const [isDedicatedStorage, setIsDedicatedStorage] = useState<boolean>(false)

  // Edit Metadata State
  const [editData, setEditData] = useState({ name: "", alt: "", caption: "", folderId: "root" })
  const [savingMetadata, setSavingMetadata] = useState(false)

  const tenantMembership = session?.user?.tenants?.find((t) => t.slug === tenantSlug || t.id === tenantSlug)
  const canInspectInfra = isPlatformStaff(session?.user?.role) || isWorkspaceAdmin(tenantMembership?.role ?? "")

  // Single & Bulk Delete States
  const [deleteItem, setDeleteItem] = useState<{ id: string; name: string } | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false)
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchQuery])

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login")
    }
  }, [status, router])

  const fetchMedia = useCallback(async (signal?: AbortSignal) => {
    if (!tenantSlug) return
    setIsFetchingMedia(true)
    try {
      const sp = new URLSearchParams({
        page: String(page),
        pageSize: "48",
      })
      if (debouncedSearch) sp.set("q", debouncedSearch)
      if (mimeFilter && mimeFilter !== "all") sp.set("mime", mimeFilter)
      if (activeFolderId && activeFolderId !== "all") sp.set("folderId", activeFolderId)

      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media?${sp.toString()}`, { signal })
      if (!res.ok) throw new Error(`Media request failed (${res.status})`)
      const data = await res.json()
      if (signal?.aborted) return
      const nextTotal = Number(data.meta?.total ?? (data.media?.length || 0))
      setMedia(data.media || [])
      setTotalPages(Math.max(1, Number(data.meta?.totalPages ?? 1)))
      setTotalItems(nextTotal)
      if (activeFolderId === "all" && !debouncedSearch && mimeFilter === "all") {
        setAllMediaTotal(nextTotal)
      }
      setMediaPermissions({ upload: data.permissions?.upload === true, delete: data.permissions?.delete === true })
      setLoadError(false)
    } catch (error) {
      if (signal?.aborted) return
      console.error("Failed to fetch media:", error)
      setLoadError(true)
    } finally {
      if (!signal?.aborted) {
        setInitialLoading(false)
        setIsFetchingMedia(false)
      }
    }
  }, [tenantSlug, page, debouncedSearch, mimeFilter, activeFolderId])

  const fetchFolders = useCallback(async (signal?: AbortSignal) => {
    if (!tenantSlug) return
    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media/folders`, { signal })
      if (res.ok && !signal?.aborted) {
        const data = await res.json()
        setFolders(Array.isArray(data.folders) ? data.folders : [])
      }
    } catch {
      // ignore abort/legacy
    }
  }, [tenantSlug])

  const fetchStorageUsage = useCallback(async (signal?: AbortSignal) => {
    if (!tenantSlug) return
    try {
      const [usageRes, infraRes] = await Promise.all([
        fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/billing/usage`, { signal }),
        canInspectInfra
          ? fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/infrastructure`, { signal })
          : Promise.resolve(null),
      ])

      if (usageRes.ok) {
        const data = await usageRes.json()
        const storageUsage = data.usage?.find((u: any) => u.label === "Media Storage")
        if (storageUsage && !signal?.aborted) {
          const lim = Number(storageUsage.limit || 0)
          const cur = Number(storageUsage.current || 0)
          const unlimited = !Number.isFinite(lim) || lim <= 0 || lim >= 1e15
          setStorageLimit(unlimited ? -1 : lim)
          setCurrentStorage(cur)
          setIsLimitReached(!unlimited && cur >= lim)
        }
      }

      if (infraRes && infraRes.ok && !signal?.aborted) {
        const infraData = await infraRes.json()
        if (infraData.isCustomStorageConfigured) {
          setStorageProvider("Storage Khusus (Enterprise)")
          setIsDedicatedStorage(true)
        } else {
          setStorageProvider("Storage bersama SaCMS")
          setIsDedicatedStorage(false)
        }
      }
    } catch (error) {
      if (!signal?.aborted) console.error("Failed to fetch storage usage:", error)
    }
  }, [tenantSlug, canInspectInfra])

  // Reset workspace-scoped state & load folders + storage usage on tenant/user change
  useEffect(() => {
    if (!session?.user?.id || !tenantSlug) return
    const request = new AbortController()
    setInitialLoading(true)
    setMedia([])
    setAllMediaTotal(null)
    setLoadError(false)
    setMediaPermissions({ upload: false, delete: false })
    setSelectedMedia([])
    setPreviewMedia(null)
    void fetchFolders(request.signal)
    void fetchStorageUsage(request.signal)
    return () => request.abort()
  }, [tenantSlug, session?.user?.id, fetchFolders, fetchStorageUsage])

  // Fetch media list whenever filters/search/page change without unmounting the page
  useEffect(() => {
    if (!session?.user?.id || !tenantSlug) return
    const request = new AbortController()
    void fetchMedia(request.signal)
    return () => request.abort()
  }, [tenantSlug, session?.user?.id, fetchMedia])

  useEffect(() => {
    if (previewMedia) {
      setEditData({
        name: previewMedia.name || previewMedia.originalName || "",
        alt: previewMedia.alt || "",
        caption: previewMedia.caption || "",
        folderId: previewMedia.folderId || "root",
      })
    }
  }, [previewMedia])

  const handleFileUpload = async (files: File[]) => {
    if (files.length === 0) return
    setUploading(true)

    const formData = new FormData()
    if (activeFolderId !== "all" && activeFolderId !== "root") {
      formData.append("folderId", activeFolderId)
    }
    files.forEach((file) => {
      formData.append("files", file)
    })

    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media`, {
        method: "POST",
        body: formData,
      })

      const result = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast({
          variant: "destructive",
          title: "Gagal Unggah",
          description: result.error || "Terjadi kesalahan saat mengunggah",
        })
        return
      }

      const uploaded = Array.isArray(result.media) ? result.media.length : 0
      const failures: Array<{ name: string; error: string }> = result.failures ?? []
      const duplicates: Array<{ name: string; existingName: string }> = result.duplicates ?? []
      toast({
        variant: failures.length > 0 ? "destructive" : "default",
        title: failures.length > 0 ? "Sebagian Berkas Gagal Diunggah" : "Berhasil Diunggah",
        description: failures.length > 0
          ? `${uploaded} berhasil, ${failures.length} gagal. ${failures.map(({ name }) => name).join(", ")}`
          : duplicates.length > 0
            ? `${uploaded} berkas ditambahkan. Catatan: ${duplicates.length} berkas memiliki nama & ukuran serupa dengan aset lama.`
            : `${uploaded} berkas ditambahkan ke Media Library.`,
      })
      await Promise.all([fetchMedia(), fetchFolders(), fetchStorageUsage()])
    } catch (error) {
      console.error("Upload error:", error)
      toast({ variant: "destructive", title: "Koneksi Error", description: "Gagal menghubungi server" })
    } finally {
      setUploading(false)
    }
  }

  // Single Delete with Toast Notification
  const confirmDelete = async () => {
    if (!deleteItem) return
    setIsDeleting(true)
    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media/${encodeURIComponent(deleteItem.id)}`, {
        method: "DELETE",
      })

      if (res.ok) {
        toast({ 
          title: "Media Berhasil Dihapus", 
          description: `Berkas "${deleteItem.name}" telah dihapus dari workspace.` 
        })
        setMedia((prev) => prev.filter((m) => m.id !== deleteItem.id))
        setSelectedMedia((prev) => prev.filter((m) => m.id !== deleteItem.id))
        if (previewMedia?.id === deleteItem.id) setPreviewMedia(null)
        fetchStorageUsage()
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ 
          variant: "destructive", 
          title: "Gagal Menghapus Media", 
          description: data.error || "Tidak dapat menghapus file media dari server." 
        })
      }
    } catch (error) {
      console.error("Delete error:", error)
      toast({ 
        variant: "destructive", 
        title: "Terjadi Kesalahan", 
        description: "Gagal menghubungi server saat menghapus media." 
      })
    } finally {
      setIsDeleting(false)
      setDeleteItem(null)
    }
  }

  // Bulk Delete with Toast Notification
  const confirmBulkDelete = async () => {
    if (selectedMedia.length === 0) return
    setIsBulkDeleting(true)
    const selection = selectedMedia
    try {
      const results = await Promise.allSettled(
        selection.map(async ({ id }) => {
          const response = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media/${encodeURIComponent(id)}`, {
            method: "DELETE",
          })
          return response.ok || response.status === 404
        })
      )
      const removedIds = new Set(selection.filter((_, index) => {
        const result = results[index]
        return result.status === "fulfilled" && result.value
      }).map(({ id }) => id))
      const failed = selection.length - removedIds.size
      toast({
        variant: failed > 0 ? "destructive" : "default",
        title: failed > 0 ? "Penghapusan Belum Selesai" : "Media Berhasil Dihapus",
        description: failed > 0
          ? `${removedIds.size} dihapus, ${failed} gagal. Berkas yang gagal masih terpilih.`
          : `${removedIds.size} berkas media dihapus dari workspace.`,
      })
      if (removedIds.size > 0) {
        setMedia((prev) => prev.filter((m) => !removedIds.has(m.id)))
        setSelectedMedia((prev) => prev.filter((m) => !removedIds.has(m.id)))
        setPreviewMedia((prev) => prev && removedIds.has(prev.id) ? null : prev)
        await fetchStorageUsage()
      }
    } catch (error) {
      console.error("Bulk delete error:", error)
      toast({ 
        variant: "destructive", 
        title: "Terjadi Kesalahan", 
        description: "Gagal memproses penghapusan massal." 
      })
    } finally {
      setIsBulkDeleting(false)
      setShowBulkDeleteDialog(false)
    }
  }

  // Folder ids under rootId, including nested sub-folders (the DB cascades them).
  const folderSubtreeIds = (rootId: string): string[] => {
    const out: string[] = []
    const queue = [rootId]
    while (queue.length > 0) {
      const id = queue.shift() as string
      for (const f of folders) {
        if (f.parentId === id && !out.includes(f.id)) {
          out.push(f.id)
          queue.push(f.id)
        }
      }
    }
    return out
  }

  const confirmDeleteFolder = async () => {
    if (!folderToDelete) return
    setDeletingFolder(true)
    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media/folders`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderId: folderToDelete.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Gagal menghapus folder")
      const removed = new Set([folderToDelete.id, ...folderSubtreeIds(folderToDelete.id)])
      setFolders((prev) => prev.filter((f) => !removed.has(f.id)))
      if (removed.has(activeFolderId)) setActiveFolderId("all")
      toast({ title: "Folder Dihapus", description: `Folder "${folderToDelete.name}" dihapus. Berkas di dalamnya dipindah ke Tanpa Folder.` })
      void Promise.all([fetchMedia(), fetchFolders()])
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Menghapus Folder", description: err?.message || "Terjadi kesalahan." })
    } finally {
      setDeletingFolder(false)
      setFolderToDelete(null)
    }
  }

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim()
    if (!trimmed) return
    setCreatingFolder(true)
    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media/folders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Gagal membuat folder")
      setFolders((prev) => [...prev, data.folder].sort((a, b) => a.name.localeCompare(b.name)))
      setActiveFolderId(data.folder.id)
      setNewFolderName("")
      setShowNewFolderDialog(false)
      toast({ title: "Folder Dibuat", description: `Folder "${trimmed}" siap digunakan.` })
    } catch (err: any) {
      toast({ variant: "destructive", title: "Gagal Membuat Folder", description: err?.message })
    } finally {
      setCreatingFolder(false)
    }
  }

  const handleAnalyzeWithAi = async () => {
    if (!previewMedia) return
    setAnalyzingAi(true)
    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/ai/media-analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: previewMedia.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Gagal menganalisis aset dengan AI")
      setEditData((prev) => ({
        ...prev,
        alt: data.alt || prev.alt,
        caption: data.caption || prev.caption,
      }))
      toast({
        title: "Saran Alt-Text & Caption Siap",
        description: "Tinjau hasil AI lalu klik Simpan Perubahan untuk menyimpannya.",
      })
    } catch (err: any) {
      toast({ variant: "destructive", title: "AI Media Gagal", description: err?.message })
    } finally {
      setAnalyzingAi(false)
    }
  }

  const handleSaveMetadata = async () => {
    if (!previewMedia) return
    setSavingMetadata(true)
    try {
      const payload = {
        name: editData.name,
        alt: editData.alt,
        caption: editData.caption,
        folderId: editData.folderId === "root" ? null : editData.folderId,
      }
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media/${previewMedia.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })

      if (res.ok) {
        toast({ title: "Perubahan Disimpan", description: "Metadata aset berhasil diperbarui" })
        setMedia(media.map((m) => (m.id === previewMedia.id ? { ...m, ...payload } : m)))
        setPreviewMedia({ ...previewMedia, ...payload })
        void fetchFolders()
      } else {
        toast({ variant: "destructive", title: "Gagal Menyimpan", description: "Tidak dapat memperbarui metadata" })
      }
    } catch (error) {
      console.error("Save metadata error:", error)
    } finally {
      setSavingMetadata(false)
    }
  }

  const toggleSelect = (item: MediaFile) => {
    if (selectedMedia.find((m) => m.id === item.id)) {
      setSelectedMedia(selectedMedia.filter((m) => m.id !== item.id))
    } else {
      setSelectedMedia([...selectedMedia, item])
    }
  }

  const filteredMedia = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return media.filter((m) => {
      const matchesSearch =
        !q ||
        (m.originalName || "").toLowerCase().includes(q) ||
        (m.name || "").toLowerCase().includes(q) ||
        (m.alt || "").toLowerCase().includes(q) ||
        (m.caption || "").toLowerCase().includes(q)
      const matchesMime = mimeFilter === "all" || m.mimeType.startsWith(mimeFilter)
      const matchesFolder =
        activeFolderId === "all"
          ? true
          : activeFolderId === "root"
            ? !m.folderId
            : m.folderId === activeFolderId
      return matchesSearch && matchesMime && matchesFolder
    })
  }, [media, searchQuery, mimeFilter, activeFolderId])

  const formatFileSize = (bytes: number) => {
    if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "0 B"
    if (bytes >= 1e15) return "Tak Terbatas"
    const k = 1024
    const sizes = ["B", "KB", "MB", "GB", "TB"]
    const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i]
  }

  const getFileIcon = (mime: string) => {
    if (mime.startsWith("image/")) return ImageIcon
    if (mime.startsWith("video/")) return Film
    if (mime.startsWith("audio/")) return Music
    return File
  }

  if (status === "loading" || initialLoading) {
    return (
      <div className="flex-1 min-h-[60vh] flex items-center justify-center flex-col w-full bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const allVisibleSelected =
    filteredMedia.length > 0 && filteredMedia.every((item) => selectedMedia.some((s) => s.id === item.id))

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleIds = new Set(filteredMedia.map((m) => m.id))
      setSelectedMedia((prev) => prev.filter((m) => !visibleIds.has(m.id)))
    } else {
      setSelectedMedia((prev) => {
        const map = new Map(prev.map((m) => [m.id, m]))
        filteredMedia.forEach((m) => map.set(m.id, m))
        return Array.from(map.values())
      })
    }
  }

  const handleDragEnter = (e: React.DragEvent) => {
    if (!mediaPermissions.upload || isLimitReached) return
    if (!Array.from(e.dataTransfer.types).includes("Files")) return
    e.preventDefault()
    dragDepthRef.current += 1
    setIsDragOver(true)
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (!mediaPermissions.upload || isLimitReached) return
    if (!Array.from(e.dataTransfer.types).includes("Files")) return
    e.preventDefault()
  }

  const handleDragLeave = (e: React.DragEvent) => {
    if (!mediaPermissions.upload || isLimitReached) return
    e.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setIsDragOver(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    if (!mediaPermissions.upload || isLimitReached) return
    e.preventDefault()
    dragDepthRef.current = 0
    setIsDragOver(false)
    const dropped = Array.from(e.dataTransfer.files ?? [])
    if (dropped.length > 0) {
      void handleFileUpload(dropped)
    }
  }

  return (
    <div
      className="relative flex flex-1 flex-col w-full"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-xs p-6">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-primary bg-card/95 px-10 py-10 text-center shadow-xl">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Upload className="h-7 w-7" />
            </div>
            <p className="text-base font-bold text-foreground">Lepaskan berkas untuk mengunggah</p>
            <p className="text-xs text-muted-foreground">
              {activeFolderId !== "all" && activeFolderId !== "root"
                ? `Akan disimpan ke folder "${folders.find((f) => f.id === activeFolderId)?.name || "terpilih"}"`
                : "Mendukung gambar, video, dan dokumen"}
            </p>
          </div>
        </div>
      )}
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-black tracking-tight text-foreground">{title}</h1>
              <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold">
                {totalItems} Aset
              </Badge>
              {storageProvider && (
                <Badge variant="outline" className={cn(
                  "text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1",
                  isDedicatedStorage 
                    ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20" 
                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                )}>
                  <Server className="w-3 h-3" />
                  {storageProvider}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span>{description || "Kelola dan unggah aset gambar, video, dan dokumen workspace."}</span>
              {storageLimit !== 0 && (
                <span className="font-semibold text-foreground/80">
                  &bull; Terpakai {formatFileSize(currentStorage)} dari kuota{" "}
                  {storageLimit < 0 ? "Tak Terbatas" : formatFileSize(storageLimit)}
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center bg-card border border-border/80 rounded-xl p-0.5 shadow-xs" role="group" aria-label="Mode tampilan media">
              <Button
                type="button"
                variant={viewMode === "grid" ? "secondary" : "ghost"}
                size="icon"
                aria-label="Tampilan Grid"
                aria-pressed={viewMode === "grid"}
                onClick={() => setViewMode("grid")}
                className="h-8 w-8 rounded-lg cursor-pointer"
              >
                <Grid className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant={viewMode === "list" ? "secondary" : "ghost"}
                size="icon"
                aria-label="Tampilan Daftar"
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
                className="h-8 w-8 rounded-lg cursor-pointer"
              >
                <List className="h-3.5 w-3.5" />
              </Button>
            </div>

            {mediaPermissions.delete && selectedMedia.length > 0 && (
              <Button 
                variant="destructive" 
                size="sm" 
                className="rounded-xl font-bold text-xs h-9 shadow-xs cursor-pointer" 
                onClick={() => setShowBulkDeleteDialog(true)}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Hapus ({selectedMedia.length})
              </Button>
            )}

            {mediaPermissions.upload && (
              <Button
                type="button"
                disabled={isLimitReached || uploading}
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs h-9 rounded-xl shadow-xs cursor-pointer disabled:cursor-not-allowed"
                onClick={() => uploadInput.current?.click()}
              >
                {uploading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
                Unggah File
              </Button>
            )}
            {mediaPermissions.upload && (
              <input
                ref={uploadInput}
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.gif,.webp,.svg,.avif,.mp4,.webm,.mov,.pdf,.doc,.docx,.zip"
                className="hidden"
                disabled={isLimitReached || uploading}
                onChange={(e) => {
                  const files = Array.from(e.currentTarget.files ?? [])
                  e.currentTarget.value = ""
                  void handleFileUpload(files)
                }}
              />
            )}
          </div>
        </div>

        {/* Folder Chips Bar */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            variant={activeFolderId === "all" ? "secondary" : "outline"}
            size="sm"
            onClick={() => {
              setActiveFolderId("all")
              setPage(1)
            }}
            className="h-7 rounded-lg text-[11px] font-semibold gap-1.5"
          >
            <Folder className="h-3 w-3" /> Semua ({allMediaTotal ?? totalItems})
          </Button>
          <Button
            type="button"
            variant={activeFolderId === "root" ? "secondary" : "outline"}
            size="sm"
            onClick={() => {
              setActiveFolderId("root")
              setPage(1)
            }}
            className="h-7 rounded-lg text-[11px] font-semibold"
          >
            Tanpa Folder{activeFolderId === "root" ? ` (${totalItems})` : ""}
          </Button>
          {folders.map((folder) => (
            <Button
              key={folder.id}
              type="button"
              variant={activeFolderId === folder.id ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setActiveFolderId(folder.id)
                setPage(1)
              }}
              className="h-7 rounded-lg text-[11px] font-semibold gap-1.5"
            >
              <Folder className="h-3 w-3 text-primary" />
              <span>{folder.name}</span>
              <span className="text-[10px] text-muted-foreground">({folder.count ?? media.filter((m) => m.folderId === folder.id).length})</span>
            </Button>
          ))}
          {mediaPermissions.upload && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowNewFolderDialog(true)}
              className="h-7 rounded-lg text-[11px] font-semibold text-primary hover:bg-primary/10 gap-1"
            >
              <FolderPlus className="h-3.5 w-3.5" /> Folder Baru
            </Button>
          )}
          {mediaPermissions.delete && folders.some((f) => f.id === activeFolderId) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                const active = folders.find((f) => f.id === activeFolderId)
                if (active) setFolderToDelete({ id: active.id, name: active.name })
              }}
              className="h-7 rounded-lg text-[11px] font-semibold text-destructive hover:bg-destructive/10 gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" /> Hapus Folder
            </Button>
          )}
        </div>

        {/* Search & Filter Bar */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            {isFetchingMedia ? (
              <Loader2 className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-primary animate-spin" />
            ) : (
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            )}
            <Input
              aria-label="Cari aset media"
              placeholder="Cari aset berdasarkan nama, alt-text, atau caption..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-8 h-9 bg-card border-border/80 rounded-xl text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <div className="flex bg-muted/40 p-1 rounded-xl border border-border/80 h-9 items-center gap-1">
            {["all", "image/", "video/", "application/"].map((filter) => {
              const labels: Record<string, string> = { "all": "Semua", "image/": "Gambar", "video/": "Video", "application/": "Dokumen" }
              const active = mimeFilter === filter
              return (
                <Button
                  key={filter}
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setMimeFilter(filter)
                    setPage(1)
                  }}
                  className={cn(
                    "h-7 rounded-lg text-xs font-semibold px-3 transition-all cursor-pointer",
                    active ? "bg-card text-foreground shadow-xs font-bold" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {labels[filter]}
                </Button>
              )
            })}
          </div>
        </div>

        {/* Limit Warning Banner */}
        {isLimitReached && (
          <div className="bg-destructive/10 border border-destructive/20 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3">
              <div className="p-2 bg-destructive/20 text-destructive rounded-xl shrink-0">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="space-y-0.5">
                <h4 className="font-bold text-xs text-destructive">Penyimpanan Media Penuh</h4>
                <p className="text-[11px] text-muted-foreground">
                  Anda telah memakai <span className="font-bold text-foreground">{formatFileSize(currentStorage)}</span> dari kuota {" "}
                  <span className="font-bold text-foreground">{formatFileSize(storageLimit)}</span>. Hapus aset lama atau upgrade paket Anda.
                </p>
              </div>
            </div>
            <Button size="sm" variant="outline" className="border-destructive/30 hover:bg-destructive/10 text-destructive text-xs h-8 rounded-xl shrink-0 font-bold" asChild>
              <Link href={`/dashboard/${tenantSlug}/subscriptions`}>Upgrade Paket</Link>
            </Button>
          </div>
        )}

        {/* Media Grid/List */}
        {loadError && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 p-3 text-sm">
            <p>Gagal memuat daftar aset media.</p>
            <Button type="button" size="sm" variant="outline" onClick={() => void fetchMedia()}>Coba Lagi</Button>
          </div>
        )}
        {loadError && media.length === 0 ? null : filteredMedia.length === 0 ? (
          <Card className="border border-dashed border-border/80 py-20 bg-card rounded-2xl shadow-xs">
            <CardContent className="text-center">
              <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mx-auto mb-3 border border-border/60">
                <ImageIcon className="h-6 w-6 text-muted-foreground/40" />
              </div>
              <h3 className="text-sm font-bold text-foreground">Tidak Ada Aset Ditemukan</h3>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto mt-1 mb-5">
                {searchQuery || mimeFilter !== "all"
                  ? "Sesuaikan kata kunci pencarian atau filter Anda."
                  : "Workspace ini belum memiliki aset media."}
              </p>
              {mediaPermissions.upload && media.length === 0 && (
                <Button
                  type="button"
                  disabled={isLimitReached || uploading}
                  variant="outline"
                  className="rounded-xl text-xs font-bold h-9 shadow-xs cursor-pointer"
                  onClick={() => uploadInput.current?.click()}
                >
                  {uploading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
                  Unggah Media Pertama
                </Button>
              )}
            </CardContent>
          </Card>
        ) : viewMode === "grid" ? (
          <div className={cn("grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 transition-opacity", isFetchingMedia && "opacity-60")}>
            {filteredMedia.map((item) => {
              const isSelected = selectedMedia.find((m) => m.id === item.id)
              const isImage = item.mimeType.startsWith("image/")

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Lihat detail ${item.originalName || item.name}`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      setPreviewMedia(item)
                    }
                  }}
                  className={`group relative aspect-square border border-border/80 rounded-2xl overflow-hidden cursor-pointer transition-all bg-card shadow-xs hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isSelected ? "ring-2 ring-primary shadow-md" : ""
                  }`}
                  onClick={() => setPreviewMedia(item)}
                >
                  {isImage ? (
                    <img
                      src={item.thumbnailUrl || item.url}
                      alt={item.alt || item.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-muted/30 p-2 text-center">
                      {(() => { const Icon = getFileIcon(item.mimeType); return <Icon className="h-8 w-8 text-muted-foreground/40 mb-1" /> })()}
                      <span className="text-[10px] font-bold uppercase text-muted-foreground truncate w-full">{item.mimeType.split('/')[1]}</span>
                    </div>
                  )}
                  
                  {/* Touch & Focus Accessible Overlay */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity flex flex-col items-center justify-end md:justify-center gap-2 p-2">
                    {mediaPermissions.delete && <div className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        className="h-7 w-7 rounded-full cursor-pointer"
                        aria-label={isSelected ? "Batalkan pilihan aset" : "Pilih aset"}
                        aria-pressed={Boolean(isSelected)}
                        onClick={(e) => { e.stopPropagation(); toggleSelect(item) }}
                      >
                        {isSelected ? <Check className="h-3.5 w-3.5 text-primary" /> : <ImageIcon className="h-3.5 w-3.5" />}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        className="h-7 w-7 rounded-full hover:text-destructive cursor-pointer"
                        aria-label="Hapus aset"
                        onClick={(e) => { 
                          e.stopPropagation()
                          setDeleteItem({ id: item.id, name: item.originalName || item.name }) 
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>}
                    <p className="text-[10px] text-white font-bold px-1 text-center truncate w-full">{item.originalName}</p>
                  </div>
                  
                  {/* Selection Dot */}
                  {isSelected && (
                    <div className="absolute top-2 left-2 w-5 h-5 bg-primary rounded-full flex items-center justify-center shadow-xs">
                      <Check className="h-3 w-3 text-primary-foreground" />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <Card className={cn("border border-border/80 shadow-xs rounded-2xl overflow-hidden bg-card transition-opacity", isFetchingMedia && "opacity-60")}>
            <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/30">
                <TableRow className="border-b border-border/60">
                  {mediaPermissions.delete && (
                    <TableHead className="w-10 pl-4">
                      <Checkbox
                        aria-label="Pilih semua media di halaman ini"
                        checked={allVisibleSelected}
                        onCheckedChange={() => toggleSelectAllVisible()}
                      />
                    </TableHead>
                  )}
                  <TableHead className="w-12"></TableHead>
                  <TableHead className="font-bold text-xs uppercase">Nama File</TableHead>
                  <TableHead className="font-bold text-xs uppercase">Format</TableHead>
                  <TableHead className="font-bold text-xs uppercase">Ukuran</TableHead>
                  <TableHead className="font-bold text-xs uppercase">Diunggah</TableHead>
                  <TableHead className="text-right font-bold text-xs uppercase px-4">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMedia.map((item) => {
                  const isSelected = selectedMedia.some((m) => m.id === item.id)
                  return (
                  <TableRow key={item.id} className={cn("hover:bg-muted/20 cursor-pointer border-b border-border/40", isSelected && "bg-primary/5")} onClick={() => setPreviewMedia(item)}>
                    {mediaPermissions.delete && (
                      <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={`Pilih ${item.originalName || item.name}`}
                          checked={isSelected}
                          onCheckedChange={() => toggleSelect(item)}
                        />
                      </TableCell>
                    )}
                    <TableCell className="py-2.5">
                      <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center overflow-hidden border border-border/60">
                        {item.mimeType.startsWith("image/") ? (
                          <img src={item.thumbnailUrl || item.url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          (() => { const Icon = getFileIcon(item.mimeType); return <Icon className="h-4 w-4 text-muted-foreground" /> })()
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="font-bold text-xs text-foreground">{item.originalName}</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px] rounded-full">{item.mimeType}</Badge></TableCell>
                    <TableCell className="text-xs text-muted-foreground font-mono">{formatFileSize(item.size)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{new Date(item.createdAt).toLocaleDateString('id-ID')}</TableCell>
                    <TableCell className="text-right px-4">
                      <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <Button 
                          type="button"
                          variant="ghost" 
                          size="icon" 
                          aria-label={`Lihat detail ${item.originalName || item.name}`}
                          className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                          onClick={() => setPreviewMedia(item)}
                          title="Lihat Detail"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {mediaPermissions.delete && <Button
                          type="button"
                          variant="ghost" 
                          size="icon" 
                          aria-label={`Hapus ${item.originalName || item.name}`}
                          className="h-7 w-7 rounded-lg text-destructive hover:bg-destructive/10 cursor-pointer"
                          onClick={() => setDeleteItem({ id: item.id, name: item.originalName || item.name })}
                          title="Hapus Media"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            </div>
          </Card>
        )}

        {totalPages > 1 && !loadError && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="text-xs text-muted-foreground">
              Menampilkan halaman <span className="font-bold text-foreground">{page}</span> dari{" "}
              <span className="font-bold text-foreground">{totalPages}</span> ({totalItems} aset)
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1 || isFetchingMedia}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 rounded-xl text-xs"
              >
                Sebelumnya
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages || isFetchingMedia}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 rounded-xl text-xs"
              >
                Berikutnya
              </Button>
            </div>
          </div>
        )}

        {/* Asset Details & Metadata Editor Modal */}
        <Dialog open={showNewFolderDialog} onOpenChange={setShowNewFolderDialog}>
          <DialogContent className="sm:max-w-[380px] rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold flex items-center gap-2">
                <FolderPlus className="h-4 w-4 text-primary" /> Buat Folder Media Baru
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <Input
                placeholder="Contoh: Banner Promo, Produk, Dokumen Legal"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void handleCreateFolder())}
                className="h-9 rounded-xl text-xs"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowNewFolderDialog(false)} className="rounded-xl text-xs">
                  Batal
                </Button>
                <Button type="button" size="sm" disabled={!newFolderName.trim() || creatingFolder} onClick={handleCreateFolder} className="rounded-xl text-xs font-bold">
                  {creatingFolder ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                  Buat Folder
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={!!previewMedia} onOpenChange={() => setPreviewMedia(null)}>
          <DialogContent className="sm:max-w-[760px] gap-0 p-0 overflow-hidden rounded-2xl border-border/80 shadow-xl bg-card">
            <div className="flex flex-col md:flex-row h-full max-h-[85vh]">
              {/* Preview Left */}
              <div className="flex-1 bg-black/90 flex items-center justify-center p-4 min-h-[260px]">
                {previewMedia?.mimeType.startsWith("image/") ? (
                  <img
                    src={previewMedia.url}
                    alt={previewMedia.alt || previewMedia.name}
                    className="max-w-full max-h-full object-contain rounded-lg shadow-sm"
                  />
                ) : previewMedia?.mimeType.startsWith("video/") ? (
                  <video
                    src={previewMedia.url}
                    controls
                    className="max-w-full max-h-[60vh] rounded-lg bg-black"
                  />
                ) : previewMedia?.mimeType.startsWith("audio/") ? (
                  <audio src={previewMedia.url} controls className="w-full max-w-sm" />
                ) : previewMedia?.mimeType === "application/pdf" ? (
                  <iframe
                    src={`${previewMedia.url}#toolbar=0`}
                    className="w-full h-full min-h-[450px] border-none bg-card rounded-lg"
                    title="PDF Preview"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-3 text-white/40">
                    {previewMedia && (() => { const Icon = getFileIcon(previewMedia.mimeType); return <Icon className="h-16 w-16" /> })()}
                    <p className="text-xs font-bold uppercase tracking-wider">{previewMedia?.mimeType}</p>
                  </div>
                )}
              </div>

              {/* Sidebar Right */}
              <div className="w-full md:w-[320px] bg-card p-5 flex flex-col border-l border-border/60">
                <DialogHeader className="sr-only">
                  <DialogTitle>Detail Media: {previewMedia?.originalName}</DialogTitle>
                </DialogHeader>
                <div className="flex-1 space-y-4 overflow-y-auto pr-1">
                  <div>
                    <h3 className="text-sm font-bold tracking-tight truncate text-foreground">{previewMedia?.originalName}</h3>
                    <p className="text-[10px] font-mono text-muted-foreground mt-0.5 opacity-70 truncate">ID: {previewMedia?.id}</p>
                  </div>

                  <div className="space-y-3">
                    {mediaPermissions.upload && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={analyzingAi}
                        onClick={handleAnalyzeWithAi}
                        className="w-full h-8 rounded-xl border-primary/30 text-primary hover:bg-primary/10 text-[11px] font-bold gap-1.5"
                      >
                        {analyzingAi ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                        Generate Alt-Text &amp; Caption dengan AI
                      </Button>
                    )}
                    <div className="space-y-1">
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Nama Tampilan Aset</Label>
                      <Input 
                        value={editData.name} 
                        readOnly={!mediaPermissions.upload}
                        onChange={e => setEditData({...editData, name: e.target.value})} 
                        className="h-8 bg-muted/30 border-border/80 rounded-xl text-xs"
                      />
                    </div>
                    {folders.length > 0 && (
                      <div className="space-y-1">
                        <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Folder</Label>
                        <Select
                          value={editData.folderId}
                          onValueChange={(v) => setEditData({ ...editData, folderId: v })}
                          disabled={!mediaPermissions.upload}
                        >
                          <SelectTrigger className="h-8 bg-muted/30 border-border/80 rounded-xl text-xs">
                            <SelectValue placeholder="Pilih folder..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="root">Tanpa Folder (Root)</SelectItem>
                            {folders.map((f) => (
                              <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div className="space-y-1">
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Alt Text (SEO &amp; Aksesibilitas)</Label>
                      <Input 
                        value={editData.alt} 
                        readOnly={!mediaPermissions.upload}
                        onChange={e => setEditData({...editData, alt: e.target.value})} 
                        placeholder="Deskripsi untuk screen reader..."
                        className="h-8 bg-muted/30 border-border/80 rounded-xl text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Keterangan (Caption)</Label>
                      <Textarea 
                        value={editData.caption} 
                        readOnly={!mediaPermissions.upload}
                        onChange={e => setEditData({...editData, caption: e.target.value})} 
                        placeholder="Keterangan opsional..."
                        className="bg-muted/30 border-border/80 rounded-xl text-xs min-h-[70px]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-3 border-t border-border/60 text-xs">
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground">Format</p>
                      <p className="font-bold text-foreground">{previewMedia?.mimeType.split('/')[1].toUpperCase()}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground">Ukuran</p>
                      <p className="font-bold text-foreground">{previewMedia && formatFileSize(previewMedia.size)}</p>
                    </div>
                    {previewMedia?.width && (
                      <div>
                        <p className="text-[10px] font-semibold text-muted-foreground">Dimensi</p>
                        <p className="font-bold text-foreground">{previewMedia.width} × {previewMedia.height}px</p>
                      </div>
                    )}
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground">Dibuat</p>
                      <p className="font-bold text-foreground">{previewMedia && new Date(previewMedia.createdAt).toLocaleDateString('id-ID')}</p>
                    </div>
                  </div>
                </div>

                <div className="pt-4 mt-4 border-t border-border/60 space-y-2">
                  {mediaPermissions.upload && <Button className="w-full h-8 text-xs font-bold rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs cursor-pointer" onClick={handleSaveMetadata} disabled={savingMetadata}>
                    {savingMetadata ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
                    Simpan Perubahan
                  </Button>}
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1 h-8 text-xs font-bold rounded-xl cursor-pointer"
                      onClick={async () => {
                        if (!previewMedia?.url) return
                        await copyToClipboard(previewMedia.url)
                        setCopiedUrl(true)
                        toast({ title: "URL Disalin", description: "Tautan aset media disalin ke clipboard." })
                        setTimeout(() => setCopiedUrl(false), 1800)
                      }}
                    >
                      {copiedUrl ? <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 mr-1.5" />}
                      {copiedUrl ? "Disalin" : "Salin URL"}
                    </Button>
                    <Button variant="outline" className="flex-1 h-8 text-xs font-bold rounded-xl cursor-pointer" asChild>
                      <a href={previewMedia?.url} download target="_blank" rel="noreferrer">
                        <Download className="h-3.5 w-3.5 mr-1.5" /> Unduh
                      </a>
                    </Button>
                    {mediaPermissions.delete && <Button
                      type="button"
                      variant="outline" 
                      size="icon" 
                      aria-label="Hapus media ini"
                      className="h-8 w-8 shrink-0 text-destructive hover:bg-destructive/10 rounded-xl cursor-pointer" 
                      onClick={() => previewMedia && setDeleteItem({ id: previewMedia.id, name: previewMedia.originalName || previewMedia.name })}
                      title="Hapus Media"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>}
                  </div>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Folder Delete Confirmation Alert Dialog */}
        <AlertDialog open={!!folderToDelete} onOpenChange={(open) => !open && !deletingFolder && setFolderToDelete(null)}>
          <AlertDialogContent className="rounded-2xl border-border/80 bg-card max-w-md p-6">
            <AlertDialogHeader className="space-y-2">
              <div className="w-10 h-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center mb-1">
                <Trash2 className="h-5 w-5" />
              </div>
              <AlertDialogTitle className="text-base font-bold text-foreground">
                Hapus Folder?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs text-muted-foreground leading-relaxed">
                Folder <strong className="text-foreground font-semibold">"{folderToDelete?.name}"</strong> akan dihapus. Berkas di dalamnya <strong className="text-foreground font-semibold">tidak ikut terhapus</strong>, hanya dipindah ke "Tanpa Folder".
                {folderToDelete && folderSubtreeIds(folderToDelete.id).length > 0 && (
                  <> Sub-folder ({folderSubtreeIds(folderToDelete.id).length}) ikut terhapus, dan berkas di dalamnya juga dipindah ke "Tanpa Folder".</>
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="pt-4 gap-2">
              <AlertDialogCancel disabled={deletingFolder} className="rounded-xl text-xs font-bold h-9 cursor-pointer">
                Batal
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault()
                  void confirmDeleteFolder()
                }}
                disabled={deletingFolder}
                className="rounded-xl text-xs font-bold h-9 bg-destructive hover:bg-destructive/90 text-destructive-foreground shadow-xs cursor-pointer"
              >
                {deletingFolder ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                {deletingFolder ? "Menghapus..." : "Hapus Folder"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Single Item Delete Confirmation Alert Dialog */}
        <AlertDialog open={!!deleteItem} onOpenChange={(open) => !open && setDeleteItem(null)}>
          <AlertDialogContent className="rounded-2xl border-border/80 bg-card max-w-md p-6">
            <AlertDialogHeader className="space-y-2">
              <div className="w-10 h-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center mb-1">
                <Trash2 className="h-5 w-5" />
              </div>
              <AlertDialogTitle className="text-base font-bold text-foreground">
                Hapus Berkas Media?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs text-muted-foreground leading-relaxed">
                Apakah Anda yakin ingin menghapus berkas <strong className="text-foreground font-semibold font-mono">"{deleteItem?.name}"</strong>? File akan dihapus permanen dari penyimpanan workspace dan aksi ini tidak dapat dibatalkan.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="pt-4 gap-2">
              <AlertDialogCancel 
                disabled={isDeleting}
                className="rounded-xl text-xs font-bold h-9 cursor-pointer"
              >
                Batal
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault()
                  confirmDelete()
                }}
                disabled={isDeleting}
                className="rounded-xl text-xs font-bold h-9 bg-destructive hover:bg-destructive/90 text-destructive-foreground shadow-xs cursor-pointer"
              >
                {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                {isDeleting ? "Menghapus..." : "Hapus Media"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Bulk Delete Confirmation Alert Dialog */}
        <AlertDialog open={showBulkDeleteDialog} onOpenChange={setShowBulkDeleteDialog}>
          <AlertDialogContent className="rounded-2xl border-border/80 bg-card max-w-md p-6">
            <AlertDialogHeader className="space-y-2">
              <div className="w-10 h-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center mb-1">
                <Trash2 className="h-5 w-5" />
              </div>
              <AlertDialogTitle className="text-base font-bold text-foreground">
                Hapus {selectedMedia.length} Berkas Media Sekaligus?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs text-muted-foreground leading-relaxed">
                Seluruh {selectedMedia.length} berkas yang Anda pilih akan dihapus secara permanen dari server penyimpanan media workspace.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="pt-4 gap-2">
              <AlertDialogCancel 
                disabled={isBulkDeleting}
                className="rounded-xl text-xs font-bold h-9 cursor-pointer"
              >
                Batal
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault()
                  confirmBulkDelete()
                }}
                disabled={isBulkDeleting}
                className="rounded-xl text-xs font-bold h-9 bg-destructive hover:bg-destructive/90 text-destructive-foreground shadow-xs cursor-pointer"
              >
                {isBulkDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                {isBulkDeleting ? "Menghapus..." : `Hapus ${selectedMedia.length} Media`}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

      </div>
    </div>
  </div>
)
}
