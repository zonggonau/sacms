"use client"

import { Suspense, useState, useEffect, useRef, useCallback } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import {
  Headphones,
  Search,
  Send,
  CheckCircle2,
  Building2,
  Loader2,
  RefreshCw,
  Sparkles,
  Paperclip,
  FileText,
  ExternalLink,
  X,
  ArrowLeft,
  PanelRight,
  RotateCcw,
  MessageSquareText,
  Globe,
  Database,
  ChevronLeft,
  ChevronRight,
  Wand2,
  AlertTriangle,
  Clock,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useToast } from "@/hooks/use-toast"
import { ImageLightboxDialog } from "@/components/image-lightbox-dialog"
import { AdminPageSkeleton } from "@/components/admin/admin-page-skeleton"
import { cn } from "@/lib/utils"
import { safeHrefOrUndefined } from "@/lib/safe-href"
import { isSupportImageAttachment, extractSupportAttachmentLabel } from "@/lib/support-attachments-client"

interface AiTriageResult {
  summaryBullets: string[]
  sentiment: "calm" | "frustrated" | "urgent"
  suggestedCategory: string
  suggestedPriority: string
  actionItems: string[]
}

const CANNED_RESPONSES: Array<{ id: string; title: string; category: string; body: string }> = [
  {
    id: "dns-setup",
    title: "Panduan DNS Custom Domain (A / CNAME)",
    category: "Domain",
    body: "Halo, untuk menghubungkan custom domain di SaCMS pastikan konfigurasi DNS Anda sudah sesuai:\n\n• Root / Apex domain (contoh: domainanda.com): tambahkan A Record host @ ke 161.97.100.1\n• Subdomain (contoh: app.domainanda.com): tambahkan CNAME Record ke cname.sacms.cloud\n• Verifikasi kepemilikan: tambahkan TXT Record _sacms-challenge sesuai token di menu Infrastructure → Domains\n\nPropagasi DNS umumnya memakan waktu 5–30 menit. Silakan informasikan nama domain Anda jika masih belum terverifikasi.",
  },
  {
    id: "ssl-provisioning",
    title: "Status Sertifikat SSL Custom Domain",
    category: "Domain",
    body: "Halo, sertifikat SSL akan diterbitkan otomatis setelah record DNS (A/CNAME dan TXT _sacms-challenge) terverifikasi. Jika menggunakan Cloudflare, pastikan mode proxy (awan oranye) dimatikan sementara (DNS Only) saat proses penerbitan SSL berlangsung.",
  },
  {
    id: "billing-midtrans",
    title: "Verifikasi Pembayaran & Midtrans Billing",
    category: "Billing",
    body: "Halo, terima kasih telah menghubungi kami terkait billing. Mohon bantuannya untuk mengirimkan Order ID atau screenshot bukti pembayaran Midtrans Anda agar tim kami dapat segera memverifikasi status langganan workspace Anda.",
  },
  {
    id: "byodb-storage",
    title: "Bantuan Dedicated Database (BYODB) / Storage",
    category: "Infrastruktur",
    body: "Halo, terkait konfigurasi Dedicated Database / Storage:\n\n1. Pastikan connection string PostgreSQL menggunakan SSL (?sslmode=require) dan IP server SaCMS sudah diizinkan pada firewall database Anda.\n2. Setelah koneksi aktif, skema tabel dapat disinkronkan melalui menu Infrastructure.\n\nJika muncul pesan error spesifik, silakan lampirkan screenshot atau log errornya di sini agar kami bantu cek lebih lanjut.",
  },
  {
    id: "closing-resolved",
    title: "Konfirmasi Penyelesaian Tiket",
    category: "Penutup",
    body: "Halo, kendala yang Anda laporkan sudah kami tindak lanjuti. Silakan dicoba kembali dan konfirmasikan apakah semuanya sudah berjalan normal. Jika masih ada pertanyaan lain, jangan ragu untuk membalas tiket ini ya!",
  },
]

function formatRelativeAge(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime()
  const mins = Math.max(0, Math.floor(diffMs / 60_000))
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}j`
  const days = Math.floor(hrs / 24)
  return `${days}h`
}

function statusBadgeMeta(status: string): { label: string; className: string } {
  switch (status) {
    case "open":
      return { label: "Baru", className: "bg-primary/10 text-primary border-primary/25" }
    case "in_progress":
      return { label: "Diproses", className: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25" }
    case "resolved":
      return { label: "Selesai", className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25" }
    case "closed":
      return { label: "Ditutup", className: "bg-muted text-muted-foreground border-border" }
    default:
      return { label: status, className: "bg-muted text-muted-foreground border-border" }
  }
}

function priorityBadgeClass(priority: string): string {
  switch (priority) {
    case "urgent":
      return "bg-destructive/15 text-destructive border-destructive/30"
    case "high":
      return "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
    case "low":
      return "bg-muted text-muted-foreground border-border"
    default:
      return "bg-secondary text-secondary-foreground border-border"
  }
}

function sentimentMeta(sentiment: AiTriageResult["sentiment"]): { label: string; className: string } {
  switch (sentiment) {
    case "urgent":
      return { label: "Mendesak", className: "bg-destructive/15 text-destructive border-destructive/30" }
    case "frustrated":
      return { label: "Frustrasi", className: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30" }
    default:
      return { label: "Tenang", className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30" }
  }
}

function AdminSupportContent() {
  const { data: session } = useSession()
  const { toast } = useToast()
  const router = useRouter()
  const searchParams = useSearchParams()
  const urlTicketId = searchParams.get("ticketId")

  const [initialLoaded, setInitialLoaded] = useState(false)
  const [listLoading, setListLoading] = useState(true)
  const [tickets, setTickets] = useState<any[]>([])
  const [summary, setSummary] = useState({ total: 0, open: 0, inProgress: 0, resolved: 0, urgent: 0 })
  const [pagination, setPagination] = useState({ page: 1, limit: 30, total: 0, totalPages: 1 })
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null)
  const [ticketDetailLoading, setTicketDetailLoading] = useState(false)

  // Responsive layout state
  const [mobileShowThread, setMobileShowThread] = useState(false)
  const [showInspector, setShowInspector] = useState(true)
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false)

  // Filters
  const [searchInput, setSearchInput] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [categoryFilter, setCategoryFilter] = useState("all")
  const [priorityFilter, setPriorityFilter] = useState("all")
  const [page, setPage] = useState(1)

  // Reply state
  const [replyMessage, setReplyMessage] = useState("")
  const [replyAttachments, setReplyAttachments] = useState<string[]>([])
  const [uploadingFile, setUploadingFile] = useState(false)
  const [sendingReply, setSendingReply] = useState(false)
  const [updatingMeta, setUpdatingMeta] = useState(false)
  const [cannedOpen, setCannedOpen] = useState(false)
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)

  // AI Copilot state
  const [aiTriageMap, setAiTriageMap] = useState<Record<string, AiTriageResult>>({})
  const [loadingTriage, setLoadingTriage] = useState(false)
  const [loadingDraft, setLoadingDraft] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const detailAbortRef = useRef<AbortController | null>(null)

  // Debounce search input (300ms) and reset page
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  const fetchTickets = useCallback(async () => {
    try {
      setListLoading(true)
      const params = new URLSearchParams()
      if (statusFilter !== "all") params.set("status", statusFilter)
      if (categoryFilter !== "all") params.set("category", categoryFilter)
      if (priorityFilter !== "all") params.set("priority", priorityFilter)
      if (debouncedSearch) params.set("search", debouncedSearch)
      params.set("page", String(page))
      params.set("limit", "30")

      const res = await fetch(`/api/admin/support?${params.toString()}`)
      if (res.ok) {
        const data = await res.json()
        setTickets(data.tickets || [])
        setSummary(data.summary || { total: 0, open: 0, inProgress: 0, resolved: 0, urgent: 0 })
        if (data.pagination) setPagination(data.pagination)
      } else if (res.status === 403) {
        toast({ variant: "destructive", title: "Akses Ditolak", description: "Role Anda tidak punya izin melihat tiket support." })
      } else {
        toast({ variant: "destructive", title: "Gagal Memuat", description: `Server mengembalikan status ${res.status}.` })
      }
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Gagal memuat tiket support" })
    } finally {
      setListLoading(false)
      setInitialLoaded(true)
    }
  }, [statusFilter, categoryFilter, priorityFilter, debouncedSearch, page, toast])

  // Latest ref so SSE listener never calls a stale closure
  const fetchTicketsRef = useRef(fetchTickets)
  useEffect(() => {
    fetchTicketsRef.current = fetchTickets
  }, [fetchTickets])

  const fetchTicketDetail = useCallback(
    async (ticketId: string, syncUrl = true) => {
      detailAbortRef.current?.abort()
      const controller = new AbortController()
      detailAbortRef.current = controller

      try {
        setTicketDetailLoading(true)
        setMobileShowThread(true)
        if (syncUrl && urlTicketId !== ticketId) {
          router.replace(`/admin/support?ticketId=${encodeURIComponent(ticketId)}`, { scroll: false })
        }
        const res = await fetch(`/api/admin/support/${ticketId}`, { signal: controller.signal })
        if (res.ok) {
          const data = await res.json()
          setSelectedTicket(data.ticket)
          // Clear unread counter locally for this ticket
          setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, unreadCount: 0 } : t)))
        } else {
          toast({ variant: "destructive", title: "Gagal Memuat", description: `Tidak bisa membuka tiket ini (HTTP ${res.status}).` })
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          toast({ variant: "destructive", title: "Error", description: "Gagal memuat detail tiket" })
        }
      } finally {
        if (!controller.signal.aborted) {
          setTicketDetailLoading(false)
        }
      }
    },
    [router, toast, urlTicketId],
  )

  useEffect(() => {
    fetchTickets()
  }, [fetchTickets])

  useEffect(() => {
    return () => detailAbortRef.current?.abort()
  }, [])

  // Deep-link sync (?ticketId=...)
  useEffect(() => {
    if (urlTicketId && selectedTicket?.id !== urlTicketId) {
      fetchTicketDetail(urlTicketId, false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTicketId])

  // Live Stream SSE connection for active ticket
  useEffect(() => {
    if (!selectedTicket?.id) return

    const activeId = selectedTicket.id
    const eventSource = new EventSource(`/api/admin/support/${activeId}/stream`)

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
          fetchTicketsRef.current()
        }
      } catch {
        // silent parse error
      }
    })

    return () => {
      eventSource.close()
    }
  }, [selectedTicket?.id])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [selectedTicket?.messages?.length])

  const handleFileUpload = async (file: File) => {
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
        setReplyAttachments((prev) => [...prev, data.url])
      } else {
        toast({ variant: "destructive", title: "Upload Gagal", description: data.error || "Gagal mengunggah berkas" })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Error", description: e.message })
    } finally {
      setUploadingFile(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const handleSendReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if ((!replyMessage.trim() && replyAttachments.length === 0) || !selectedTicket || sendingReply) return

    try {
      setSendingReply(true)
      const res = await fetch(`/api/admin/support/${selectedTicket.id}`, {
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
          status: data.ticketStatus || prev?.status,
          messages: [...(prev?.messages || []), data.message],
        }))
        fetchTickets()
      } else {
        toast({ variant: "destructive", title: "Gagal Kirim", description: data.error || "Gagal mengirim balasan" })
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Error", description: e.message })
    } finally {
      setSendingReply(false)
    }
  }

  const handleUpdateTicketMeta = async (patch: { status?: string; priority?: string }) => {
    if (!selectedTicket || updatingMeta) return
    try {
      setUpdatingMeta(true)
      const res = await fetch(`/api/admin/support/${selectedTicket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      })
      if (res.ok) {
        toast({
          title: "Tiket Diperbarui",
          description: patch.status
            ? `Status diubah ke ${statusBadgeMeta(patch.status).label}`
            : `Prioritas diubah ke ${patch.priority}`,
        })
        setSelectedTicket((prev: any) => ({ ...prev, ...patch }))
        fetchTickets()
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ variant: "destructive", title: "Gagal", description: data.error || `HTTP ${res.status}` })
      }
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Gagal memperbarui tiket" })
    } finally {
      setUpdatingMeta(false)
    }
  }

  const handleRunAiTriage = async () => {
    if (!selectedTicket || loadingTriage) return
    try {
      setLoadingTriage(true)
      const res = await fetch(`/api/admin/support/${selectedTicket.id}/ai-assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "triage" }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || `Gagal menjalankan AI Triage (HTTP ${res.status})`)
      }
      setAiTriageMap((prev) => ({ ...prev, [selectedTicket.id]: data.triage }))
      toast({ title: "AI Triage Selesai", description: "Ringkasan dan rekomendasi prioritas siap ditinjau." })
    } catch (err: any) {
      toast({ variant: "destructive", title: "AI Triage Gagal", description: err.message })
    } finally {
      setLoadingTriage(false)
    }
  }

  const handleGenerateAiDraft = async () => {
    if (!selectedTicket || loadingDraft) return
    try {
      setLoadingDraft(true)
      const res = await fetch(`/api/admin/support/${selectedTicket.id}/ai-assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "draft_reply" }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || `Gagal membuat draf balasan AI (HTTP ${res.status})`)
      }
      if (data.draftReply) {
        setReplyMessage(data.draftReply)
        toast({
          title: "Draf AI Siap Ditinjau",
          description: "Silakan periksa dan sesuaikan draf sebelum menekan tombol Balas Tiket.",
        })
      }
    } catch (err: any) {
      toast({ variant: "destructive", title: "Bantu Jawab AI Gagal", description: err.message })
    } finally {
      setLoadingDraft(false)
    }
  }

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile()
        if (file) {
          e.preventDefault()
          handleFileUpload(file)
          break
        }
      }
    }
  }

  if (!initialLoaded && listLoading) {
    return (
      <div className="p-6">
        <AdminPageSkeleton layout="dashboard" />
      </div>
    )
  }

  const activeTriage = selectedTicket ? aiTriageMap[selectedTicket.id] : undefined

  return (
    <div className="flex-1 flex flex-col h-[calc(100vh-3.5rem)] md:h-screen overflow-hidden p-4 md:p-6 gap-4">
      {/* Header & Global KPI Summary */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 shrink-0">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-black tracking-tight text-foreground">Support &amp; Helpdesk CS</h1>
            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/25 text-[10px] font-bold rounded-full">
              Live Hub
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Pusat tiket support real-time dengan AI Triage &amp; Copilot balasan.
          </p>
        </div>

        {/* Global KPI Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setStatusFilter("open"); setPage(1) }}
            className={cn(
              "px-3 py-1.5 rounded-xl bg-card border text-xs flex items-center gap-2 transition-colors hover:border-primary/50",
              statusFilter === "open" ? "border-primary bg-primary/5" : "border-border/80",
            )}
          >
            <span className="h-2 w-2 rounded-full bg-primary" />
            <span className="font-bold text-foreground">{summary.open} Menunggu CS</span>
          </button>
          <button
            type="button"
            onClick={() => { setStatusFilter("in_progress"); setPage(1) }}
            className={cn(
              "px-3 py-1.5 rounded-xl bg-card border text-xs flex items-center gap-2 transition-colors hover:border-amber-500/50",
              statusFilter === "in_progress" ? "border-amber-500 bg-amber-500/5" : "border-border/80",
            )}
          >
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            <span className="font-bold text-foreground">{summary.inProgress} Diproses</span>
          </button>
          <button
            type="button"
            onClick={() => { setPriorityFilter(priorityFilter === "urgent" ? "all" : "urgent"); setStatusFilter("all"); setPage(1) }}
            className={cn(
              "px-3 py-1.5 rounded-xl bg-card border text-xs flex items-center gap-2 transition-colors hover:border-destructive/50",
              priorityFilter === "urgent" ? "border-destructive bg-destructive/10" : "border-border/80",
            )}
          >
            <span className="h-2 w-2 rounded-full bg-destructive" />
            <span className="font-bold text-destructive">{summary.urgent} Mendesak Aktif</span>
          </button>
        </div>
      </div>

      {/* Main 3-Pane Helpdesk Shell */}
      <div className="flex-1 flex overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs min-h-0">
        {/* Pane 1: Ticket Queue */}
        <div
          className={cn(
            "w-full md:w-80 lg:w-96 border-r border-border/60 flex-col bg-muted/10 shrink-0 min-h-0",
            mobileShowThread ? "hidden md:flex" : "flex",
          )}
        >
          {/* Filter Bar */}
          <div className="p-3 border-b border-border/60 space-y-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Cari subjek, owner, workspace..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="pl-8 pr-7 h-8.5 rounded-xl text-xs bg-card border-border/80"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput("")}
                    aria-label="Hapus pencarian"
                    className="absolute right-2 top-2 p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8.5 w-8.5 rounded-xl shrink-0"
                onClick={fetchTickets}
                disabled={listLoading}
                title="Refresh daftar tiket"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", listLoading && "animate-spin")} />
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1) }}>
                <SelectTrigger className="h-8 rounded-xl text-[11px] bg-card px-2"><SelectValue placeholder="Status" /></SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all" className="text-xs">Semua Status</SelectItem>
                  <SelectItem value="open" className="text-xs">Menunggu CS</SelectItem>
                  <SelectItem value="in_progress" className="text-xs">Diproses</SelectItem>
                  <SelectItem value="resolved" className="text-xs">Selesai</SelectItem>
                  <SelectItem value="closed" className="text-xs">Ditutup</SelectItem>
                </SelectContent>
              </Select>

              <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v); setPage(1) }}>
                <SelectTrigger className="h-8 rounded-xl text-[11px] bg-card px-2"><SelectValue placeholder="Kategori" /></SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all" className="text-xs">Semua Kat.</SelectItem>
                  <SelectItem value="general" className="text-xs">Umum</SelectItem>
                  <SelectItem value="technical" className="text-xs">Teknis &amp; CMS</SelectItem>
                  <SelectItem value="infrastructure" className="text-xs">DB / Storage</SelectItem>
                  <SelectItem value="domain" className="text-xs">Domain &amp; SSL</SelectItem>
                  <SelectItem value="billing" className="text-xs">Billing</SelectItem>
                </SelectContent>
              </Select>

              <Select value={priorityFilter} onValueChange={(v) => { setPriorityFilter(v); setPage(1) }}>
                <SelectTrigger className="h-8 rounded-xl text-[11px] bg-card px-2"><SelectValue placeholder="Prioritas" /></SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all" className="text-xs">Semua Prior.</SelectItem>
                  <SelectItem value="urgent" className="text-xs">Mendesak</SelectItem>
                  <SelectItem value="high" className="text-xs">Tinggi</SelectItem>
                  <SelectItem value="normal" className="text-xs">Normal</SelectItem>
                  <SelectItem value="low" className="text-xs">Rendah</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Ticket Feed */}
          <div className="flex-1 overflow-y-auto divide-y divide-border/40">
            {listLoading && tickets.length === 0 ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" /> Memuat antrean tiket...
              </div>
            ) : tickets.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                Tidak ada tiket yang cocok dengan filter.
              </div>
            ) : (
              tickets.map((t) => {
                const isSelected = selectedTicket?.id === t.id
                const meta = statusBadgeMeta(t.status)
                const unreadCount = Number(t.unreadCount || 0)

                return (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => fetchTicketDetail(t.id)}
                    className={cn(
                      "w-full text-left p-3.5 cursor-pointer transition-colors hover:bg-muted/40",
                      isSelected && "bg-primary/10 border-l-4 border-l-primary",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Badge variant="outline" className={cn("text-[9px] px-1.5 py-0 font-bold", meta.className)}>
                          {meta.label}
                        </Badge>
                        {(t.priority === "urgent" || t.priority === "high") && (
                          <Badge variant="outline" className={cn("text-[9px] px-1.5 py-0 font-bold capitalize", priorityBadgeClass(t.priority))}>
                            {t.priority}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {unreadCount > 0 && (
                          <Badge variant="default" className="h-4 min-w-4 px-1 text-[9px] font-bold rounded-full">
                            {unreadCount}
                          </Badge>
                        )}
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
                          <Clock className="h-2.5 w-2.5" />
                          {formatRelativeAge(t.updatedAt)}
                        </span>
                      </div>
                    </div>

                    <h4 className="text-xs font-bold text-foreground line-clamp-1">{t.subject}</h4>

                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground mt-1">
                      <Building2 className="h-3 w-3 shrink-0 text-primary" />
                      <span className="truncate font-semibold">{t.tenant?.name || "Global Workspace"}</span>
                      <span>•</span>
                      <span className="truncate">{t.user?.name || t.user?.email}</span>
                    </div>

                    <p className="text-[11px] text-muted-foreground line-clamp-1 mt-1 italic">
                      &ldquo;{t.messages?.[0]?.message || "..."}&rdquo;
                    </p>
                  </button>
                )
              })
            )}
          </div>

          {/* Pagination Footer */}
          {pagination.totalPages > 1 && (
            <div className="px-3 py-2 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground bg-card shrink-0">
              <span>
                Hal {pagination.page}/{pagination.totalPages} ({pagination.total})
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-6 w-6 rounded-lg"
                  disabled={page <= 1 || listLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Halaman sebelumnya"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-6 w-6 rounded-lg"
                  disabled={page >= pagination.totalPages || listLoading}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  aria-label="Halaman berikutnya"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Pane 2: Active Ticket Conversation */}
        <div className={cn("flex-1 flex-col bg-background min-w-0 min-h-0", mobileShowThread ? "flex" : "hidden md:flex")}>
          {ticketDetailLoading ? (
            <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-primary" /> Membuka percakapan...
            </div>
          ) : selectedTicket ? (
            <>
              {/* Thread Control Header */}
              <div className="p-3.5 border-b border-border/60 bg-card flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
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
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-sm font-bold text-foreground truncate">{selectedTicket.subject}</h3>
                      <Badge variant="outline" className="text-[10px] font-mono capitalize">
                        {selectedTicket.category}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      <strong>{selectedTicket.tenant?.name || "Global"}</strong> • {selectedTicket.user?.name || selectedTicket.user?.email}
                    </p>
                  </div>
                </div>

                {/* Status, Priority, Quick Resolve, Inspector Toggle */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Select
                    value={selectedTicket.priority}
                    onValueChange={(v) => handleUpdateTicketMeta({ priority: v })}
                    disabled={updatingMeta}
                  >
                    <SelectTrigger className={cn("h-8 rounded-xl text-[11px] font-bold w-28", priorityBadgeClass(selectedTicket.priority))}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="low" className="text-xs">Rendah</SelectItem>
                      <SelectItem value="normal" className="text-xs">Normal</SelectItem>
                      <SelectItem value="high" className="text-xs">Tinggi</SelectItem>
                      <SelectItem value="urgent" className="text-xs font-bold text-destructive">Mendesak</SelectItem>
                    </SelectContent>
                  </Select>

                  <Select
                    value={selectedTicket.status}
                    onValueChange={(v) => handleUpdateTicketMeta({ status: v })}
                    disabled={updatingMeta}
                  >
                    <SelectTrigger className="h-8 rounded-xl text-[11px] bg-muted/30 font-bold w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="open" className="text-xs">Menunggu CS</SelectItem>
                      <SelectItem value="in_progress" className="text-xs">Diproses</SelectItem>
                      <SelectItem value="resolved" className="text-xs">Selesai</SelectItem>
                      <SelectItem value="closed" className="text-xs">Tutup Tiket</SelectItem>
                    </SelectContent>
                  </Select>

                  {selectedTicket.status !== "resolved" && selectedTicket.status !== "closed" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-xl text-[11px] font-bold gap-1 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
                      onClick={() => handleUpdateTicketMeta({ status: "resolved" })}
                      disabled={updatingMeta}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Selesai</span>
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant={showInspector ? "secondary" : "ghost"}
                    size="icon"
                    aria-label="Tampilkan atau sembunyikan panel konteks workspace dan AI Triage"
                    className="h-8 w-8 rounded-xl hidden xl:inline-flex"
                    onClick={() => setShowInspector((v) => !v)}
                    title="Tampilkan / Sembunyikan Panel Konteks & AI Triage"
                  >
                    <PanelRight className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant={mobileInspectorOpen ? "secondary" : "ghost"}
                    size="icon"
                    aria-label="Buka panel konteks workspace dan AI Triage"
                    className="h-8 w-8 rounded-xl inline-flex xl:hidden"
                    onClick={() => setMobileInspectorOpen(true)}
                    title="Konteks Workspace & AI Triage"
                  >
                    <PanelRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* Message Stream */}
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
                          ? "bg-primary text-primary-foreground ml-auto rounded-tr-xs"
                          : "bg-card border border-border/80 text-foreground mr-auto rounded-tl-xs",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3 text-[10px] font-bold mb-1 opacity-85">
                        <span>
                          {isAdmin
                            ? isMe
                              ? "Anda (Tim IT SaCMS)"
                              : `${msg.senderName || "Rekan Staf"} (Tim IT SaCMS)`
                            : msg.senderName || selectedTicket.user?.name || "Owner"}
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

              {/* Composer or Closed Banner */}
              <div className="p-3.5 border-t border-border/60 bg-card space-y-2 shrink-0">
                {selectedTicket.status === "closed" ? (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
                    <span className="text-muted-foreground">
                      Tiket ini berstatus <strong>Ditutup</strong>. Buka kembali tiket untuk mengirim balasan baru.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleUpdateTicketMeta({ status: "in_progress" })}
                      disabled={updatingMeta}
                      className="h-8 text-xs rounded-lg gap-1.5 shrink-0"
                    >
                      {updatingMeta ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                      Buka Kembali
                    </Button>
                  </div>
                ) : (
                  <>
                    {/* Attachments Staging */}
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

                    {/* Toolbar: Upload + Canned Responses + AI Draft Reply */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={uploadingFile || sendingReply || replyAttachments.length >= 5}
                          className="h-7 px-2.5 rounded-lg text-[11px] gap-1"
                        >
                          {uploadingFile ? <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> : <Paperclip className="h-3.5 w-3.5" />}
                          Lampiran
                        </Button>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*,.pdf,.txt,.log,.json"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            if (file) handleFileUpload(file)
                          }}
                        />

                        <Popover open={cannedOpen} onOpenChange={setCannedOpen}>
                          <PopoverTrigger asChild>
                            <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 rounded-lg text-[11px] gap-1">
                              <MessageSquareText className="h-3.5 w-3.5" />
                              Template Jawaban
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent align="start" className="w-80 p-2 rounded-xl space-y-1">
                            <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              Template Balasan Cepat
                            </p>
                            {CANNED_RESPONSES.map((tpl) => (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => {
                                  setReplyMessage((prev) => (prev.trim() ? `${prev}\n\n${tpl.body}` : tpl.body))
                                  setCannedOpen(false)
                                }}
                                className="w-full text-left rounded-lg p-2 hover:bg-muted transition-colors"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-foreground">{tpl.title}</span>
                                  <Badge variant="secondary" className="text-[9px] h-4 px-1.5">{tpl.category}</Badge>
                                </div>
                                <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">{tpl.body}</p>
                              </button>
                            ))}
                          </PopoverContent>
                        </Popover>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleGenerateAiDraft}
                          disabled={loadingDraft || sendingReply}
                          className="h-7 px-2.5 rounded-lg text-[11px] gap-1 border-primary/30 text-primary hover:bg-primary/10"
                        >
                          {loadingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                          Bantu Jawab AI
                        </Button>
                      </div>

                      <span className="text-[10px] text-muted-foreground hidden sm:inline">
                        Ctrl+Enter untuk kirim • Paste gambar untuk unggah
                      </span>
                    </div>

                    <form onSubmit={handleSendReply} className="flex items-end gap-2">
                      <Textarea
                        placeholder="Ketik balasan untuk owner workspace... (Ctrl+Enter untuk kirim)"
                        value={replyMessage}
                        onChange={(e) => setReplyMessage(e.target.value)}
                        onPaste={handleComposerPaste}
                        onKeyDown={(e) => {
                          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                            e.preventDefault()
                            handleSendReply()
                          }
                        }}
                        disabled={sendingReply}
                        rows={2}
                        className="min-h-[56px] max-h-36 rounded-xl text-xs bg-muted/20 flex-1 resize-none"
                      />
                      <Button
                        type="submit"
                        disabled={sendingReply || (!replyMessage.trim() && replyAttachments.length === 0)}
                        className="h-10 px-4 rounded-xl text-xs font-bold shadow-xs gap-1.5 shrink-0"
                      >
                        {sendingReply ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        Balas
                      </Button>
                    </form>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-muted-foreground">
              <Headphones className="h-14 w-14 mb-3 text-muted-foreground/30" />
              <h3 className="text-sm font-bold text-foreground mb-1">Pilih Tiket dari Daftar</h3>
              <p className="text-xs max-w-sm">
                Pilih tiket di sebelah kiri untuk membuka percakapan, melihat konteks workspace, dan memakai AI Triage.
              </p>
            </div>
          )}
        </div>

        {/* Pane 3: Customer/Tenant Inspector & AI Triage */}
        {selectedTicket && showInspector && (
          <aside className="hidden xl:flex w-80 border-l border-border/60 bg-muted/10 flex-col overflow-y-auto p-4 gap-4 shrink-0">
            {/* Workspace & Customer Context */}
            <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Konteks Workspace
                </h4>
                {selectedTicket.tenant?.status && (
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[9px] font-bold capitalize",
                      selectedTicket.tenant.status === "active"
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                        : "bg-destructive/10 text-destructive border-destructive/25",
                    )}
                  >
                    {selectedTicket.tenant.status}
                  </Badge>
                )}
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Workspace</span>
                  <span className="font-bold text-foreground truncate">{selectedTicket.tenant?.name || "Global"}</span>
                </div>
                {selectedTicket.tenant?.slug && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Slug</span>
                    <code className="text-[11px] font-mono bg-muted px-1.5 py-0.5 rounded">{selectedTicket.tenant.slug}</code>
                  </div>
                )}
                {selectedTicket.tenant?.plan && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Paket</span>
                    <Badge variant="secondary" className="text-[10px] uppercase font-bold">{selectedTicket.tenant.plan}</Badge>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Database</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium">
                    <Database className="h-3 w-3 text-primary" />
                    {selectedTicket.tenant?.hasDedicatedDb ? "Dedicated (BYODB)" : "Shared Pool"}
                  </span>
                </div>
                {selectedTicket.tenant?.customDomain && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Domain</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono truncate max-w-[160px]">
                      <Globe className="h-3 w-3 text-primary shrink-0" />
                      {selectedTicket.tenant.customDomain}
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-border/60 space-y-1 text-xs">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Pelapor</p>
                <p className="font-semibold text-foreground truncate">{selectedTicket.user?.name || "-"}</p>
                <p className="text-[11px] text-muted-foreground truncate">{selectedTicket.user?.email || "-"}</p>
              </div>

              {selectedTicket.tenant?.slug && session?.user?.role === "super_admin" && (
                <Button asChild variant="outline" size="sm" className="w-full h-8 text-xs rounded-lg gap-1.5">
                  <Link href={`/admin/tenants?search=${encodeURIComponent(selectedTicket.tenant.slug)}`}>
                    <ExternalLink className="h-3.5 w-3.5" />
                    Kelola di Manajemen Workspace
                  </Link>
                </Button>
              )}
            </div>

            {/* AI Support Triage Card */}
            <div className="rounded-xl border border-primary/25 bg-card p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Wand2 className="h-3.5 w-3.5 text-primary" />
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-foreground">AI Triage</h4>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRunAiTriage}
                  disabled={loadingTriage}
                  className="h-7 px-2.5 text-[11px] rounded-lg gap-1 border-primary/30 text-primary hover:bg-primary/10"
                >
                  {loadingTriage ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                  {activeTriage ? "Analisis Ulang" : "Ringkas AI"}
                </Button>
              </div>

              {activeTriage ? (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className={cn("text-[10px] font-bold", sentimentMeta(activeTriage.sentiment).className)}>
                      Sentimen: {sentimentMeta(activeTriage.sentiment).label}
                    </Badge>
                    <Badge variant="outline" className={cn("text-[10px] font-bold capitalize", priorityBadgeClass(activeTriage.suggestedPriority))}>
                      Saran: {activeTriage.suggestedPriority}
                    </Badge>
                  </div>

                  {activeTriage.suggestedPriority !== selectedTicket.priority && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="w-full h-7 text-[11px] rounded-lg gap-1"
                      onClick={() => handleUpdateTicketMeta({ priority: activeTriage.suggestedPriority })}
                      disabled={updatingMeta}
                    >
                      <AlertTriangle className="h-3 w-3 text-primary" />
                      Terapkan Prioritas &ldquo;{activeTriage.suggestedPriority}&rdquo;
                    </Button>
                  )}

                  {activeTriage.summaryBullets.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Ringkasan</p>
                      <ul className="list-disc pl-4 space-y-1 text-[11px] text-foreground">
                        {activeTriage.summaryBullets.map((b, idx) => (
                          <li key={idx}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeTriage.actionItems.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Langkah Disarankan</p>
                      <ul className="list-decimal pl-4 space-y-1 text-[11px] text-muted-foreground">
                        {activeTriage.actionItems.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Klik <strong>Ringkas AI</strong> untuk menganalisis sentimen pelanggan, merangkum inti kendala, dan mendapatkan saran langkah tindak lanjut.
                </p>
              )}
            </div>
          </aside>
        )}
        {/* Mobile / Tablet (< xl) Inspector & AI Triage Sheet */}
        {selectedTicket && (
          <Sheet open={mobileInspectorOpen} onOpenChange={setMobileInspectorOpen}>
            <SheetContent side="right" className="w-[340px] max-w-[92vw] p-0 flex flex-col">
              <SheetHeader className="p-4 border-b border-border/60">
                <SheetTitle className="text-sm font-bold">Konteks Workspace &amp; AI Triage</SheetTitle>
                <SheetDescription className="text-xs">
                  Detail workspace pelapor dan ringkasan otomatis tiket ini.
                </SheetDescription>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Workspace</span>
                    <span className="font-bold text-foreground truncate">{selectedTicket.tenant?.name || "Global"}</span>
                  </div>
                  {selectedTicket.tenant?.slug && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Slug</span>
                      <code className="text-[11px] font-mono bg-muted px-1.5 py-0.5 rounded">{selectedTicket.tenant.slug}</code>
                    </div>
                  )}
                  {selectedTicket.tenant?.plan && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Paket</span>
                      <Badge variant="secondary" className="text-[10px] uppercase font-bold">{selectedTicket.tenant.plan}</Badge>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Database</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium">
                      <Database className="h-3 w-3 text-primary" />
                      {selectedTicket.tenant?.hasDedicatedDb ? "Dedicated (BYODB)" : "Shared Pool"}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-border/60 space-y-0.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Pelapor</p>
                    <p className="font-semibold text-foreground truncate">{selectedTicket.user?.name || "-"}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{selectedTicket.user?.email || "-"}</p>
                  </div>
                  {selectedTicket.tenant?.slug && session?.user?.role === "super_admin" && (
                    <Button asChild variant="outline" size="sm" className="w-full h-8 text-xs rounded-lg gap-1.5">
                      <Link href={`/admin/tenants?search=${encodeURIComponent(selectedTicket.tenant.slug)}`}>
                        <ExternalLink className="h-3.5 w-3.5" />
                        Kelola di Manajemen Workspace
                      </Link>
                    </Button>
                  )}
                </div>

                <div className="rounded-xl border border-primary/25 bg-card p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Wand2 className="h-3.5 w-3.5 text-primary" />
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-foreground">AI Triage</h4>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleRunAiTriage}
                      disabled={loadingTriage}
                      className="h-7 px-2.5 text-[11px] rounded-lg gap-1 border-primary/30 text-primary hover:bg-primary/10"
                    >
                      {loadingTriage ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      {activeTriage ? "Analisis Ulang" : "Ringkas AI"}
                    </Button>
                  </div>
                  {activeTriage ? (
                    <div className="space-y-3 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className={cn("text-[10px] font-bold", sentimentMeta(activeTriage.sentiment).className)}>
                          Sentimen: {sentimentMeta(activeTriage.sentiment).label}
                        </Badge>
                        <Badge variant="outline" className={cn("text-[10px] font-bold capitalize", priorityBadgeClass(activeTriage.suggestedPriority))}>
                          Saran: {activeTriage.suggestedPriority}
                        </Badge>
                      </div>
                      {activeTriage.summaryBullets.length > 0 && (
                        <ul className="list-disc pl-4 space-y-1 text-[11px] text-foreground">
                          {activeTriage.summaryBullets.map((b, idx) => (
                            <li key={idx}>{b}</li>
                          ))}
                        </ul>
                      )}
                      {activeTriage.actionItems.length > 0 && (
                        <ul className="list-decimal pl-4 space-y-1 text-[11px] text-muted-foreground">
                          {activeTriage.actionItems.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Klik <strong>Ringkas AI</strong> untuk menganalisis sentimen pelanggan dan saran tindak lanjut.
                    </p>
                  )}
                </div>
              </div>
            </SheetContent>
          </Sheet>
        )}
      </div>

      <ImageLightboxDialog
        imageUrl={previewImageUrl}
        onOpenChange={(open) => !open && setPreviewImageUrl(null)}
      />
    </div>
  )
}

export default function AdminSupportPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <AdminPageSkeleton layout="dashboard" />
        </div>
      }
    >
      <AdminSupportContent />
    </Suspense>
  )
}
