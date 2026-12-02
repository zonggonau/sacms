"use client"

import { useState, useEffect, useMemo } from "react"
import { copyToClipboard } from "@/lib/clipboard"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import Link from "next/link"
import {
  Copy, Check, Bot, Globe, Key, Server, Sparkles, Layers,
  Info, CheckCircle2, Search, GitBranch, FileCode2, Lightbulb,
  Lock, AlertTriangle, ArrowUpRight, Download, BookOpen, Loader2, Shield,
  FileText, MessageSquareCode
} from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { cn } from "@/lib/utils"
import {
  createMcpTokenAction,
  deleteMcpTokenAction,
  rotateMcpTokenAction,
} from "@/actions/mcp-tokens"
import {
  WORKSPACE_MCP_VERSION,
  WORKSPACE_MCP_TOOLS,
  TOOL_CATEGORIES,
  WORKSPACE_SCOPE_DOCS,
  WORKSPACE_MCP_RESOURCES,
  WORKSPACE_MCP_PROMPTS,
  WORKSPACE_PROMPT_RECIPES,
  type ToolCategory,
  type WorkspaceMcpProfile,
  type Scope,
} from "@/app/docs/workspace-mcp-catalog"

interface MCPDashboardClientProps {
  tenantSlug: string
  tenantId: string
  initialOrigin?: string
  plan?: string
  isPaid?: boolean
  isHostingPlanPaid?: boolean
  subscriptionStatus?: string
  mcpTokens?: McpTokenRow[]
}

type McpTokenRow = {
  id: string
  name: string
  permissions?: string[]
  isOAuth?: boolean
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
}

const ALL_SCOPES: Scope[] = ["read", "write", "delete", "schema", "webhooks", "env"]

function generateConfig(platform: string, mcpUrl: string, token: string = "YOUR_MCP_TOKEN"): string {
  switch (platform) {
    case "antigravity":
    case "claude":
    case "cursor":
      return JSON.stringify({
        mcpServers: {
          sacms: {
            url: mcpUrl,
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      }, null, 2)

    case "vscode":
      return JSON.stringify({
        servers: {
          sacms: {
            type: "http",
            url: mcpUrl,
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      }, null, 2)

    case "emergent":
      return JSON.stringify({
        mcpServers: {
          sacms: {
            type: "http",
            url: mcpUrl,
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      }, null, 2)

    case "codex":
      return `[mcp_servers.sacms]
url = "${mcpUrl}"
http_headers = { Authorization = "Bearer ${token}" }
`

    default:
      return mcpUrl
  }
}

function urlWithToken(mcpUrl: string, token: string): string {
  if (!mcpUrl) return mcpUrl
  const sep = mcpUrl.includes("?") ? "&" : "?"
  return `${mcpUrl}${sep}token=${encodeURIComponent(token)}`
}

interface PlatformInfo {
  id: string
  name: string
  icon: string
  badge: string
  badgeColor: string
  configType: "json" | "toml" | "url-token"
  configPath?: string
  steps: string[]
  notes?: string[]
  caveat?: string
}

const PLATFORMS: PlatformInfo[] = [
  {
    id: "cursor",
    name: "Cursor",
    icon: "⚡",
    badge: "AI IDE",
    badgeColor: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    configType: "json",
    configPath: ".cursor/mcp.json",
    steps: [
      "Buka Cursor Settings > Features > MCP > Add New MCP Server, atau buat file .cursor/mcp.json di root project.",
      "Tempelkan konfigurasi JSON di bawah (gunakan profile Builder agar daftar tool tetap ringkas).",
      "Pada mode Agent, panggil Cursor untuk membaca skema CMS, membangun di Sandbox, atau mengelola konten.",
    ],
  },
  {
    id: "claude",
    name: "Claude",
    icon: "🟠",
    badge: "OAuth 2.1",
    badgeColor: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20",
    configType: "json",
    configPath: "claude_desktop_config.json",
    steps: [
      "Claude Desktop / Claude Code: buka Settings > Developer > Edit Config, lalu tempel konfigurasi JSON di bawah.",
      "Claude.ai (Web): buka Settings > Connectors > Add custom connector, masukkan Server URL polos di atas — Claude akan otomatis memicu login OAuth 2.1 SaCMS tanpa perlu menyalin token manual.",
      "Setelah tersambung, tool SaCMS muncul otomatis saat Claude bekerja dengan workspace ini.",
    ],
    notes: [
      "OAuth 2.1 di Claude.ai mendukung ?profile=builder secara langsung dan tidak perlu menaruh token di URL.",
    ],
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    icon: "🟢",
    badge: "OAuth 2.1",
    badgeColor: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    configType: "url-token",
    steps: [
      "Buka ChatGPT > Settings > Apps & Connectors > Advanced settings, aktifkan Developer mode.",
      "Kembali ke Apps & Connectors, klik Create, isi Nama ('SaCMS') dan tempelkan Server URL di bawah.",
      "Pilih Authentication: OAuth (direkomendasikan — akan membuka halaman persetujuan SaCMS untuk workspace ini) ATAU pilih Token lalu tempel MCP Token Anda di kolom terpisah.",
      "Simpan — aktifkan connector ini di chat untuk memanggil tool SaCMS.",
    ],
    notes: [
      "ChatGPT WAJIB HTTPS — gunakan domain produksi (https://sacms.cloud), bukan localhost.",
      "Jangan menempel token di dalam URL untuk ChatGPT — gunakan OAuth 2.1 atau kolom Token terpisah.",
    ],
  },
  {
    id: "codex",
    name: "Codex",
    icon: "🧭",
    badge: "TOML",
    badgeColor: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
    configType: "toml",
    configPath: "~/.codex/config.toml",
    steps: [
      "Unduh file config.toml atau salin blok TOML di bawah.",
      "Tempelkan ke ~/.codex/config.toml (global) atau .codex/config.toml di root project.",
      "Jalankan Codex CLI / ekstensi IDE — server MCP 'sacms' langsung aktif.",
    ],
    notes: [
      "Format Codex adalah TOML. Jika config.toml sudah berisi server lain, tambahkan blok [mcp_servers.sacms] di bawahnya tanpa menimpa seluruh file.",
    ],
  },
  {
    id: "antigravity",
    name: "Antigravity",
    icon: "🚀",
    badge: "DeepMind",
    badgeColor: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    configType: "json",
    configPath: ".agents/mcp_config.json",
    steps: [
      "Buka atau buat file .agents/mcp_config.json di root workspace project Anda.",
      "Salin atau klik tombol 'Unduh File (.json)' lalu letakkan di .agents/mcp_config.json.",
      "Antigravity akan mendeteksi server MCP 'sacms' secara otomatis saat task dimulai.",
    ],
  },
  {
    id: "vscode",
    name: "VS Code",
    icon: "🐙",
    badge: "Copilot",
    badgeColor: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    configType: "json",
    configPath: ".vscode/mcp.json",
    steps: [
      "Buat file .vscode/mcp.json di root project Anda.",
      "Salin dan tempelkan konfigurasi JSON di bawah.",
      "Buka GitHub Copilot Chat (VS Code 1.99+), beralih ke Agent Mode, lalu klik Start.",
    ],
  },
  {
    id: "emergent",
    name: "Emergent",
    icon: "🧬",
    badge: "App Builder",
    badgeColor: "bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400 border-fuchsia-500/20",
    configType: "json",
    configPath: "New MCP Server JSON",
    steps: [
      "Di project Emergent, buka Advanced Controls > Select MCP Tools > New MCP Server.",
      "Isi Name dengan 'sacms', lalu tempelkan konfigurasi JSON di bawah ke kolom JSON configuration.",
      "Simpan — agent Emergent dapat membangun web/Android app langsung terhadap skema & konten workspace ini.",
    ],
  },
  {
    id: "grok",
    name: "Grok (xAI)",
    icon: "⬛",
    badge: "Bridge",
    badgeColor: "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20",
    configType: "url-token",
    steps: [
      "Grok belum punya dukungan MCP native resmi — gunakan jembatan komunitas atau SaCMS REST API.",
    ],
    caveat: "Belum ada dukungan MCP resmi dari xAI — opsi jembatan pihak ketiga bisa berubah sewaktu-waktu.",
  },
  {
    id: "generic",
    name: "Client Lain",
    icon: "🔌",
    badge: "Universal",
    badgeColor: "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20",
    configType: "url-token",
    steps: [
      "Client apa pun yang mendukung MCP over Streamable HTTP bisa memakai Server URL di bawah.",
      "Gunakan OAuth 2.1 atau kirim header 'Authorization: Bearer <token>'.",
    ],
  },
]

export function MCPDashboardClient({
  tenantSlug,
  initialOrigin = "",
  plan = "free",
  isPaid = false,
  isHostingPlanPaid = false,
  subscriptionStatus = "inactive",
  mcpTokens: initialMcpTokens = [],
}: MCPDashboardClientProps) {
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [mcpOrigin, setMcpOrigin] = useState(initialOrigin)
  const [mcpProfile, setMcpProfile] = useState<WorkspaceMcpProfile>("builder")
  useEffect(() => {
    if (typeof window !== "undefined") {
      setMcpOrigin(window.location.origin)
    }
  }, [tenantSlug])

  const mcpUrl = mcpOrigin
    ? `${mcpOrigin}/api/mcp/w/${tenantSlug}${mcpProfile === "full" ? "" : `?profile=${mcpProfile}`}`
    : ""

  const [mcpTokens, setMcpTokens] = useState<McpTokenRow[]>(initialMcpTokens)
  const [mcpPlainToken, setMcpPlainToken] = useState("")
  const [revealedTokenId, setRevealedTokenId] = useState<string | null>(null)
  const [mcpNameInput, setMcpNameInput] = useState("")
  const [selectedScopes, setSelectedScopes] = useState<Scope[]>(["read", "write", "schema", "webhooks"])
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [copiedToken, setCopiedToken] = useState(false)
  const [activePlatform, setActivePlatform] = useState("claude")
  const [catalogCategory, setCatalogCategory] = useState<ToolCategory | "all">("all")
  const [catalogSearch, setCatalogSearch] = useState("")

  const toggleScope = (scope: Scope) => {
    setSelectedScopes((prev) => {
      if (prev.includes(scope)) {
        return prev.length > 1 ? prev.filter((s) => s !== scope) : prev
      }
      return [...prev, scope]
    })
  }

  const handleCreateMcpToken = async () => {
    setBusyAction("create")
    try {
      const res = await createMcpTokenAction(tenantSlug, {
        name: mcpNameInput.trim() || "MCP Server Integration",
        scopes: selectedScopes,
      })
      if (res.error || !res.success || !("token" in res)) {
        toast({ variant: "destructive", title: "Gagal", description: res.error || "Gagal membuat token" })
        return
      }
      setMcpTokens((prev) => [res.token, ...prev])
      setMcpPlainToken(res.plainToken)
      setRevealedTokenId(res.token.id)
      setMcpNameInput("")
      toast({ title: "Token MCP dibuat", description: "Simpan nilainya sekarang — hanya ditampilkan sekali." })
    } finally {
      setBusyAction(null)
    }
  }

  const handleRotateMcpToken = async (token: McpTokenRow) => {
    if (token.isOAuth) {
      toast({
        variant: "destructive",
        title: "Koneksi OAuth 2.1",
        description: "Koneksi OAuth tidak bisa diputar manual — gunakan tombol Putuskan lalu hubungkan ulang dari client.",
      })
      return
    }
    if (
      !(await confirm({
        title: `Putar token MCP "${token.name}"?`,
        description: "Token lama langsung tidak berlaku. Perbarui konfigurasi AI agent/editor Anda dengan token baru yang ditampilkan sekali.",
        confirmLabel: "Putar token",
        variant: "destructive",
      }))
    )
      return
    setBusyAction(`rotate:${token.id}`)
    try {
      const res = await rotateMcpTokenAction(tenantSlug, token.id)
      if (res.error || !res.success || !("token" in res)) {
        toast({ variant: "destructive", title: "Gagal", description: res.error || "Gagal memutar token" })
        return
      }
      setMcpTokens((prev) => [res.token, ...prev.filter((t) => t.id !== token.id)])
      setMcpPlainToken(res.plainToken)
      setRevealedTokenId(res.token.id)
      toast({ title: "Token diputar", description: "Token lama sudah dicabut. Simpan token baru sekarang." })
    } finally {
      setBusyAction(null)
    }
  }

  const handleDeleteMcpToken = async (token: McpTokenRow) => {
    if (
      !(await confirm({
        title: token.isOAuth ? `Putuskan koneksi OAuth "${token.name}"?` : `Hapus token MCP "${token.name}"?`,
        description: token.isOAuth
          ? "Refresh token OAuth juga akan dicabut sehingga client harus login ulang."
          : "AI agent atau editor yang menggunakan token ini akan kehilangan akses ke workspace.",
        confirmLabel: token.isOAuth ? "Putuskan koneksi" : "Hapus token",
        variant: "destructive",
      }))
    )
      return
    setBusyAction(`delete:${token.id}`)
    try {
      const res = await deleteMcpTokenAction(tenantSlug, token.id)
      if (res.error || !res.success) {
        toast({ variant: "destructive", title: "Gagal", description: res.error || "Gagal menghapus token" })
        return
      }
      setMcpTokens((prev) => prev.filter((t) => t.id !== token.id))
      if (revealedTokenId === token.id) {
        setRevealedTokenId(null)
        setMcpPlainToken("")
      }
      toast({ title: token.isOAuth ? "Koneksi OAuth diputuskan" : "Token dihapus" })
    } finally {
      setBusyAction(null)
    }
  }

  const handleCopy = async (text: string, label: string) => {
    if (!text) return
    try {
      copyToClipboard(text)
      toast({
        title: "Disalin!",
        description: `${label} berhasil disalin ke clipboard`,
      })
    } catch {
      toast({
        variant: "destructive",
        title: "Gagal Menyalin",
        description: `Gagal menyalin ${label.toLowerCase()}`,
      })
    }
  }

  const handleDownloadConfigFile = (platformId: string) => {
    const snippet = generateConfig(platformId, mcpUrl, effectiveToken)
    const isToml = platformId === "codex"
    const filename = isToml
      ? "config.toml"
      : platformId === "vscode" || platformId === "cursor"
        ? "mcp.json"
        : platformId === "claude"
          ? "claude_desktop_config.json"
          : "mcp_config.json"

    const blob = new Blob([snippet], { type: isToml ? "application/toml" : "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)

    toast({
      title: "File Konfigurasi Diunduh!",
      description: mcpPlainToken
        ? `File ${filename} berhasil diunduh dengan token terinjeksi.`
        : `File ${filename} diunduh. Ganti YOUR_MCP_TOKEN dengan token MCP Anda sebelum dipakai.`,
    })
  }

  const currentPlatformInfo = PLATFORMS.find((p) => p.id === activePlatform) || PLATFORMS[0]
  const effectiveToken = mcpPlainToken || "YOUR_MCP_TOKEN"

  const profileCounts = useMemo(() => {
    const counts: Record<WorkspaceMcpProfile, number> = { full: 0, builder: 0, content: 0, ops: 0 }
    for (const t of WORKSPACE_MCP_TOOLS) {
      for (const p of t.profiles) counts[p] += 1
    }
    return counts
  }, [])

  const filteredTools = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase()
    return WORKSPACE_MCP_TOOLS.filter((tool) => {
      if (mcpProfile !== "full" && !tool.profiles.includes(mcpProfile)) return false
      if (catalogCategory !== "all" && tool.category !== catalogCategory) return false
      if (!q) return true
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.summary.toLowerCase().includes(q) ||
        tool.scope.toLowerCase().includes(q)
      )
    })
  }, [mcpProfile, catalogCategory, catalogSearch])

  return (
    <div className="flex flex-1 flex-col w-full">
      {confirmDialog}
      <div className="flex-1 bg-background text-foreground flex flex-col w-full">
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-7xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl lg:text-3xl font-black tracking-tight text-foreground">
                    Workspace MCP Server
                  </h1>
                  <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse mr-1 inline-block" />
                    v{WORKSPACE_MCP_VERSION} Streamable HTTP
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Hubungkan Antigravity, Cursor, VS Code Copilot, Claude, ChatGPT, atau Codex langsung ke workspace ini.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Link href="/docs#mcp-workspace-guide">
                <Button variant="outline" className="font-bold rounded-xl h-9 px-3.5 text-xs shadow-xs border-border/80">
                  <BookOpen className="mr-1.5 h-3.5 w-3.5" /> Panduan MCP
                </Button>
              </Link>
              <Link href={`/dashboard/${tenantSlug}/developer/api-keys`}>
                <Button variant="outline" className="font-bold rounded-xl h-9 px-3.5 text-xs shadow-xs border-border/80">
                  <Key className="mr-1.5 h-3.5 w-3.5" /> REST API Key
                </Button>
              </Link>
            </div>
          </div>

          {/* Accurate 3-state Plan & Hosting Status Card */}
          {!isPaid ? (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      Akses MCP Terkunci (Langganan Belum Aktif)
                    </h3>
                    <Badge variant="outline" className="text-[10px] bg-amber-500/20 border-amber-500/30 text-amber-800 dark:text-amber-300 font-bold uppercase">
                      Status: {subscriptionStatus}
                    </Badge>
                  </div>
                  <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-1 max-w-2xl">
                    Aktifkan kembali langganan workspace Anda agar endpoint MCP dapat digunakan.
                  </p>
                </div>
              </div>
              <Link href={`/dashboard/${tenantSlug}/subscriptions`}>
                <Button className="bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs h-9 px-4 shrink-0 shadow-sm">
                  Aktifkan Langganan <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          ) : !isHostingPlanPaid ? (
            <div className="rounded-2xl border border-border/80 bg-card p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                  <Server className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-foreground">
                      MCP Schema, Konten &amp; Media Aktif
                    </span>
                    <Badge variant="outline" className="text-[9px] font-bold uppercase px-2 py-0.5 bg-muted/40">
                      Plan: {plan.toUpperCase()}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Live Sandbox Preview &amp; SaCMS Cloud Hosting memerlukan upgrade ke paket berbayar.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant="outline" className="text-[10px] text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/5 font-mono">
                  <CheckCircle2 className="h-3 w-3 mr-1" /> MCP Online
                </Badge>
                <Link href={`/dashboard/${tenantSlug}/subscriptions`}>
                  <Button variant="outline" size="sm" className="h-7 text-[11px] font-bold rounded-lg">
                    Upgrade Hosting <ArrowUpRight className="ml-1 h-3 w-3" />
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-border/80 bg-card p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <Globe className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-foreground">
                      Full Workspace MCP + Live Sandbox &amp; Cloud Hosting
                    </span>
                    <Badge className="text-[9px] font-bold uppercase px-2 py-0.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">
                      Plan: {plan.toUpperCase()} • ACTIVE
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Seluruh {WORKSPACE_MCP_TOOLS.length} tool (Schema, Konten, Media, Sandbox Preview, Audit, &amp; Hosting) siap dipakai.
                  </p>
                </div>
              </div>
              <Badge variant="outline" className="text-[10px] text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/5 font-mono shrink-0">
                <CheckCircle2 className="h-3 w-3 mr-1" /> MCP Online
              </Badge>
            </div>
          )}

          {/* Server URL & Profile Card */}
          <Card className="rounded-2xl border-border/80 shadow-xs bg-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-primary" />
                <p className="text-xs font-bold text-foreground">Endpoint Workspace MCP (Streamable HTTP + OAuth 2.1)</p>
              </div>
              <Badge variant="outline" className="text-[9px] font-bold uppercase rounded-md bg-primary/10 text-primary border-primary/20">
                Workspace Terkunci: {tenantSlug}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Pilih <strong className="text-foreground">Builder ({profileCounts.builder} tools)</strong> untuk ChatGPT/Claude/IDE agar hemat konteks,{" "}
              <strong className="text-foreground">Content ({profileCounts.content})</strong> untuk editorial,{" "}
              <strong className="text-foreground">Ops ({profileCounts.ops})</strong> untuk monitoring/env, atau{" "}
              <strong className="text-foreground">Full ({profileCounts.full})</strong> untuk semua tool.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { id: "builder", label: `Builder (${profileCounts.builder} · Rekomendasi)` },
                { id: "content", label: `Content (${profileCounts.content} · Redaksi)` },
                { id: "ops", label: `Ops (${profileCounts.ops} · Hosting & Env)` },
                { id: "full", label: `Full (${profileCounts.full} Tools)` },
              ] as const).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setMcpProfile(p.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer",
                    mcpProfile === p.id
                      ? "bg-primary text-primary-foreground border-primary shadow-xs"
                      : "bg-muted/30 text-muted-foreground border-border/70 hover:text-foreground hover:bg-muted/60"
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={mcpUrl}
                readOnly
                className="font-mono text-xs bg-muted/30 border-border/80 rounded-xl h-9 text-foreground"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={!mcpUrl}
                onClick={() => handleCopy(mcpUrl, "MCP Server URL")}
                className="h-9 px-3 rounded-xl text-xs font-bold shrink-0"
              >
                <Copy className="h-3.5 w-3.5 mr-1.5" /> Salin URL
              </Button>
            </div>
          </Card>

          {/* MCP Tokens Management with Scope Selector & OAuth Distinction */}
          <Card className="rounded-2xl border-border/80 shadow-xs bg-card p-4 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                <Key className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-bold text-foreground">Token MCP ({mcpTokens.length})</p>
                  <Badge variant="outline" className="text-[9px] font-bold uppercase rounded-md bg-muted/30">
                    Bearer / OAuth 2.1
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {mcpPlainToken
                    ? "Token baru otomatis disisipkan pada snippet konfigurasi di bawah. Salin sekarang — hanya tampil sekali."
                    : "Buat satu token per client dengan scope minimal (least privilege), berlaku 90 hari."}
                </p>
              </div>
            </div>

            <div className="space-y-3 p-3.5 rounded-xl bg-muted/20 border border-border/70">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <Input
                  value={mcpNameInput}
                  onChange={(e) => setMcpNameInput(e.target.value)}
                  placeholder="Nama client (mis. Cursor Dev, Antigravity Builder)"
                  className="h-9 rounded-xl text-xs bg-background border-border/80 sm:max-w-xs"
                />
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-[11px] rounded-lg"
                    onClick={() => setSelectedScopes(["read"])}
                  >
                    Read-only
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-[11px] rounded-lg"
                    onClick={() => setSelectedScopes(["read", "write", "schema", "webhooks"])}
                  >
                    Builder (tanpa env/delete)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-[11px] rounded-lg"
                    onClick={() => setSelectedScopes([...ALL_SCOPES])}
                  >
                    Full Scopes
                  </Button>
                </div>
                <Button
                  onClick={handleCreateMcpToken}
                  disabled={busyAction !== null}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold rounded-xl h-9 px-4 text-xs shadow-xs shrink-0 sm:ml-auto"
                >
                  {busyAction === "create" ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Key className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Buat Token MCP
                </Button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {WORKSPACE_SCOPE_DOCS.map((s) => {
                  const checked = selectedScopes.includes(s.scope)
                  return (
                    <label
                      key={s.scope}
                      className={cn(
                        "flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors",
                        checked ? "border-primary/50 bg-primary/5" : "border-border/70 bg-background hover:bg-muted/40"
                      )}
                      title={s.description}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggleScope(s.scope)}
                      />
                      <span className="font-mono font-bold text-[11px]">{s.label}</span>
                    </label>
                  )
                })}
              </div>
            </div>

            {mcpTokens.length === 0 ? (
              <div className="text-center py-6 px-4 rounded-xl border border-dashed border-border text-xs text-muted-foreground">
                Belum ada token MCP. Buat token baru di atas untuk IDE lokal, atau hubungkan langsung via OAuth 2.1 dari ChatGPT / Claude.ai.
              </div>
            ) : (
              <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                {mcpTokens.map((token) => {
                  const revealed = token.id === revealedTokenId && !!mcpPlainToken
                  const expired = !!token.expiresAt && new Date(token.expiresAt) < new Date()
                  const isRotating = busyAction === `rotate:${token.id}`
                  const isDeleting = busyAction === `delete:${token.id}`
                  return (
                    <div key={token.id} className="flex flex-col sm:flex-row sm:items-center gap-2 p-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-semibold text-foreground truncate">{token.name}</p>
                          {token.isOAuth && (
                            <Badge variant="outline" className="text-[9px] rounded-md border-blue-500/40 text-blue-600 dark:text-blue-400 bg-blue-500/5">
                              <Shield className="h-2.5 w-2.5 mr-1" /> OAuth 2.1
                            </Badge>
                          )}
                          {expired && (
                            <Badge variant="outline" className="text-[9px] rounded-md border-destructive/40 text-destructive">
                              Kedaluwarsa
                            </Badge>
                          )}
                        </div>
                        {revealed ? (
                          <p className="font-mono text-[11px] text-foreground break-all">{mcpPlainToken}</p>
                        ) : (
                          <p className="text-[11px] text-muted-foreground">
                            Dibuat {new Date(token.createdAt).toLocaleDateString("id-ID")}
                            {token.expiresAt ? ` · berlaku s/d ${new Date(token.expiresAt).toLocaleDateString("id-ID")}` : ""}
                            {token.lastUsedAt
                              ? ` · terakhir dipakai ${new Date(token.lastUsedAt).toLocaleDateString("id-ID")}`
                              : " · belum pernah dipakai"}
                          </p>
                        )}
                        {token.permissions && token.permissions.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {token.permissions.map((sc) => (
                              <span key={sc} className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
                                {sc}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {revealed && (
                          <Button
                            variant="secondary"
                            size="icon"
                            title="Salin token"
                            onClick={() => {
                              handleCopy(mcpPlainToken, "Token MCP")
                              setCopiedToken(true)
                              setTimeout(() => setCopiedToken(false), 2000)
                            }}
                            className="h-8 w-8 rounded-xl"
                          >
                            {copiedToken ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
                          </Button>
                        )}
                        {!token.isOAuth && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyAction !== null}
                            onClick={() => handleRotateMcpToken(token)}
                            className="font-bold rounded-xl h-8 px-3 text-xs"
                          >
                            {isRotating && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                            Putar
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyAction !== null}
                          onClick={() => handleDeleteMcpToken(token)}
                          className="font-bold rounded-xl h-8 px-3 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          {isDeleting && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                          {token.isOAuth ? "Putuskan" : "Hapus"}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>

          {/* Platform Setup Guides */}
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold tracking-tight text-foreground">Pilih AI Agent atau Editor</h2>
              <p className="text-xs text-muted-foreground">
                Pilih platform AI Anda lalu salin konfigurasi atau Server URL (OAuth 2.1).
              </p>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
              {PLATFORMS.map((p) => {
                const isActive = activePlatform === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActivePlatform(p.id)}
                    className={cn(
                      "flex flex-col items-center gap-1.5 p-3 rounded-2xl border text-center transition-all duration-150 cursor-pointer",
                      isActive
                        ? "border-primary bg-primary/10 shadow-xs ring-1 ring-primary/30"
                        : "border-border/80 bg-card hover:bg-muted/40 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span className="text-xl">{p.icon}</span>
                    <span className="text-[11px] font-bold text-foreground leading-tight">{p.name}</span>
                    <Badge variant="outline" className={cn("text-[9px] px-1.5 py-0 rounded-md font-bold uppercase", p.badgeColor)}>
                      {p.badge.split(" ")[0]}
                    </Badge>
                  </button>
                )
              })}
            </div>

            <Card className="rounded-2xl border-border/80 shadow-xs bg-card overflow-hidden">
              <CardHeader className="p-5 pb-3 border-b border-border/60 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-2xl">{currentPlatformInfo.icon}</span>
                  <div>
                    <CardTitle className="text-sm font-bold text-foreground">
                      Setup {currentPlatformInfo.name}
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Transport: Streamable HTTP • Profile aktif: <code>{mcpProfile}</code>
                    </CardDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {currentPlatformInfo.configType !== "url-token" ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDownloadConfigFile(currentPlatformInfo.id)}
                        className="h-8 text-xs font-bold rounded-xl"
                      >
                        <Download className="h-3.5 w-3.5 mr-1.5" />
                        Unduh File ({currentPlatformInfo.configType === "toml" ? ".toml" : ".json"})
                      </Button>
                      <Button
                        size="sm"
                        onClick={() =>
                          handleCopy(
                            generateConfig(currentPlatformInfo.id, mcpUrl, effectiveToken),
                            `Konfigurasi ${currentPlatformInfo.name}`,
                          )
                        }
                        className="h-8 text-xs font-bold rounded-xl"
                      >
                        <Copy className="h-3.5 w-3.5 mr-1.5" /> Salin Konfigurasi
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      disabled={!mcpUrl}
                      onClick={() => handleCopy(mcpUrl, "Server URL (OAuth 2.1)")}
                      className="h-8 text-xs font-bold rounded-xl"
                    >
                      <Copy className="h-3.5 w-3.5 mr-1.5" /> Salin Server URL
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardContent className="p-5 space-y-4">
                {currentPlatformInfo.caveat && (
                  <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-400 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{currentPlatformInfo.caveat}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground">Langkah Koneksi</Label>
                  <ol className="list-decimal pl-5 space-y-1.5 text-xs">
                    {currentPlatformInfo.steps.map((step, idx) => (
                      <li key={idx} className="text-muted-foreground">
                        <span className="text-foreground font-medium">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                {currentPlatformInfo.configType !== "url-token" ? (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label className="text-xs font-bold text-foreground">
                        File Konfigurasi{currentPlatformInfo.configPath ? ` (${currentPlatformInfo.configPath})` : ""}
                      </Label>
                      <span className={cn("text-[10px] font-mono", mcpPlainToken ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-amber-600 dark:text-amber-400")}>
                        {mcpPlainToken
                          ? "✓ Token baru otomatis terinjeksi"
                          : "⚠ Buat token baru di atas atau ganti YOUR_MCP_TOKEN secara manual"}
                      </span>
                    </div>
                    <pre className="p-4 bg-muted/40 rounded-xl border border-border/80 font-mono text-xs text-foreground overflow-x-auto">
                      {generateConfig(currentPlatformInfo.id, mcpUrl, effectiveToken)}
                    </pre>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-foreground">Server URL (OAuth 2.1 — Direkomendasikan)</Label>
                      <pre className="p-3 bg-muted/40 rounded-xl border border-border/80 font-mono text-xs text-foreground overflow-x-auto whitespace-pre-wrap break-all">
                        {mcpUrl}
                      </pre>
                    </div>
                    <details className="rounded-xl border border-border/70 bg-muted/20 p-3 text-xs">
                      <summary className="cursor-pointer font-semibold text-muted-foreground hover:text-foreground">
                        Fallback: Server URL + Token (khusus client tanpa OAuth &amp; tanpa kolom header)
                      </summary>
                      <div className="mt-2.5 space-y-2">
                        <p className="text-[11px] text-amber-700 dark:text-amber-400">
                          Peringatan keamanan: token pada URL bisa terekam di log proxy/browser. Gunakan OAuth 2.1 atau header Authorization jika client mendukungnya.
                        </p>
                        <pre className="p-3 bg-background rounded-lg border border-border/80 font-mono text-[11px] text-foreground overflow-x-auto whitespace-pre-wrap break-all">
                          {urlWithToken(mcpUrl, effectiveToken)}
                        </pre>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!mcpUrl}
                          onClick={() => handleCopy(urlWithToken(mcpUrl, effectiveToken), "URL + Token")}
                          className="h-7 text-[11px] font-bold rounded-lg"
                        >
                          <Copy className="h-3 w-3 mr-1" /> Salin URL + Token
                        </Button>
                      </div>
                    </details>
                  </div>
                )}

                {currentPlatformInfo.notes && currentPlatformInfo.notes.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-border/60">
                    {currentPlatformInfo.notes.map((note, idx) => (
                      <p key={idx} className="text-[11px] text-muted-foreground flex items-start gap-1.5">
                        <Info className="h-3 w-3 shrink-0 mt-0.5" />
                        <span>{note}</span>
                      </p>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Live 104-Tool Catalog, Resources/Prompts, Recipes & Roadmap */}
          <Tabs defaultValue="catalog" className="space-y-4">
            <TabsList className="bg-muted/40 border border-border/80 p-1 rounded-2xl flex flex-wrap h-auto gap-1 w-fit">
              <TabsTrigger value="catalog" className="rounded-xl font-bold text-xs py-2 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                <Layers className="h-3.5 w-3.5 mr-1.5" />
                {WORKSPACE_MCP_TOOLS.length} Tools Live
              </TabsTrigger>
              <TabsTrigger value="resources" className="rounded-xl font-bold text-xs py-2 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                <BookOpen className="h-3.5 w-3.5 mr-1.5" />
                Resources &amp; Prompts
              </TabsTrigger>
              <TabsTrigger value="recipes" className="rounded-xl font-bold text-xs py-2 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                Prompt Siap Pakai
              </TabsTrigger>
              <TabsTrigger value="roadmap" className="rounded-xl font-bold text-xs py-2 px-3 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                <Lightbulb className="h-3.5 w-3.5 mr-1.5" />
                Roadmap
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: Live 104-Tool Catalog (synced with profile + category + search) */}
            <TabsContent value="catalog" className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3.5 rounded-2xl border border-border/80 bg-card">
                <div className="flex flex-wrap gap-1.5">
                  {TOOL_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCatalogCategory(cat.id)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer",
                        catalogCategory === cat.id
                          ? "bg-foreground text-background"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <div className="relative md:w-64 shrink-0">
                  <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder={`Cari di profile ${mcpProfile} (${filteredTools.length})...`}
                    className="pl-8 h-8 text-xs rounded-xl bg-muted/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredTools.map((tool) => (
                  <Card key={tool.name} className="rounded-2xl border-border/80 shadow-xs bg-card p-4 space-y-2 hover:border-primary/40 transition-colors">
                    <div className="flex items-center justify-between gap-2">
                      <code className="text-xs font-bold text-primary font-mono bg-primary/10 px-2 py-0.5 rounded-lg border border-primary/20 truncate">
                        {tool.name}
                      </code>
                      <div className="flex items-center gap-1 shrink-0">
                        <Badge variant="outline" className="text-[9px] font-mono uppercase rounded-md">
                          {tool.scope}
                        </Badge>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
                      {tool.summary}
                    </p>
                    {tool.args && tool.args.length > 0 && (
                      <div className="pt-1 flex items-center gap-1 flex-wrap">
                        <span className="text-[10px] text-muted-foreground font-semibold">Args:</span>
                        {tool.args.map((param) => (
                          <span key={param} className="text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-foreground">
                            {param}
                          </span>
                        ))}
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            </TabsContent>

            {/* TAB 2: Resources & Prompts */}
            <TabsContent value="resources" className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="rounded-2xl border-border/80 bg-card p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <FileText className="h-4 w-4 text-primary" />
                  Live MCP Resources ({WORKSPACE_MCP_RESOURCES.length})
                </div>
                {WORKSPACE_MCP_RESOURCES.map((res) => (
                  <div key={res.uri} className="p-3 rounded-xl border border-border/70 bg-muted/20 text-xs space-y-1">
                    <code className="font-mono font-bold text-primary">{res.uri}</code>
                    <p className="font-semibold text-foreground">{res.title}</p>
                    <p className="text-muted-foreground">{res.description}</p>
                  </div>
                ))}
              </Card>
              <Card className="rounded-2xl border-border/80 bg-card p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <MessageSquareCode className="h-4 w-4 text-emerald-500" />
                  MCP Prompts ({WORKSPACE_MCP_PROMPTS.length})
                </div>
                {WORKSPACE_MCP_PROMPTS.map((pr) => (
                  <div key={pr.name} className="p-3 rounded-xl border border-border/70 bg-muted/20 text-xs space-y-1">
                    <code className="font-mono font-bold text-emerald-600 dark:text-emerald-400">/{pr.name}</code>
                    <p className="font-semibold text-foreground">{pr.title}</p>
                    <p className="text-muted-foreground">{pr.description}</p>
                  </div>
                ))}
              </Card>
            </TabsContent>

            {/* TAB 3: Prompt Recipes (synced with v5.3.0) */}
            <TabsContent value="recipes" className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {WORKSPACE_PROMPT_RECIPES.map((recipe, idx) => (
                <Card key={idx} className="rounded-2xl border-border/80 shadow-xs bg-card p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge className="bg-primary/10 text-primary border-primary/20 text-[10px] font-bold shrink-0">
                        {recipe.category}
                      </Badge>
                      <h3 className="text-sm font-bold text-foreground truncate">{recipe.title}</h3>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleCopy(recipe.prompt, recipe.title)}
                      className="h-7 px-2 text-xs font-bold text-primary shrink-0"
                    >
                      <Copy className="h-3 w-3 mr-1" /> Salin
                    </Button>
                  </div>
                  <pre className="p-3 bg-muted/40 rounded-xl border border-border/60 font-mono text-[11px] text-foreground overflow-x-auto whitespace-pre-wrap">
                    {recipe.prompt}
                  </pre>
                </Card>
              ))}
            </TabsContent>

            {/* TAB 4: Roadmap (only genuinely unimplemented items) */}
            <TabsContent value="roadmap" className="space-y-4">
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-start gap-2.5 text-xs text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Item di tab ini adalah <strong>ide roadmap yang belum tersedia</strong> di server (Media Management sudah live di tab Tools: <code>list_media</code>, <code>upload_media</code>, <code>import_media_from_url</code>, <code>delete_media</code>).
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="rounded-2xl border-border/80 bg-card p-5 space-y-2">
                  <div className="flex items-center gap-2.5">
                    <Search className="h-4 w-4 text-blue-500" />
                    <h3 className="text-sm font-bold">Semantic Vector Search (Pgvector)</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">Pencarian konten berbasis makna dan konteks semantik via embedding vector.</p>
                </Card>
                <Card className="rounded-2xl border-border/80 bg-card p-5 space-y-2">
                  <div className="flex items-center gap-2.5">
                    <GitBranch className="h-4 w-4 text-amber-500" />
                    <h3 className="text-sm font-bold">Approval &amp; Scheduled Publish Tools</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">Pengajuan review berjenjang dan penjadwalan publish otomatis via MCP.</p>
                </Card>
                <Card className="rounded-2xl border-border/80 bg-card p-5 space-y-2">
                  <div className="flex items-center gap-2.5">
                    <FileCode2 className="h-4 w-4 text-emerald-500" />
                    <h3 className="text-sm font-bold">Direct TypeScript Codegen Tool</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">Generate paket klien SDK lokal langsung dari tool MCP tanpa CLI.</p>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  )
}
