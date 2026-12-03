"use client"

import { Suspense, useState, useEffect, useRef, useCallback } from "react"
import { useSession } from "next-auth/react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import {
  Send,
  Plus,
  Loader2,
  LifeBuoy,
  Paperclip,
  X,
  FileText,
  ExternalLink,
  ArrowLeft,
  RotateCcw,
  RefreshCw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { ImageLightboxDialog } from "@/components/image-lightbox-dialog"
import { AdminPageSkeleton } from "@/components/admin/admin-page-skeleton"
import { cn } from "@/lib/utils"
import { safeHrefOrUndefined } from "@/lib/safe-href"
import { isSupportImageAttachment, extractSupportAttachmentLabel } from "@/lib/support-attachments-client"

function statusLabel(status: string): string {
  switch (status) {
    case "open":
      return "Menunggu CS"
    case "in_progress":
      return "Diproses"
    case "resolved":
      return "Selesai"
    case "closed":
      return "Ditutup"
    default:
      return status
  }
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "open":
      return "bg-primary/10 text-primary border-primary/25"
    case "in_progress":
      return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"
    case "resolved":
      return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
    case "closed":
      return "bg-muted text-muted-foreground border-border"
    default:
      return ""
  }
}

function TenantSupportContent() {
  const { data: session } = useSession()
  const { toast } = useToast()
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const tenantSlug = typeof params?.tenant === "string" ? params.tenant : ""
  const urlTicketId = searchParams.get("ticketId")

  const [loading, setLoading] = useState(true)
  const [tickets, setTickets] = useState<any[]>([])
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null)
  const [ticketDetailLoading, setTicketDetailLoading] = useState(false)
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [mobileShowThread, setMobileShowThread] = useState(false)

  // New ticket form
  const [newSubject, setNewSubject] = useState("")
  const [newCategory, setNewCategory] = useState("technical")
  const [newPriority, setNewPriority] = useState("normal")
  const [newInitialMsg, setNewInitialMsg] = useState("")
  const [createAttachments, setCreateAttachments] = useState<string[]>([])
  const [submittingTicket, setSubmittingTicket] = useState(false)

  // Reply state
  const [replyMessage, setReplyMessage] = useState("")
  const [replyAttachments, setReplyAttachments] = useState<string[]>([])
  const [sendingReply, setSendingReply] = useState(false)
  const [reopeningTicket, setReopeningTicket] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const createFileInputRef = useRef<HTMLInputElement>(null)
  const detailAbortRef = useRef<AbortController | null>(null)

  const fetchTicketDetail = useCallback(
    async (ticketId: string, syncUrl = true) => {
      if (!tenantSlug) return
      detailAbortRef.current?.abort()
      const controller = new AbortController()
      detailAbortRef.current = controller

      try {
        setTicketDetailLoading(true)
        setMobileShowThread(true)
        if (syncUrl && urlTicketId !== ticketId) {
          router.replace(`/dashboard/${tenantSlug}/support?ticketId=${encodeURIComponent(ticketId)}`, { scroll: false })
        }
        const res = await fetch(`/api/tenant/${tenantSlug}/support/${ticketId}`, { signal: controller.signal })
        if (res.ok) {
          const data = await res.json()
          setSelectedTicket(data.ticket)
        } else if (res.status === 404) {
          toast({ variant: "destructive", title: "Tidak Ditemukan", description: "Tiket tidak ditemukan." })
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          toast({ variant: "destructive", title: "Error", description: "Gagal memuat detail obrolan" })
        }
      } finally {
        if (!controller.signal.aborted) {
          setTicketDetailLoading(false)
        }
      }
    },
    [tenantSlug, router, toast, urlTicketId],
  )

  const fetchTickets = useCallback(
    async (autoSelect = false) => {
      if (!tenantSlug) return
      try {
        setLoading(true)
        const res = await fetch(`/api/tenant/${tenantSlug}/support`)
        if (res.ok) {
          const data = await res.json()
          const list: any[] = data.tickets || []
          setTickets(list)
          if (autoSelect) {
            if (urlTicketId) {
              fetchTicketDetail(urlTicketId, false)
            } else if (list.length > 0) {
              fetchTicketDetail(list[0].id, false)
            }
          }
        }
      } catch {
        toast({ variant: "destructive", title: "Error", description: "Gagal memuat tiket support" })
      } finally {
        setLoading(false)
      }
    },
    [tenantSlug, urlTicketId, fetchTicketDetail, toast],
  )

  useEffect(() => {
    if (tenantSlug) {
      fetchTickets(true)
    }
    return () => detailAbortRef.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantSlug])

  // Sync if URL query ?ticketId=... changes (e.g. clicking an email link while already open)
  useEffect(() => {
    if (urlTicketId && selectedTicket?.id !== urlTicketId && tenantSlug) {
      fetchTicketDetail(urlTicketId, false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTicketId, tenantSlug])

  const fetchTicketsRef = useRef(fetchTickets)
  useEffect(() => {
    fetchTicketsRef.current = fetchTickets
  }, [fetchTickets])

  // Live Stream SSE connection for active ticket
  useEffect(() => {
    if (!selectedTicket?.id || !tenantSlug) return

    const activeId = selectedTicket.id
    const eventSource = new EventSource(`/api/tenant/${tenantSlug}/support/${activeId}/stream`)

    eventSource.addEventListener("message", (event) => {
      try {
        const newMsg = JSON.parse(event.data)
        if (newMsg && newMsg.id) {
          setSelectedTicket((prev: any) => {
            if (!prev || prev.id !== activeId) return prev
            const exists = prev.messages?.some((m: any) => m.id === newMsg.id)
            if (exists) return prev
            return {
              ...prev,
              messages: [...(prev.messages || []), newMsg],
            }
          })
          fetchTicketsRef.current(false)
        }
      } catch {
        // silent parse error
      }
    })

    return () => {
      eventSource.close()
    }
  }, [selectedTicket?.id, tenantSlug])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [selectedTicket?.messages?.length])

  const handleFileUpload = async (file: File, target: "create" | "reply") => {
    try {
      setUploadingFile(true)
      const formData = new FormData()
      formData.append("file", file)

      const res = await fetch("/api/support/upload", {
        method: "POST",
        body: formData,
      })

      const data = await res.json().catch(() => ({}))
      if (res.ok && data.url) {
        toast({ title: "Berkas Terunggah", description: `${file.name} siap dikirim.` })
        if (target === "create") {
          setCreateAttachments((prev) => [...prev, data.url])
        } else {
          setReplyAttachments((prev) => [...prev, data.url])
        }
      } else {
        toast({ variant: "destructive", title: "Upload Gagal", description: data.error || "Gagal mengunggah gambar/berkas" })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Error", description: e.message })
    } finally {
      setUploadingFile(false)
      if (target === "create" && createFileInputRef.current) {
        createFileInputRef.current.value = ""
      }
      if (target === "reply" && fileInputRef.current) {
        fileInputRef.current.value = ""
      }
    }
  }

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newSubject.trim() || !newInitialMsg.trim()) return

    try {
      setSubmittingTicket(true)
      const res = await fetch(`/api/tenant/${tenantSlug}/support`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: newSubject,
          category: newCategory,
          priority: newPriority,
          initialMessage: newInitialMsg,
          attachments: createAttachments,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.success) {
        toast({ title: "Tiket Terkirim", description: "Tim IT SaCMS telah menerima tiket bantuan Anda." })
        setIsCreateOpen(false)
        setNewSubject("")
        setNewInitialMsg("")
        setCreateAttachments([])
        setSelectedTicket(data.ticket)
        setMobileShowThread(true)
        fetchTickets(false)
      } else {
        toast({ variant: "destructive", title: "Gagal Mengirim", description: data.error || "Gagal membuat tiket" })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Error", description: e.message })
    } finally {
      setSubmittingTicket(false)
    }
  }

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault()
    if ((!replyMessage.trim() && replyAttachments.length === 0) || !selectedTicket) return

    try {
      setSendingReply(true)
      const res = await fetch(`/api/tenant/${tenantSlug}/support/${selectedTicket.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: replyMessage.trim() || "(Lampiran Berkas)",
          attachments: replyAttachments,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.success) {
        setReplyMessage("")
        setReplyAttachments([])
        setSelectedTicket((prev: any) => ({
          ...prev,
          status: prev?.status === "resolved" ? "open" : prev?.status,
          messages: [...(prev?.messages || []), data.message],
        }))
        fetchTickets(false)
      } else {
        toast({ variant: "destructive", title: "Gagal Kirim", description: data.error || "Gagal mengirim pesan" })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Error", description: e.message })
    } finally {
      setSendingReply(false)
    }
  }

  const handleReopenTicket = async () => {
    if (!selectedTicket || reopeningTicket) return
    try {
      setReopeningTicket(true)
      const res = await fetch(`/api/tenant/${tenantSlug}/support/${selectedTicket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "open" }),
      })
      if (res.ok) {
        toast({ title: "Tiket Dibuka Kembali", description: "Anda dapat melanjutkan percakapan dengan Tim IT SaCMS." })
        setSelectedTicket((prev: any) => ({ ...prev, status: "open" }))
        fetchTickets(false)
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ variant: "destructive", title: "Gagal", description: data.error || "Tidak bisa membuka kembali tiket" })
      }
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Gagal menghubungi server" })
    } finally {
      setReopeningTicket(false)
    }
  }

  if (loading && tickets.length === 0) {
    return (
      <div className="p-6">
        <AdminPageSkeleton layout="dashboard" />
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col h-[calc(100vh-3.5rem)] md:h-screen overflow-hidden p-4 md:p-6 gap-4 md:gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shrink-0">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-black tracking-tight text-foreground">Bantuan &amp; IT Support</h1>
            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold rounded-full">
              Live Hub
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Komunikasi langsung dengan tim teknis SaCMS.
          </p>
        </div>

        <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
          <DialogTrigger asChild>
            <Button className="rounded-xl text-xs font-bold gap-1.5 h-9 shadow-xs">
              <Plus className="h-4 w-4" /> Buat Tiket Baru
            </Button>
          </DialogTrigger>
          <DialogContent className="rounded-2xl border-border bg-card sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">Buat Tiket Bantuan Baru</DialogTitle>
              <DialogDescription className="text-xs">
                Sampaikan kendala atau pertanyaan ke tim teknis.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCreateTicket} className="space-y-3.5 pt-2">
              <div className="space-y-1">
                <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Subjek / Masalah</Label>
                <Input
                  placeholder="Contoh: Kendala verifikasi DNS custom domain"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  required
                  className="h-9 rounded-xl text-xs bg-muted/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Kategori</Label>
                  <Select value={newCategory} onValueChange={setNewCategory}>
                    <SelectTrigger className="h-9 rounded-xl text-xs bg-muted/20"><SelectValue /></SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="technical" className="text-xs">Teknis &amp; CMS</SelectItem>
                      <SelectItem value="infrastructure" className="text-xs">Dedicated Database / Storage</SelectItem>
                      <SelectItem value="domain" className="text-xs">Custom Domain &amp; SSL</SelectItem>
                      <SelectItem value="billing" className="text-xs">Billing &amp; Subscription</SelectItem>
                      <SelectItem value="general" className="text-xs">Pertanyaan Umum</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Prioritas</Label>
                  <Select value={newPriority} onValueChange={setNewPriority}>
                    <SelectTrigger className="h-9 rounded-xl text-xs bg-muted/20"><SelectValue /></SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="low" className="text-xs">Rendah</SelectItem>
                      <SelectItem value="normal" className="text-xs">Normal</SelectItem>
                      <SelectItem value="high" className="text-xs">Tinggi</SelectItem>
                      <SelectItem value="urgent" className="text-xs text-destructive font-bold">Mendesak (Server Down)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Detail Pertanyaan / Kendala</Label>
                <Textarea
                  placeholder="Jelaskan kendala Anda secara rinci..."
                  value={newInitialMsg}
                  onChange={(e) => setNewInitialMsg(e.target.value)}
                  required
                  rows={4}
                  className="rounded-xl text-xs bg-muted/20 resize-none"
                />
              </div>

              {/* Attachments Section */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Lampiran / Screenshot Error</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => createFileInputRef.current?.click()}
                    disabled={uploadingFile || createAttachments.length >= 5}
                    className="h-7 text-[11px] rounded-lg gap-1 border-dashed"
                  >
                    <Paperclip className="h-3 w-3" />
                    {uploadingFile ? "Mengunggah..." : "Tambah Foto/File"}
                  </Button>
                  <input
                    ref={createFileInputRef}
                    type="file"
                    accept="image/*,.pdf,.txt,.log,.json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) handleFileUpload(file, "create")
                    }}
                  />
                </div>

                {createAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {createAttachments.map((url, idx) => (
                      <div key={idx} className="relative group rounded-xl border border-border bg-muted/30 p-1 flex items-center gap-1.5 pr-2">
                        {isSupportImageAttachment(url) ? (
                          <img src={url} alt="thumbnail" className="w-8 h-8 rounded-lg object-cover" />
                        ) : (
                          <FileText className="w-6 h-6 text-primary ml-1" />
                        )}
                        <span className="text-[10px] font-mono truncate max-w-[110px]">
                          {extractSupportAttachmentLabel(url)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCreateAttachments((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-0.5 hover:bg-destructive/15 text-destructive rounded-md"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)} className="rounded-xl text-xs h-9">
                  Batal
                </Button>
                <Button type="submit" disabled={submittingTicket} className="rounded-xl text-xs font-bold h-9 shadow-xs">
                  {submittingTicket && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                  Kirim Tiket
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Main Split-Pane */}
      <div className="flex-1 flex overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs">
        {/* Left: Ticket List */}
        <div
          className={cn(
            "w-full md:w-80 border-r border-border/60 flex-col bg-muted/10 shrink-0",
            mobileShowThread ? "hidden md:flex" : "flex",
          )}
        >
          <div className="p-3.5 border-b border-border/40 text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex justify-between items-center">
            <span>Riwayat Tiket ({tickets.length})</span>
            <Button variant="ghost" size="sm" onClick={() => fetchTickets(false)} className="h-6 px-1.5 text-[10px] gap-1">
              <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
              Refresh
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border/40">
            {tickets.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                Belum ada tiket support. Klik &ldquo;Buat Tiket Baru&rdquo; untuk memulai percakapan.
              </div>
            ) : (
              tickets.map((t) => {
                const isSelected = selectedTicket?.id === t.id
                return (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => fetchTicketDetail(t.id)}
                    className={cn(
                      "w-full text-left p-3.5 cursor-pointer transition-all hover:bg-muted/40",
                      isSelected && "bg-primary/10 border-l-4 border-l-primary",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <Badge variant="outline" className={cn("text-[9px] px-1.5 py-0 font-bold", statusBadgeClass(t.status))}>
                        {statusLabel(t.status)}
                      </Badge>
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(t.updatedAt).toLocaleDateString("id-ID", { month: "short", day: "numeric" })}
                      </span>
                    </div>
                    <h4 className="text-xs font-bold text-foreground line-clamp-1">{t.subject}</h4>
                    <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5 italic">
                      &ldquo;{t.messages?.[0]?.message || "..."}&rdquo;
                    </p>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Right: Live Chat Screen */}
        <div className={cn("flex-1 flex-col bg-background min-w-0", mobileShowThread ? "flex" : "hidden md:flex")}>
          {ticketDetailLoading ? (
            <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-primary" /> Membuka percakapan...
            </div>
          ) : selectedTicket ? (
            <>
              {/* Header */}
              <div className="p-4 border-b border-border/60 bg-card flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 md:hidden shrink-0"
                    onClick={() => setMobileShowThread(false)}
                    aria-label="Kembali ke daftar tiket"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-foreground truncate">{selectedTicket.subject}</h3>
                      <Badge variant="outline" className="text-[10px] font-mono capitalize">
                        {selectedTicket.category}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Tiket #{selectedTicket.id.slice(-6)} • Diperbarui: {new Date(selectedTicket.updatedAt).toLocaleTimeString("id-ID")}
                    </p>
                  </div>
                </div>

                <Badge variant="outline" className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0", statusBadgeClass(selectedTicket.status))}>
                  {statusLabel(selectedTicket.status)}
                </Badge>
              </div>

              {/* Messages Stream */}
              <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-3.5 bg-muted/5">
                {selectedTicket.messages?.map((msg: any) => {
                  const isAdmin = msg.senderRole === "admin"
                  const isMe = msg.senderId === session?.user?.id
                  const attachments: string[] = Array.isArray(msg.attachments) ? msg.attachments : []

                  return (
                    <div
                      key={msg.id}
                      className={cn(
                        "flex flex-col max-w-[85%] md:max-w-[75%] rounded-2xl p-3.5 text-xs leading-relaxed shadow-2xs",
                        isAdmin
                          ? "bg-card border border-primary/25 text-foreground mr-auto rounded-tl-xs"
                          : isMe
                          ? "bg-primary text-primary-foreground ml-auto rounded-tr-xs"
                          : "bg-muted text-foreground mr-auto rounded-tl-xs",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3 text-[10px] font-bold mb-1 opacity-80">
                        <span>
                          {isAdmin
                            ? msg.senderName
                              ? `${msg.senderName} (Tim IT SaCMS)`
                              : "Tim IT SaCMS"
                            : isMe
                            ? "Anda"
                            : msg.senderName || "Anggota Tim"}
                        </span>
                        <span>{new Date(msg.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{msg.message}</p>

                      {attachments.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-2 pt-1.5 border-t border-current/10">
                          {attachments.map((url, i) => {
                            const safeUrl = safeHrefOrUndefined(url)
                            if (!safeUrl) return null
                            if (isSupportImageAttachment(safeUrl)) {
                              return (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => setPreviewImageUrl(safeUrl)}
                                  className="group relative block overflow-hidden rounded-xl border border-current/20 bg-background/20 transition-all hover:scale-[1.02] cursor-pointer text-left"
                                >
                                  <div className="relative">
                                    <img src={safeUrl} alt="attachment" className="max-h-48 max-w-xs object-cover rounded-xl" />
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white">
                                      <span className="text-[11px] font-bold">Lihat Gambar</span>
                                    </div>
                                  </div>
                                </button>
                              )
                            }

                            return (
                              <a
                                key={i}
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group relative block overflow-hidden rounded-xl border border-current/20 bg-background/20 transition-all hover:bg-background/30"
                              >
                                <div className="flex items-center gap-2 p-2 px-3 text-[11px] font-mono">
                                  <FileText className="h-4 w-4 shrink-0" />
                                  <span className="truncate max-w-[160px]">{extractSupportAttachmentLabel(safeUrl)}</span>
                                  <ExternalLink className="h-3 w-3 ml-1 shrink-0" />
                                </div>
                              </a>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Reply Form or Closed Banner */}
              <div className="p-4 border-t border-border/60 bg-card space-y-2">
                {selectedTicket.status === "closed" ? (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
                    <span className="text-muted-foreground">
                      Tiket ini sudah ditutup. Buka kembali jika Anda masih membutuhkan bantuan.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleReopenTicket}
                      disabled={reopeningTicket}
                      className="h-8 text-xs rounded-lg gap-1.5 shrink-0"
                    >
                      {reopeningTicket ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                      Buka Kembali
                    </Button>
                  </div>
                ) : (
                  <>
                    {replyAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pb-1">
                        {replyAttachments.map((url, idx) => (
                          <div key={idx} className="relative rounded-xl border border-border bg-muted/40 p-1 flex items-center gap-1.5 pr-2">
                            {isSupportImageAttachment(url) ? (
                              <img src={url} alt="thumbnail" className="w-8 h-8 rounded-lg object-cover" />
                            ) : (
                              <FileText className="w-6 h-6 text-primary ml-1" />
                            )}
                            <span className="text-[10px] font-mono truncate max-w-[120px]">
                              {extractSupportAttachmentLabel(url)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setReplyAttachments((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-0.5 hover:bg-destructive/15 text-destructive rounded-md"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <form onSubmit={handleSendReply} className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploadingFile || sendingReply || replyAttachments.length >= 5}
                        className="h-10 w-10 rounded-xl shrink-0 text-muted-foreground hover:text-foreground"
                        title="Lampirkan Screenshot atau File"
                      >
                        {uploadingFile ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <Paperclip className="h-4 w-4" />}
                      </Button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,.pdf,.txt,.log,.json"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) handleFileUpload(file, "reply")
                        }}
                      />

                      <Input
                        placeholder="Ketik balasan untuk Tim IT SaCMS..."
                        value={replyMessage}
                        onChange={(e) => setReplyMessage(e.target.value)}
                        disabled={sendingReply}
                        className="h-10 rounded-xl text-xs bg-muted/20 flex-1"
                      />
                      <Button
                        type="submit"
                        disabled={sendingReply || (!replyMessage.trim() && replyAttachments.length === 0)}
                        className="h-10 px-5 rounded-xl text-xs font-bold shadow-xs gap-1.5"
                      >
                        {sendingReply ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        Kirim
                      </Button>
                    </form>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-muted-foreground">
              <LifeBuoy className="h-12 w-12 mb-3 text-muted-foreground/30" />
              <h3 className="text-sm font-bold text-foreground mb-1">Pilih Tiket Bantuan</h3>
              <p className="text-xs max-w-sm">
                Pilih salah satu tiket di sebelah kiri untuk melihat pesan atau buat tiket baru.
              </p>
            </div>
          )}
        </div>
      </div>

      <ImageLightboxDialog
        imageUrl={previewImageUrl}
        onOpenChange={(open) => !open && setPreviewImageUrl(null)}
      />
    </div>
  )
}

export default function TenantSupportPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <AdminPageSkeleton layout="dashboard" />
        </div>
      }
    >
      <TenantSupportContent />
    </Suspense>
  )
}
