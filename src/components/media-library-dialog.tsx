"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Upload,
  Link,
  Image as ImageIcon,
  FileText,
  Loader2,
  Search,
  Info,
  AlertCircle,
  RefreshCw,
  Check,
} from "lucide-react"
import { toast as showToast } from "@/hooks/use-toast"

const toast = {
  error: (description: string) => showToast({ variant: "destructive", title: "Gagal", description }),
}
import { isSafeHref } from "@/lib/safe-href"
import { cn } from "@/lib/utils"

interface MediaItem {
  id: string
  name: string
  url: string
  type: "image" | "file"
  mimeType?: string
  createdAt: string
}

interface MediaLibraryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (media: { url: string; name: string; type: "image" | "file" }) => void
  mediaType?: "image" | "file" | "both"
  tenantSlug?: string
  /** Allow picking several library items at once (used by gallery fields). */
  multiple?: boolean
  onSelectMultiple?: (media: Array<{ url: string; name: string; type: "image" | "file" }>) => void
}

export function MediaLibraryDialog({
  open,
  onOpenChange,
  onSelect,
  mediaType = "both",
  tenantSlug,
  multiple = false,
  onSelectMultiple,
}: MediaLibraryDialogProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const isMulti = multiple && typeof onSelectMultiple === "function"
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [activeTab, setActiveTab] = useState<"library" | "upload" | "url">(tenantSlug ? "library" : "upload")
  const [libraryItems, setLibraryItems] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [imageUrl, setImageUrl] = useState("")
  const [searchQuery, setSearchQuery] = useState("")

  useEffect(() => {
    if (open) {
      setActiveTab(tenantSlug ? "library" : "upload")
      setSearchQuery("")
      setFetchError(null)
      setSelectedIds([])
    }
  }, [open, tenantSlug])

  useEffect(() => {
    if (!uploadFile || !uploadFile.type.startsWith("image/")) {
      setPreviewObjectUrl(null)
      return
    }
    const url = URL.createObjectURL(uploadFile)
    setPreviewObjectUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [uploadFile])

  const selectMedia: MediaLibraryDialogProps["onSelect"] = (media) => {
    onSelect(media)
    onOpenChange(false)
  }

  const [maxFileSizeMb, setMaxFileSizeMb] = useState<number | null>(null)
  const sizeHint = maxFileSizeMb ? ` (maks. ${maxFileSizeMb} MB)` : ""

  const fetchLibraryItems = useCallback(async () => {
    if (!tenantSlug) return
    setLoading(true)
    setFetchError(null)
    try {
      const response = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/media`)
      if (!response.ok) {
        let errorMessage = "Gagal memuat daftar media"
        try {
          const errorData = await response.json()
          errorMessage = errorData.error || errorMessage
        } catch {
          errorMessage = `HTTP ${response.status}: ${response.statusText}`
        }
        throw new Error(errorMessage)
      }

      const data = await response.json()
      setMaxFileSizeMb(data.uploadPolicy?.maxFileSizeMb ?? null)
      const rawMedia = data.media || []
      const normalizedMedia: MediaItem[] = rawMedia.map((m: any) => ({
        id: m.id,
        name: m.originalName || m.name,
        url: m.url,
        type: m.mimeType?.startsWith("image/") ? "image" : "file",
        mimeType: m.mimeType,
        createdAt: m.createdAt,
      }))

      setLibraryItems(normalizedMedia)
    } catch (error: any) {
      console.error("Error fetching media:", error)
      setFetchError(error?.message || "Gagal memuat pustaka media.")
    } finally {
      setLoading(false)
    }
  }, [tenantSlug])

  useEffect(() => {
    if (open && activeTab === "library" && tenantSlug) {
      void fetchLibraryItems()
    }
  }, [open, activeTab, tenantSlug, fetchLibraryItems])

  const handleUpload = async () => {
    if (!uploadFile) return

    setUploading(true)
    try {
      const formData = new FormData()
      formData.append("files", uploadFile)

      const endpoint = tenantSlug ? `/api/tenant/${encodeURIComponent(tenantSlug)}/media` : "/api/admin/media/upload"
      const response = await fetch(endpoint, {
        method: "POST",
        body: formData,
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new Error(errorData.error || "Unggah berkas gagal")
      }

      const data = await response.json()
      const uploadedFile = tenantSlug ? data.media[0] : data

      selectMedia({
        url: uploadedFile.url,
        name: uploadedFile.originalName || uploadedFile.name,
        type: uploadFile.type.startsWith("image/") ? "image" : "file",
      })

      setUploadFile(null)
    } catch (error: any) {
      console.error("Error uploading:", error)
      toast.error(error?.message || "Gagal mengunggah berkas")
    } finally {
      setUploading(false)
    }
  }

  const handleUrlSubmit = () => {
    const url = imageUrl.trim()
    if (!url) return
    if (!isSafeHref(url)) {
      toast.error("URL tidak valid. Hanya tautan https://, http://, atau path relatif (/) yang diizinkan.")
      return
    }
    selectMedia({
      url,
      name: url.split("/").pop() || "URL Eksternal",
      type: mediaType === "file" ? "file" : "image",
    })
    setImageUrl("")
  }

  const filteredItems = libraryItems.filter((item) => {
    const typeMatch =
      mediaType === "both" ||
      (mediaType === "image" && item.type === "image") ||
      (mediaType === "file" && item.type === "file")
    return typeMatch && item.name.toLowerCase().includes(searchQuery.toLowerCase())
  })

  const isUploadedImage = uploadFile?.type.startsWith("image/")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="lg:max-w-5xl w-[92vw] h-[88vh] flex flex-col p-0 overflow-hidden rounded-2xl border-border/80 shadow-2xl bg-card">
        <DialogHeader className="p-5 pb-4 bg-muted/20 border-b border-border/70">
          <DialogTitle className="text-lg font-bold tracking-tight flex items-center gap-2">
            <ImageIcon className="h-5 w-5 text-primary" />
            Pustaka Media{" "}
            {tenantSlug && (
              <span className="text-xs text-muted-foreground font-mono font-normal">({tenantSlug})</span>
            )}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Pilih media dari pustaka, unggah berkas baru, atau masukkan tautan URL eksternal.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "library" | "upload" | "url")}
          className="flex-1 flex flex-col min-h-0"
        >
          <div className="px-5 pt-3 pb-3 border-b border-border/60 bg-card">
            <TabsList className="bg-muted/50 p-1 rounded-xl border border-border/60">
              {tenantSlug && (
                <TabsTrigger value="library" className="rounded-lg text-xs font-semibold">
                  <ImageIcon className="h-3.5 w-3.5 mr-1.5" />
                  Pustaka
                </TabsTrigger>
              )}
              <TabsTrigger value="upload" className="rounded-lg text-xs font-semibold">
                <Upload className="h-3.5 w-3.5 mr-1.5" />
                Unggah Baru
              </TabsTrigger>
              <TabsTrigger value="url" className="rounded-lg text-xs font-semibold">
                <Link className="h-3.5 w-3.5 mr-1.5" />
                Dari URL
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="flex-1 overflow-y-auto p-5 min-h-0">
            {/* Library Tab */}
            <TabsContent value="library" className="mt-0 outline-none h-full">
              <div className="space-y-4 h-full flex flex-col">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    aria-label="Cari aset berdasarkan nama berkas"
                    placeholder="Cari aset berdasarkan nama berkas..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10 h-10 bg-muted/30 border-border/80 rounded-xl text-xs"
                  />
                </div>

                {loading ? (
                  <div className="flex-1 flex items-center justify-center py-20">
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <Loader2 className="h-8 w-8 animate-spin text-primary" />
                      <p className="text-xs font-semibold">Memuat daftar aset...</p>
                    </div>
                  </div>
                ) : fetchError ? (
                  <div className="flex-1 flex items-center justify-center py-16">
                    <div role="alert" className="text-center space-y-3 max-w-xs">
                      <div className="w-12 h-12 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
                        <AlertCircle className="h-6 w-6" />
                      </div>
                      <p className="text-xs font-semibold text-foreground">{fetchError}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void fetchLibraryItems()}
                        className="rounded-xl text-xs font-bold gap-1.5"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Coba Lagi
                      </Button>
                    </div>
                  </div>
                ) : filteredItems.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-20">
                    <div className="text-center">
                      <div className="w-14 h-14 rounded-2xl bg-muted/60 border border-border/60 flex items-center justify-center mx-auto mb-3">
                        <ImageIcon className="h-7 w-7 text-muted-foreground/40" />
                      </div>
                      <p className="font-bold text-sm text-foreground">Tidak ada aset ditemukan</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Coba kata kunci lain atau unggah berkas baru.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                    {filteredItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={`Pilih ${item.name}`}
                        className="group relative aspect-square rounded-xl border border-border/80 overflow-hidden cursor-pointer hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-all bg-muted/20"
                        aria-pressed={isMulti ? selectedIds.includes(item.id) : undefined}
                        onClick={() => {
                          if (!isMulti) return selectMedia(item)
                          setSelectedIds((prev) =>
                            prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id],
                          )
                        }}
                      >
                        {isMulti && selectedIds.includes(item.id) && (
                          <span className="absolute top-1.5 right-1.5 z-10 h-6 w-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md">
                            <Check className="h-3.5 w-3.5" />
                          </span>
                        )}
                        {item.type === "image" ? (
                          <img
                            src={item.url}
                            alt={item.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <span className="w-full h-full flex flex-col items-center justify-center p-2">
                            <FileText className="h-9 w-9 text-muted-foreground/50" />
                            <span className="text-[10px] font-bold uppercase mt-2 text-muted-foreground">
                              {item.mimeType?.split("/")[1] || "FILE"}
                            </span>
                          </span>
                        )}
                        <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-visible:opacity-100 transition-opacity flex items-end p-2">
                          <span className="text-[10px] font-semibold text-white truncate w-full text-left">
                            {item.name}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </TabsContent>

            {/* Upload Tab */}
            <TabsContent value="upload" className="mt-0 outline-none">
              <div className="space-y-5">
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Pilih atau seret berkas untuk diunggah"
                  className={cn(
                    "border-2 border-dashed rounded-2xl p-10 text-center transition-all cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isDragging
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/60 hover:bg-muted/30",
                  )}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      fileInputRef.current?.click()
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setIsDragging(true)
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setIsDragging(false)
                    const file = e.dataTransfer.files?.[0]
                    if (file) setUploadFile(file)
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    accept={mediaType === "image" ? "image/*" : undefined}
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  />
                  {uploadFile ? (
                    <div className="space-y-4">
                      {isUploadedImage && previewObjectUrl ? (
                        <div className="relative w-44 h-44 mx-auto rounded-xl border border-border overflow-hidden">
                          <img
                            src={previewObjectUrl}
                            alt={uploadFile.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="w-16 h-16 bg-muted border border-border rounded-2xl flex items-center justify-center mx-auto">
                          <FileText className="h-8 w-8 text-primary" />
                        </div>
                      )}
                      <div>
                        <p className="font-bold text-sm truncate max-w-[300px] mx-auto">{uploadFile.name}</p>
                        <p className="text-[11px] font-medium text-muted-foreground mt-1">
                          {(uploadFile.size / 1024).toFixed(1)} KB &middot; {uploadFile.type || "berkas"}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          setUploadFile(null)
                        }}
                        className="text-xs text-destructive hover:bg-destructive/10 rounded-xl"
                      >
                        Hapus dan pilih berkas lain
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto group-hover:scale-105 transition-transform">
                        <Upload className="h-7 w-7 text-primary" />
                      </div>
                      <div className="space-y-1">
                        <p className="font-bold text-sm text-foreground">
                          Seret berkas ke sini atau klik untuk memilih
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {mediaType === "image"
                            ? `Format PNG, JPG, WEBP, atau GIF${sizeHint}`
                            : `Gambar atau dokumen${sizeHint}`}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <Button
                  type="button"
                  onClick={handleUpload}
                  disabled={!uploadFile || uploading}
                  className="w-full h-10 bg-primary text-primary-foreground hover:bg-primary/90 font-bold text-xs rounded-xl shadow-xs"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengunggah...
                    </>
                  ) : (
                    "Mulai Unggah"
                  )}
                </Button>
              </div>
            </TabsContent>

            {/* URL Tab */}
            <TabsContent value="url" className="mt-0 outline-none">
              <div className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="media-remote-url" className="text-xs font-bold text-foreground">
                    URL Media Eksternal
                  </Label>
                  <Input
                    id="media-remote-url"
                    placeholder="https://images.unsplash.com/photo-..."
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        handleUrlSubmit()
                      }
                    }}
                    className="h-10 bg-muted/30 border-border/80 rounded-xl text-xs"
                  />
                </div>

                <Button
                  type="button"
                  onClick={handleUrlSubmit}
                  disabled={!imageUrl.trim()}
                  className="w-full h-10 bg-primary text-primary-foreground hover:bg-primary/90 font-bold text-xs rounded-xl shadow-xs"
                >
                  Gunakan URL Ini
                </Button>

                <div className="p-4 bg-primary/5 border border-primary/20 rounded-xl flex gap-3 text-foreground">
                  <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Mengimpor dari URL akan menautkan media langsung dari sumber aslinya. Pastikan Anda memiliki izin yang sesuai untuk menggunakan media eksternal.
                  </p>
                </div>
              </div>
            </TabsContent>
          </div>
        </Tabs>

        <div className="p-3.5 bg-muted/20 border-t border-border/60 flex items-center justify-end gap-2">
          {isMulti && activeTab === "library" && (
            <Button
              type="button"
              size="sm"
              className="rounded-xl text-xs font-bold mr-auto sm:mr-0 sm:order-last"
              disabled={selectedIds.length === 0}
              onClick={() => {
                const picked = libraryItems
                  .filter((item) => selectedIds.includes(item.id))
                  .map(({ url, name, type }) => ({ url, name, type }))
                onSelectMultiple?.(picked)
                onOpenChange(false)
              }}
            >
              Gunakan {selectedIds.length > 0 ? `${selectedIds.length} ` : ""}Media Terpilih
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-xl text-xs font-bold"
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
