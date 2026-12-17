"use client"

import { useState, useEffect, useMemo } from "react"
import Link from "next/link"
import { useTheme } from "next-themes"
import { copyToClipboard } from "@/lib/clipboard"
import { Logo } from "@/components/ui/logo"
import {
  Plug,
  Terminal,
  Key,
  Database,
  Search,
  Copy,
  Check,
  ExternalLink,
  Sparkles,
  Server,
  Zap,
  Code2,
  AlertTriangle,
  Globe,
  Layers,
  Laptop,
  CheckCircle2,
  HelpCircle,
  BookOpen,
  Cpu,
  ShieldCheck,
  Workflow,
  Wrench,
  FileText,
  MessageSquareCode,
  Lock,
  Sun,
  Moon,
  ChevronDown,
  X,
} from "lucide-react"
import {
  WORKSPACE_MCP_VERSION,
  WORKSPACE_MCP_TOOLS,
  TOOL_CATEGORIES,
  WORKSPACE_PROFILE_DOCS,
  WORKSPACE_SCOPE_DOCS,
  WORKSPACE_MCP_RESOURCES,
  WORKSPACE_MCP_PROMPTS,
  MCP_CLIENT_PLATFORMS,
  WORKSPACE_PROMPT_RECIPES,
  buildWorkspaceMcpUrl,
  type ToolCategory,
  type WorkspaceMcpProfile,
} from "./workspace-mcp-catalog"

/* eslint-disable no-restricted-syntax -- CopyButton/CodeBlock render a
 * terminal-style code window that's deliberately dark in both themes (like a
 * code editor), not an un-themed light-mode bug. */
function CopyButton({ text, className = "" }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      copyToClipboard(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error("Failed to copy", err)
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Salin ke clipboard"
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-all cursor-pointer ${
        copied
          ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
          : "bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-white border border-zinc-700/60"
      } ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      <span>{copied ? "Tersalin!" : "Salin"}</span>
    </button>
  )
}

function CodeBlock({ code, language = "bash", filename }: { code: string; language?: string; filename?: string }) {
  return (
    <div className="relative rounded-xl overflow-hidden border border-border/80 bg-zinc-950 text-zinc-100 shadow-sm">
      <div className="flex items-center justify-between px-4 py-2.5 bg-zinc-900/90 border-b border-zinc-800 text-xs font-mono text-muted-foreground">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-yellow-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-green-500/80" />
          </div>
          {filename && <span className="ml-2 text-zinc-300 font-semibold truncate">{filename}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] uppercase tracking-wider text-zinc-400">{language}</span>
          <CopyButton text={code} />
        </div>
      </div>
      <pre className="p-4 text-xs sm:text-sm font-mono overflow-x-auto leading-relaxed text-zinc-200">
        <code>{code}</code>
      </pre>
    </div>
  )
}
/* eslint-enable no-restricted-syntax */

const HINT_BADGE_STYLES: Record<string, string> = {
  "read-only": "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  write: "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20",
  external: "bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20",
  destructive: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20",
}

const SECTION_IDS = [
  "mcp-overview",
  "mcp-workspace-guide",
  "mcp-ide-setup",
  "mcp-resources-prompts",
  "mcp-tools",
  "mcp-tunneling",
  "mcp-recipes",
  "introduction",
  "authentication",
  "sdk",
  "content-api",
  "filtering",
  "single-types",
  "graphql",
  "webhooks",
  "dedicated-db",
  "domains",
]

export function DocsClient() {
  const { resolvedTheme, setTheme } = useTheme()
  const [origin, setOrigin] = useState("https://sacms.cloud")
  const [tenantSlug, setTenantSlug] = useState("my-workspace")
  const [selectedProfile, setSelectedProfile] = useState<WorkspaceMcpProfile>("builder")
  const [selectedPlatform, setSelectedPlatform] = useState("antigravity")
  const [selectedCategory, setSelectedCategory] = useState<ToolCategory | "all">("all")
  const [toolProfileFilter, setToolProfileFilter] = useState<WorkspaceMcpProfile>("full")
  const [searchQuery, setSearchQuery] = useState("")
  const [activeSection, setActiveSection] = useState("mcp-overview")
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting)
        if (visible.length > 0) {
          setActiveSection(visible[0].target.id)
        }
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: 0 },
    )
    for (const id of SECTION_IDS) {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [])

  const mcpServerUrl = useMemo(
    () => buildWorkspaceMcpUrl(origin, tenantSlug, selectedProfile),
    [origin, tenantSlug, selectedProfile],
  )

  const profileCounts = useMemo(() => {
    const counts: Partial<Record<WorkspaceMcpProfile, number>> = { full: 0, builder: 0, content: 0, ops: 0 }
    for (const t of WORKSPACE_MCP_TOOLS) {
      for (const p of t.profiles) {
        counts[p] = (counts[p] ?? 0) + 1
      }
    }
    return counts
  }, [])

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return WORKSPACE_MCP_TOOLS.filter((tool) => {
      if (toolProfileFilter !== "full" && !tool.profiles.includes(toolProfileFilter)) return false
      if (selectedCategory !== "all" && tool.category !== selectedCategory) return false
      if (!q) return true
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.summary.toLowerCase().includes(q) ||
        tool.scope.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q)
      )
    })
  }, [searchQuery, selectedCategory, toolProfileFilter])

  const activePlatformData = useMemo(
    () => MCP_CLIENT_PLATFORMS.find((p) => p.id === selectedPlatform) || MCP_CLIENT_PLATFORMS[0],
    [selectedPlatform],
  )

  const navLinkClass = (id: string, variant: "mcp" | "default" = "default") => {
    const isActive = activeSection === id
    if (variant === "mcp") {
      return `block px-2 py-1 rounded transition-colors ${
        isActive
          ? "bg-violet-200/80 dark:bg-violet-900/60 text-violet-900 dark:text-violet-100 font-bold"
          : "text-foreground/80 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-100/50 dark:hover:bg-violet-900/30 font-medium"
      }`
    }
    return `block px-2 py-1.5 rounded transition-colors font-medium ${
      isActive
        ? "bg-orange-100/80 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 font-bold"
        : "text-muted-foreground hover:text-orange-600 dark:hover:text-orange-400 hover:bg-muted"
    }`
  }

  return (
    <div className="min-h-screen bg-muted/40 text-foreground font-sans selection:bg-orange-500/20 selection:text-orange-500">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 w-full border-b border-border/80 bg-background/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/" className="flex items-center gap-2 group shrink-0">
              <Logo iconSize="sm" variant="wide" useOrange={true} />
              <span className="font-bold text-sm tracking-tight text-muted-foreground border-l border-border pl-2">Docs</span>
            </Link>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300 border border-violet-200 dark:border-violet-900/50">
              <Sparkles className="w-3 h-3" /> Workspace MCP v{WORKSPACE_MCP_VERSION}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3.5">
            <div className="hidden md:flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 px-2.5 py-1 rounded-full font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" />
              MCP Server Active
            </div>
            <a
              href="#mcp-workspace-guide"
              className="text-xs sm:text-sm font-medium text-muted-foreground hover:text-violet-600 dark:hover:text-violet-400 transition-colors hidden sm:flex items-center gap-1"
            >
              <Plug className="w-3.5 h-3.5 text-violet-500" />
              Panduan MCP
            </a>
            <a
              href="#mcp-tools"
              className="text-xs sm:text-sm font-medium text-muted-foreground hover:text-violet-600 dark:hover:text-violet-400 transition-colors hidden md:block"
            >
              {WORKSPACE_MCP_TOOLS.length} Tools
            </a>
            <a
              href="#introduction"
              className="text-xs sm:text-sm font-medium text-muted-foreground hover:text-orange-600 dark:hover:text-orange-400 transition-colors hidden sm:block"
            >
              REST API
            </a>
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              aria-label="Ubah tema terang atau gelap"
              title="Ubah tema terang / gelap"
              className="h-8 w-8 rounded-lg border border-border bg-background hover:bg-muted flex items-center justify-center text-foreground transition-colors cursor-pointer"
            >
              <Sun className="w-4 h-4 hidden dark:block" />
              <Moon className="w-4 h-4 block dark:hidden" />
            </button>
            <Link
              href="/dashboard"
              className="px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-foreground text-background hover:bg-foreground/90 shadow-sm transition-all"
            >
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 lg:pt-8 pb-24 flex flex-col lg:flex-row gap-8 lg:gap-10">
        {/* Sticky Sidebar Navigation (Collapsible on Mobile) */}
        <aside className="lg:w-64 shrink-0">
          <div className="lg:sticky lg:top-24 space-y-4 lg:space-y-6">
            {/* Mobile TOC Toggle */}
            <button
              type="button"
              onClick={() => setMobileNavOpen((open) => !open)}
              aria-expanded={mobileNavOpen}
              className="lg:hidden w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-border bg-card text-xs font-bold text-foreground shadow-2xs"
            >
              <span className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-primary" />
                Daftar Isi &amp; Pencarian Tool
              </span>
              <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${mobileNavOpen ? "rotate-180" : ""}`} />
            </button>

            <div className={`${mobileNavOpen ? "block" : "hidden"} lg:block space-y-6`}>
            {/* Search filter input */}
            <div className="space-y-1.5">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  aria-label="Cari tool MCP"
                  placeholder="Cari tool MCP..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500 transition-all placeholder:text-muted-foreground"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian tool"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {searchQuery.trim() && (
                <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
                  <span>{filteredTools.length} tool cocok</span>
                  <a
                    href="#mcp-tools"
                    onClick={() => setMobileNavOpen(false)}
                    className="font-semibold text-primary hover:underline"
                  >
                    Lihat hasil →
                  </a>
                </div>
              )}
            </div>

            {/* Workspace MCP Section */}
            <div className="p-3 rounded-xl border border-violet-200 dark:border-violet-900/60 bg-gradient-to-b from-violet-50/70 to-blue-50/40 dark:from-violet-950/20 dark:to-blue-950/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-xs uppercase tracking-wider text-violet-700 dark:text-violet-300">
                  <Plug className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                  Workspace MCP
                </span>
                <span className="text-[10px] bg-violet-200/80 dark:bg-violet-900/80 text-violet-800 dark:text-violet-200 px-1.5 py-0.5 rounded font-mono font-bold">
                  v{WORKSPACE_MCP_VERSION}
                </span>
              </div>
              <ul className="space-y-1 text-xs">
                <li>
                  <a href="#mcp-overview" className={navLinkClass("mcp-overview", "mcp")}>
                    ✦ Overview &amp; Arsitektur
                  </a>
                </li>
                <li>
                  <a href="#mcp-workspace-guide" className={navLinkClass("mcp-workspace-guide", "mcp")}>
                    ✦ Cara Penggunaan MCP
                  </a>
                </li>
                <li>
                  <a href="#mcp-ide-setup" className={navLinkClass("mcp-ide-setup", "mcp")}>
                    ✦ Setup Client &amp; IDE (8)
                  </a>
                </li>
                <li>
                  <a href="#mcp-resources-prompts" className={navLinkClass("mcp-resources-prompts", "mcp")}>
                    ✦ Resources &amp; Prompts
                  </a>
                </li>
                <li>
                  <a
                    href="#mcp-tools"
                    className={`${navLinkClass("mcp-tools", "mcp")} flex items-center justify-between`}
                  >
                    <span>✦ Referensi Tool</span>
                    <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-1.5 rounded font-mono">
                      {WORKSPACE_MCP_TOOLS.length}
                    </span>
                  </a>
                </li>
                <li>
                  <a href="#mcp-tunneling" className={navLinkClass("mcp-tunneling", "mcp")}>
                    ✦ Localhost Tunneling
                  </a>
                </li>
                <li>
                  <a href="#mcp-recipes" className={navLinkClass("mcp-recipes", "mcp")}>
                    ✦ Prompt Siap Pakai
                  </a>
                </li>
              </ul>
            </div>

            {/* REST API & SDK Nav */}
            <div>
              <h4 className="font-bold text-xs tracking-wider text-muted-foreground uppercase mb-2 px-2">
                REST API &amp; SDK
              </h4>
              <ul className="space-y-1 text-sm">
                <li>
                  <a href="#introduction" className={navLinkClass("introduction")}>
                    Pengantar REST API
                  </a>
                </li>
                <li>
                  <a href="#authentication" className={navLinkClass("authentication")}>
                    Autentikasi REST
                  </a>
                </li>
                <li>
                  <a href="#sdk" className={navLinkClass("sdk")}>
                    TypeScript SDK
                  </a>
                </li>
                <li>
                  <a href="#content-api" className={navLinkClass("content-api")}>
                    Content API (Collections)
                  </a>
                </li>
                <li>
                  <a href="#filtering" className={navLinkClass("filtering")}>
                    Operator Filtering
                  </a>
                </li>
                <li>
                  <a href="#single-types" className={navLinkClass("single-types")}>
                    Single Types API
                  </a>
                </li>
                <li>
                  <a href="#graphql" className={navLinkClass("graphql")}>
                    Dynamic GraphQL API
                  </a>
                </li>
              </ul>
            </div>

            {/* Enterprise & Infrastructure Nav */}
            <div>
              <h4 className="font-bold text-xs tracking-wider text-muted-foreground uppercase mb-2 px-2">
                Infrastruktur &amp; Enterprise
              </h4>
              <ul className="space-y-1 text-sm">
                <li>
                  <a href="#dedicated-db" className={navLinkClass("dedicated-db")}>
                    Database &amp; Storage Enterprise
                  </a>
                </li>
                <li>
                  <a href="#webhooks" className={navLinkClass("webhooks")}>
                    Webhooks
                  </a>
                </li>
                <li>
                  <a href="#domains" className={navLinkClass("domains")}>
                    Custom Domains &amp; DNS
                  </a>
                </li>
              </ul>
            </div>
            </div>
          </div>
        </aside>

        {/* Documentation Content Area */}
        <main className="min-w-0 flex-1 space-y-20 [&_code]:[overflow-wrap:anywhere] [&_pre]:max-w-full [&_pre]:overflow-x-auto">
          {/* ================================================================= */}
          {/* 1. WORKSPACE MCP — OVERVIEW & ARCHITECTURE */}
          {/* ================================================================= */}
          <section id="mcp-overview" className="scroll-mt-24 space-y-8">
            <div className="relative overflow-hidden rounded-2xl border border-violet-200 dark:border-violet-900/60 bg-gradient-to-br from-violet-600/10 via-blue-600/5 to-transparent p-6 sm:p-8 backdrop-blur-sm shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-violet-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-500/25 text-white shrink-0">
                    <Plug className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                        SaCMS Workspace MCP Server
                      </h1>
                      <span className="px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 dark:bg-violet-900/80 dark:text-violet-200 rounded-full border border-violet-300 dark:border-violet-700">
                        v{WORKSPACE_MCP_VERSION}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Hubungkan Antigravity, Cursor, VS Code Copilot, Claude, dan ChatGPT langsung ke workspace SaCMS Anda
                    </p>
                  </div>
                </div>
                <a
                  href="https://modelcontextprotocol.io"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-border hover:bg-muted transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Spesifikasi MCP
                </a>
              </div>

              <p className="text-foreground/80 leading-relaxed text-sm sm:text-base mb-6">
                <strong>Workspace MCP</strong> menyediakan <strong>{WORKSPACE_MCP_TOOLS.length} tool terverifikasi</strong>,{" "}
                <strong>{WORKSPACE_MCP_RESOURCES.length} live resources</strong>, dan{" "}
                <strong>{WORKSPACE_MCP_PROMPTS.length} prompt alur kerja</strong> melalui Streamable HTTP &amp; OAuth 2.1.
                AI agent dapat merancang skema CMS, mengimpor foto nyata, mengisi konten, mengembangkan frontend Next.js 16 +
                shadcn/ui di <strong>Live Sandbox Preview</strong>, mengaudit kualitas UI (Grade A–D), hingga menandai versi
                rilis semantik sebelum admin merilisnya ke produksi.
              </p>

              {/* Architecture Diagram Box */}
              <div className="rounded-xl bg-card/85 border border-violet-200/80 dark:border-violet-900/40 p-4 sm:p-5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300 mb-3">
                  <Cpu className="w-4 h-4 text-violet-500" />
                  Arsitektur Koneksi Workspace MCP
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <span className="font-bold text-violet-600 dark:text-violet-400 block mb-1">
                      1. AI Client / IDE
                    </span>
                    <p className="text-muted-foreground">
                      Antigravity, Cursor, VS Code Copilot, Claude, atau ChatGPT mengirim tool call via Streamable HTTP +{" "}
                      <code>?profile=builder</code>.
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <span className="font-bold text-blue-600 dark:text-blue-400 block mb-1">
                      2. Workspace Endpoint (<code>/api/mcp/w/&#123;slug&#125;</code>)
                    </span>
                    <p className="text-muted-foreground">
                      Memvalidasi MCP Token (6 scope granular) atau OAuth 2.1 + PKCE, mengunci target workspace, dan menerapkan
                      rate-limit per IP &amp; tenant.
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/40 border border-border">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 block mb-1">
                      3. CMS + Sandbox + Hosting
                    </span>
                    <p className="text-muted-foreground">
                      Eksekusi skema, konten, media, Live Sandbox Preview, audit kualitas, dan snapshot rilis — produksi tetap
                      dirilis admin di <strong>Infrastructure → Hosting</strong>.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* ============================================================= */}
            {/* 2. CARA PENGGUNAAN MCP WORKSPACE (STEP-BY-STEP) */}
            {/* ============================================================= */}
            <div id="mcp-workspace-guide" className="scroll-mt-24 space-y-6">
              <div className="flex items-center gap-2.5 border-b border-border pb-3">
                <div className="w-8 h-8 rounded-lg bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center text-violet-600 dark:text-violet-400">
                  <Workflow className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Cara Penggunaan MCP Workspace</h2>
                  <p className="text-xs text-muted-foreground">
                    Panduan langkah demi langkah dari pembuatan MCP Token hingga rilis website produksi
                  </p>
                </div>
              </div>

              {/* Prasyarat Free vs Paid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-border bg-card space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    Tersedia di Semua Paket (Termasuk Free)
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Akses penuh untuk manajemen skema (Content Types, Single Types, Components, Groups), CRUD konten &amp; sample
                    seeding, Media Library, Webhooks, OpenAPI spec, dan inspeksi status project.
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-violet-500/30 bg-violet-500/5 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <Sparkles className="w-4 h-4 text-violet-500" />
                    Membutuhkan Workspace Berbayar / Hosting Aktif
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    <strong>Live Sandbox Preview</strong> (<code>start_preview</code>, <code>apply_preview_changes</code>,{" "}
                    <code>verify_preview_build</code>, <code>save_preview_changes</code>) serta staging deploy (
                    <code>deploy_to_sacms</code>, <code>deploy_website_patch</code>) dan SaCMS Cloud Hosting.
                  </p>
                </div>
              </div>

              {/* Step 1: MCP Token Warning + Scopes */}
              <div className="p-5 rounded-2xl border border-border bg-card space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-violet-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <h3 className="text-base font-bold text-foreground">
                    Buat MCP Token (atau Gunakan OAuth 2.1)
                  </h3>
                </div>

                <div className="flex items-start gap-2.5 p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>Penting:</strong> Jangan gunakan REST API Key dari menu <em>API Keys</em> — MCP Server hanya menerima{" "}
                    <strong>MCP Token</strong> (dibuat di{" "}
                    <code className="font-mono font-bold">Dashboard → [Tenant] → Developer → MCP</code>, berlaku 90 hari) atau
                    login otomatis <strong>OAuth 2.1 + PKCE</strong>. Memakai REST API Key akan menghasilkan{" "}
                    <code>401 Unauthorized</code>.
                  </span>
                </div>

                <ol className="list-decimal pl-5 space-y-1.5 text-xs sm:text-sm text-foreground/85">
                  <li>
                    Buka <code>https://sacms.cloud/dashboard/&#123;tenant-slug&#125;/developer/mcp</code>.
                  </li>
                  <li>
                    Klik <strong>Buat MCP Token Baru</strong>, beri nama client (mis. <em>Cursor Dev</em> atau{" "}
                    <em>Antigravity Builder</em>), dan centang scope sesuai prinsip <em>least privilege</em>.
                  </li>
                  <li>
                    Salin token segera setelah dibuat — secret hanya ditampilkan sekali (server hanya menyimpan hash SHA-256).
                  </li>
                </ol>

                {/* 6 Scopes Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                  {WORKSPACE_SCOPE_DOCS.map((s) => (
                    <div key={s.scope} className="p-2.5 rounded-lg border border-border bg-muted/40 text-xs">
                      <code className="font-mono font-bold text-violet-600 dark:text-violet-400">{s.label}</code>
                      <p className="text-muted-foreground mt-0.5 leading-snug">{s.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Step 2: Interactive Endpoint & Tool Profile Configurator */}
              <div className="p-5 rounded-2xl border border-border bg-card space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-violet-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <h3 className="text-base font-bold text-foreground">
                    Pilih Endpoint Workspace &amp; Tool Profile
                  </h3>
                </div>

                <p className="text-xs sm:text-sm text-muted-foreground">
                  Gunakan URL <strong>workspace-scoped</strong> (<code>/api/mcp/w/&#123;slug&#125;</code>) agar token milik
                  workspace lain ditolak otomatis dengan <code>403 WRONG_WORKSPACE</code>. Tambahkan parameter{" "}
                  <code>?profile=</code> agar daftar tool di AI client tetap fokus dan hemat konteks.
                </p>

                {/* Interactive Controls */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-muted/50 border border-border">
                  <div className="space-y-1.5">
                    <label htmlFor="docs-tenant-slug" className="text-xs font-bold text-foreground">
                      Slug Workspace Anda
                    </label>
                    <input
                      id="docs-tenant-slug"
                      type="text"
                      value={tenantSlug}
                      onChange={(e) => setTenantSlug(e.target.value)}
                      placeholder="my-workspace"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold text-foreground block">Tool Profile</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {WORKSPACE_PROFILE_DOCS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedProfile(p.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                            selectedProfile === p.id
                              ? "bg-violet-600 text-white border-violet-600 shadow-xs"
                              : "bg-background text-muted-foreground border-border hover:text-foreground"
                          }`}
                        >
                          {p.id} ({profileCounts[p.id]})
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Endpoint Card */}
                <div className="p-4 rounded-xl border border-violet-500/30 bg-violet-500/5 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-violet-600 text-white font-mono shrink-0">
                        POST / GET / DELETE
                      </span>
                      <code className="text-xs sm:text-sm font-mono font-bold text-foreground break-all">
                        {mcpServerUrl}
                      </code>
                    </div>
                    <CopyButton text={mcpServerUrl} />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Endpoint di atas otomatis tersinkron ke seluruh snippet konfigurasi AI Client di bawah. Auth didukung via{" "}
                    <code>Authorization: Bearer YOUR_MCP_TOKEN</code>, query <code>?token=...</code> (untuk client web tanpa
                    header kustom), atau <strong>OAuth 2.1 + PKCE</strong> (RFC 9728).
                  </p>
                </div>

                {/* Profile Breakdown */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {WORKSPACE_PROFILE_DOCS.map((p) => (
                    <div
                      key={p.id}
                      className={`p-3.5 rounded-xl border text-xs transition-colors ${
                        selectedProfile === p.id
                          ? "border-violet-500/50 bg-violet-500/5"
                          : "border-border bg-muted/30"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-bold text-foreground">
                          <code>?profile={p.id}</code> — {p.label}
                        </span>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-muted text-foreground font-semibold">
                          {profileCounts[p.id]} tools
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-violet-600 dark:text-violet-400 mb-1">
                        {p.recommendedFor}
                      </p>
                      <p className="text-muted-foreground leading-relaxed">{p.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Step 3: Canonical 5-Phase Workflow */}
              <div className="p-5 rounded-2xl border border-border bg-card space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-violet-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <h3 className="text-base font-bold text-foreground">
                    Alur Kerja Resmi 5 Fase (Build → Audit → Release)
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl border border-border bg-muted/30 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                      Phase 0 · Plan
                    </span>
                    <p className="font-bold text-foreground">Arsitektur &amp; Desain</p>
                    <p className="text-muted-foreground leading-relaxed">
                      <code>start_website_build</code> → <code>get_design_presets</code> → <code>save_build_plan</code> (atau{" "}
                      <code>apply_website_template</code> pada workspace kosong).
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-border bg-muted/30 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      Phase 1 · Schema
                    </span>
                    <p className="font-bold text-foreground">Skema &amp; Migrasi</p>
                    <p className="text-muted-foreground leading-relaxed">
                      <code>get_full_schema</code> + <code>list_field_types</code> → dry-run{" "}
                      <code>plan_schema_migration</code> → sinkron <code>site-settings</code>.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-border bg-muted/30 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Phase 2 · Data
                    </span>
                    <p className="font-bold text-foreground">Media &amp; Konten</p>
                    <p className="text-muted-foreground leading-relaxed">
                      <code>import_media_from_url</code> → <code>plan_sample_content</code> →{" "}
                      <code>seed_sample_content(mediaIds)</code> → <code>verify_sample_batch</code>.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-border bg-muted/30 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      Phase 3–4 · Sandbox
                    </span>
                    <p className="font-bold text-foreground">Build &amp; Audit</p>
                    <p className="text-muted-foreground leading-relaxed">
                      <code>start_preview</code> → <code>apply_preview_changes</code> →{" "}
                      <code>verify_preview_build</code> + <code>audit_website_quality</code> (Grade A/B) →{" "}
                      <code>save_preview_changes</code>.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Release · Admin
                    </span>
                    <p className="font-bold text-foreground">Tag &amp; Produksi</p>
                    <p className="text-muted-foreground leading-relaxed">
                      <code>tag_system_release</code> → <code>run_release_readiness_check</code> → Admin klik{" "}
                      <strong>Deploy Production</strong> di <em>Infrastructure → Hosting</em>.
                    </p>
                  </div>
                </div>
              </div>

              {/* Troubleshooting Table */}
              <div className="p-5 rounded-2xl border border-border bg-card space-y-3">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-orange-500" />
                  Troubleshooting Cepat MCP Workspace
                </h3>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/80 text-foreground/80 font-semibold border-b border-border">
                      <tr>
                        <th className="p-3">Error / Status</th>
                        <th className="p-3">Penyebab</th>
                        <th className="p-3">Solusi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      <tr>
                        <td className="p-3 font-mono font-bold text-rose-600 dark:text-rose-400">401 Unauthorized</td>
                        <td className="p-3 text-muted-foreground">Memakai REST API Key biasa, token kedaluwarsa (&gt;90 hari), atau header salah.</td>
                        <td className="p-3 text-muted-foreground">Buat <strong>MCP Token</strong> di <code>Developer → MCP</code> atau login ulang via OAuth 2.1.</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-mono font-bold text-rose-600 dark:text-rose-400">403 WRONG_WORKSPACE</td>
                        <td className="p-3 text-muted-foreground">Token milik workspace A dipakai ke <code>/api/mcp/w/workspace-B</code>.</td>
                        <td className="p-3 text-muted-foreground">Samakan slug workspace di URL dengan workspace asal token.</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-mono font-bold text-amber-600 dark:text-amber-400">402 PAYMENT_REQUIRED</td>
                        <td className="p-3 text-muted-foreground">Langganan workspace tidak aktif / <em>lapsed</em>.</td>
                        <td className="p-3 text-muted-foreground">Aktifkan kembali status langganan di <code>Dashboard → Subscriptions</code>.</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-mono font-bold text-amber-600 dark:text-amber-400">Sandbox / Hosting ditolak</td>
                        <td className="p-3 text-muted-foreground">Workspace masih pada paket Free tanpa Hosting aktif.</td>
                        <td className="p-3 text-muted-foreground">Upgrade workspace ke paket berbayar atau aktifkan Cloud Edge Hosting.</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-mono font-bold text-amber-600 dark:text-amber-400">429 Too Many Requests</td>
                        <td className="p-3 text-muted-foreground">Batas rate limit IP (120 req/menit) atau limit plan terlampaui.</td>
                        <td className="p-3 text-muted-foreground">Tunggu sesuai header <code>Retry-After</code> dan gunakan <code>?profile=builder</code>.</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* ============================================================= */}
            {/* 3. AI CLIENT & IDE SETUP GUIDES (8 PLATFORMS) */}
            {/* ============================================================= */}
            <div id="mcp-ide-setup" className="scroll-mt-24 space-y-6">
              <div className="flex items-center gap-2.5 border-b border-border pb-3">
                <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center text-purple-600 dark:text-purple-400">
                  <Laptop className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Setup AI Client &amp; IDE</h2>
                  <p className="text-xs text-muted-foreground">
                    Konfigurasi siap salin untuk 8 platform (otomatis mengikuti slug &amp; profile di atas)
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 p-1.5 rounded-xl bg-muted border border-border">
                {MCP_CLIENT_PLATFORMS.map((p) => {
                  const isActive = selectedPlatform === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlatform(p.id)}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                        isActive
                          ? "bg-card text-foreground shadow-sm border border-border"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span>{p.icon}</span>
                      <span>{p.name}</span>
                    </button>
                  )
                })}
              </div>

              <div className="p-6 rounded-2xl border border-border bg-card shadow-sm space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-4">
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{activePlatformData.icon}</span>
                    <div>
                      <h3 className="text-lg font-bold text-foreground">Integrasi {activePlatformData.name}</h3>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${activePlatformData.badgeColor}`}
                        >
                          {activePlatformData.badge}
                        </span>
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {activePlatformData.transport}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground font-mono bg-muted px-3 py-1 rounded-md">
                    Lokasi: <span className="text-foreground font-semibold">{activePlatformData.configPath}</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Langkah Setup</h4>
                  <ol className="space-y-2 text-xs sm:text-sm text-foreground/85 ml-4 list-decimal marker:font-bold marker:text-violet-600">
                    {activePlatformData.steps.map((step, idx) => (
                      <li key={idx} className="pl-1 leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>

                <CodeBlock
                  code={activePlatformData.getConfig(mcpServerUrl)}
                  language={activePlatformData.language}
                  filename={activePlatformData.configPath}
                />

                {activePlatformData.notes && (
                  <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/40 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Catatan untuk {activePlatformData.name}:
                    </div>
                    {activePlatformData.notes.map((note, i) => (
                      <p key={i}>• {note}</p>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* ============================================================= */}
            {/* 4. MCP RESOURCES & PROMPTS */}
            {/* ============================================================= */}
            <div id="mcp-resources-prompts" className="scroll-mt-24 space-y-6">
              <div className="flex items-center gap-2.5 border-b border-border pb-3">
                <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">MCP Resources &amp; Prompts</h2>
                  <p className="text-xs text-muted-foreground">
                    Konteks siap baca (Resources) dan template alur kerja bawaan (Prompts) di Workspace MCP Server
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl border border-border bg-card space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <FileText className="w-4 h-4 text-violet-500" />
                    Resources ({WORKSPACE_MCP_RESOURCES.length})
                  </div>
                  <div className="space-y-2.5">
                    {WORKSPACE_MCP_RESOURCES.map((res) => (
                      <div key={res.uri} className="p-3 rounded-xl border border-border bg-muted/40 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono font-bold text-violet-600 dark:text-violet-400">{res.uri}</code>
                          <span className="text-[10px] font-mono text-muted-foreground">{res.mimeType}</span>
                        </div>
                        <p className="font-semibold text-foreground">{res.title}</p>
                        <p className="text-muted-foreground leading-relaxed">{res.description}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-5 rounded-2xl border border-border bg-card space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <MessageSquareCode className="w-4 h-4 text-emerald-500" />
                    Prompts ({WORKSPACE_MCP_PROMPTS.length})
                  </div>
                  <div className="space-y-2.5">
                    {WORKSPACE_MCP_PROMPTS.map((pr) => (
                      <div key={pr.name} className="p-3 rounded-xl border border-border bg-muted/40 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono font-bold text-emerald-600 dark:text-emerald-400">/{pr.name}</code>
                          <span className="text-[10px] font-mono text-muted-foreground">
                            args: {pr.args.join(", ")}
                          </span>
                        </div>
                        <p className="font-semibold text-foreground">{pr.title}</p>
                        <p className="text-muted-foreground leading-relaxed">{pr.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* ============================================================= */}
            {/* 5. COMPLETE WORKSPACE MCP TOOL REFERENCE (104 TOOLS) */}
            {/* ============================================================= */}
            <div id="mcp-tools" className="scroll-mt-24 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Referensi Tool Workspace MCP</h2>
                    <p className="text-xs text-muted-foreground">
                      Katalog lengkap seluruh {WORKSPACE_MCP_TOOLS.length} tool terdaftar beserta scope, profile, dan argumen
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 self-start sm:self-auto">
                  Menampilkan {filteredTools.length} / {WORKSPACE_MCP_TOOLS.length} Tool
                </span>
              </div>

              {/* Filter Bar: Profile + Category */}
              <div className="space-y-3 p-4 rounded-xl border border-border bg-card">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
                    Filter Profile:
                  </span>
                  {(["full", "builder", "content", "ops"] as WorkspaceMcpProfile[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setToolProfileFilter(p)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        toolProfileFilter === p
                          ? "bg-violet-600 text-white border-violet-600"
                          : "bg-muted/50 text-muted-foreground border-border hover:text-foreground"
                      }`}
                    >
                      {p} ({profileCounts[p]})
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TOOL_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        selectedCategory === cat.id
                          ? "bg-foreground text-background"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tools Grid */}
              {filteredTools.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-card/60 p-10 text-center space-y-3">
                  <Search className="w-8 h-8 mx-auto text-muted-foreground/40" />
                  <p className="text-sm font-bold text-foreground">Tidak ada tool MCP yang cocok</p>
                  <p className="text-xs text-muted-foreground">
                    Coba ubah kata kunci pencarian atau pilih profile/kategori lain.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("")
                      setSelectedCategory("all")
                      setToolProfileFilter("full")
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
                  >
                    Reset Filter
                  </button>
                </div>
              ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredTools.map((tool) => (
                  <div
                    key={tool.name}
                    className="p-4 rounded-xl border border-border/80 bg-card shadow-xs space-y-2 hover:border-violet-500/40 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <code className="text-xs sm:text-sm font-mono font-bold text-violet-600 dark:text-violet-400">
                        {tool.name}
                      </code>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            HINT_BADGE_STYLES[tool.hint]
                          }`}
                        >
                          {tool.hint}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                          scope: {tool.scope}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{tool.summary}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-muted-foreground">
                      <span>
                        {tool.args && tool.args.length > 0 ? (
                          <>
                            args: <code className="text-foreground/80">{tool.args.join(", ")}</code>
                          </>
                        ) : (
                          "tanpa argumen"
                        )}
                      </span>
                      <div className="flex gap-1">
                        {tool.profiles
                          .filter((p) => p !== "full")
                          .map((p) => (
                            <span
                              key={p}
                              className="px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-700 dark:text-violet-300 text-[10px]"
                            >
                              {p}
                            </span>
                          ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>

            {/* ============================================================= */}
            {/* 6. LOCALHOST TUNNELING */}
            {/* ============================================================= */}
            <div id="mcp-tunneling" className="scroll-mt-24 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
                  <Globe className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Tunneling untuk Development Lokal</h2>
                  <p className="text-xs text-muted-foreground">
                    Menghubungkan AI client berbasis cloud (ChatGPT, Claude Web) ke instance SaCMS self-hosted lokal
                  </p>
                </div>
              </div>

              <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 text-xs sm:text-sm text-foreground/85 space-y-4">
                <div className="flex gap-2.5 items-start">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p>
                    Client lokal seperti <strong>Antigravity</strong>, <strong>Cursor</strong>, dan <strong>VS Code</strong>{" "}
                    bisa langsung mengakses <code>http://localhost:3000/api/mcp/w/&#123;slug&#125;</code>. Untuk client berbasis
                    cloud (seperti <strong>ChatGPT</strong> atau <strong>Claude.ai</strong>), gunakan domain produksi{" "}
                    <code>https://sacms.cloud</code> atau ekspos localhost lewat tunnel HTTPS:
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div className="space-y-2">
                    <span className="font-bold text-foreground block">Opsi A: Cloudflare Tunnel (Gratis &amp; Cepat)</span>
                    <CodeBlock code="cloudflared tunnel --url http://localhost:3000" language="bash" />
                  </div>
                  <div className="space-y-2">
                    <span className="font-bold text-foreground block">Opsi B: ngrok Tunnel</span>
                    <CodeBlock code="ngrok http 3000" language="bash" />
                  </div>
                </div>
              </div>
            </div>

            {/* ============================================================= */}
            {/* 7. AI PROMPT RECIPES */}
            {/* ============================================================= */}
            <div id="mcp-recipes" className="scroll-mt-24 space-y-6">
              <div className="flex items-center gap-2.5 border-b border-border pb-3">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Prompt Siap Pakai (Workspace MCP)</h2>
                  <p className="text-xs text-muted-foreground">
                    Template prompt terverifikasi sesuai nama tool aktual di Workspace MCP v{WORKSPACE_MCP_VERSION}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {WORKSPACE_PROMPT_RECIPES.map((recipe, i) => (
                  <div
                    key={i}
                    className="p-4 rounded-xl border border-border bg-card shadow-sm flex flex-col justify-between gap-3 hover:border-violet-500/40 transition-colors"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300">
                          {recipe.category}
                        </span>
                        <CopyButton text={recipe.prompt} />
                      </div>
                      <h3 className="font-bold text-sm text-foreground mb-1.5">{recipe.title}</h3>
                      <p className="text-xs text-muted-foreground italic bg-muted/40 p-2.5 rounded-lg border border-border/60 leading-relaxed font-mono">
                        &ldquo;{recipe.prompt}&rdquo;
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <hr className="border-border" />

          {/* ================================================================= */}
          {/* REST API & SDK DOCUMENTATION */}
          {/* ================================================================= */}
          <section id="introduction" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight">
              Dokumentasi Public REST API
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              REST API publik untuk mengambil data konten workspace Anda, lengkap dengan filtering bergaya Strapi, populate
              relasi, pagination, pencarian full-text, dan spesifikasi OpenAPI 3.0 live di{" "}
              <code>{origin}/api/public/[tenant-slug]/openapi.json</code>.
            </p>
            <div className="bg-muted rounded-xl p-4 border border-border flex items-center gap-3 font-mono text-xs sm:text-sm">
              <Terminal className="w-5 h-5 text-muted-foreground shrink-0" />
              <code className="text-foreground">Base URL: {origin}/api/public/[tenant-slug]</code>
            </div>
          </section>

          <section id="authentication" className="scroll-mt-24 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="bg-orange-100 dark:bg-orange-500/20 p-2 rounded-lg text-orange-600 dark:text-orange-400">
                <Key className="w-5 h-5" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">Autentikasi REST &amp; GraphQL</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Sertakan <strong>REST API Key</strong> yang dibuat di <strong>Dashboard → [Tenant] → Developer → API Keys</strong>{" "}
              (berbeda dari MCP Token). Untuk frontend publik yang hanya membaca konten terpublikasi, gunakan read-only key atau
              endpoint publik tanpa pernah menaruh write key di kode browser.
            </p>
            <CodeBlock
              code={`x-api-key: your_rest_api_key_here\n# Atau menggunakan header Authorization:\nAuthorization: Bearer your_rest_api_key_here`}
              language="http"
              filename="Headers"
            />
          </section>

          <section id="sdk" className="scroll-mt-24 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="bg-emerald-100 dark:bg-emerald-500/20 p-2 rounded-lg text-emerald-600 dark:text-emerald-400">
                <Terminal className="w-5 h-5" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">TypeScript SDK (@sacms/sdk)</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Query builder bertipe kuat dengan retry rate-limit otomatis dan generator tipe langsung dari skema workspace Anda.
            </p>

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-foreground">1. Instalasi</h3>
              <CodeBlock code={`bun add @sacms/sdk\n# atau dengan npm:\nnpm install @sacms/sdk`} language="bash" filename="Terminal" />
            </div>

            <div className="space-y-3 pt-2">
              <h3 className="text-sm font-bold text-foreground">2. Generate Tipe TypeScript dari Skema</h3>
              <CodeBlock
                code={`bunx @sacms/sdk generate --url ${origin} --tenant ${tenantSlug || "my-workspace"} --token YOUR_API_KEY --out src/types/sacms.ts`}
                language="bash"
                filename="Terminal CLI"
              />
            </div>

            <div className="space-y-3 pt-2">
              <h3 className="text-sm font-bold text-foreground">3. Contoh Next.js 16 App Router Server Component</h3>
              <CodeBlock
                code={`import { SaCMS } from '@sacms/sdk'
import type { SaCMSRegistry } from './types/sacms'

export const sacms = new SaCMS<SaCMSRegistry>({
  baseUrl: process.env.NEXT_PUBLIC_SACMS_API_URL || '${origin}',
  tenant: process.env.NEXT_PUBLIC_SACMS_TENANT || '${tenantSlug || "my-workspace"}',
  token: process.env.SACMS_API_KEY || 'YOUR_API_KEY'
})

export default async function ArticlesPage() {
  const { data: articles } = await sacms.collection('articles').findMany({
    pagination: { page: 1, pageSize: 10 },
    sort: 'createdAt:desc',
  })

  return (
    <main className="max-w-4xl mx-auto py-12">
      <h1 className="text-3xl font-bold mb-6">Artikel Terbaru</h1>
      <div className="grid gap-4">
        {articles.map((article) => (
          <article key={article.id} className="p-4 border rounded-xl">
            <h2 className="text-xl font-bold">{article.title}</h2>
            <p className="text-sm text-muted-foreground mt-1">
              {new Date(article.createdAt).toLocaleDateString('id-ID')}
            </p>
          </article>
        ))}
      </div>
    </main>
  )
}`}
                language="typescript"
                filename="app/articles/page.tsx"
              />
            </div>

            <div className="space-y-3 pt-2">
              <h3 className="text-sm font-bold text-foreground">4. Autentikasi Member (End-User)</h3>
              <CodeBlock
                code={`const session = await sacms.auth.login(email, password)
const { user } = await sacms.auth.me(session.accessToken)
await sacms.auth.updateMe(session.accessToken, { name: 'Nama Baru' })
const refreshed = await sacms.auth.refresh(session.refreshToken)
await sacms.auth.logout(session.refreshToken)`}
                language="typescript"
                filename="Member Auth"
              />
            </div>
          </section>

          <section id="content-api" className="scroll-mt-24 space-y-6">
            <div className="flex items-center gap-2.5">
              <div className="bg-blue-100 dark:bg-blue-500/20 p-2 rounded-lg text-blue-600 dark:text-blue-400">
                <Database className="w-5 h-5" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">Content API (Collections)</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Ambil daftar entri dari sebuah Content Type lengkap dengan pagination, full-text search, dan populate relasi.
            </p>
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-xs font-bold bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-400 rounded">
                  GET
                </span>
                <code className="text-sm font-semibold font-mono">/api/public/[tenant]/content/[contentTypeSlug]</code>
              </div>
              <CodeBlock
                code={`fetch('${origin}/api/public/${tenantSlug || "my-workspace"}/content/articles?filters[title][$contains]=Next.js&limit=10', {
  headers: {
    'x-api-key': 'YOUR_API_KEY'
  }
})`}
                language="typescript"
                filename="Contoh Request"
              />
            </div>
          </section>

          <section id="filtering" className="scroll-mt-24 space-y-6">
            <h3 className="text-xl font-bold tracking-tight">Operator Filtering Lanjutan</h3>
            <p className="text-sm text-muted-foreground">
              SaCMS memakai sintaks filter kompatibel Strapi: <code>?filters[field][$operator]=value</code>.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 rounded-lg border border-border bg-background flex justify-between items-center">
                <span className="text-pink-600 dark:text-pink-400 font-bold">$eq, $ne</span>
                <span className="text-muted-foreground uppercase">Equal / Not Equal</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-background flex justify-between items-center">
                <span className="text-pink-600 dark:text-pink-400 font-bold">$gt, $gte, $lt, $lte</span>
                <span className="text-muted-foreground uppercase">Perbandingan Angka / Tanggal</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-background flex justify-between items-center">
                <span className="text-pink-600 dark:text-pink-400 font-bold">$contains, $startsWith</span>
                <span className="text-muted-foreground uppercase">Pencarian Teks (Case-Insensitive)</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-background flex justify-between items-center">
                <span className="text-pink-600 dark:text-pink-400 font-bold">$in, $notIn</span>
                <span className="text-muted-foreground uppercase">Array Inclusion (Koma)</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-background flex justify-between items-center">
                <span className="text-pink-600 dark:text-pink-400 font-bold">$null, $notNull</span>
                <span className="text-muted-foreground uppercase">Cek Nilai Kosong / Ada</span>
              </div>
            </div>
          </section>

          <section id="single-types" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-bold tracking-tight">Single Types API</h2>
            <p className="text-sm text-muted-foreground">
              Ambil data singleton seperti Pengaturan Situs (<code>site-settings</code>), Homepage, atau halaman Tentang Kami.
            </p>
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-xs font-bold bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-400 rounded">
                  GET
                </span>
                <code className="text-sm font-semibold font-mono">/api/public/[tenant]/single/[singleTypeSlug]</code>
              </div>
              <CodeBlock
                code={`fetch('${origin}/api/public/${tenantSlug || "my-workspace"}/single/site-settings', {
  headers: {
    'x-api-key': 'YOUR_API_KEY'
  }
})`}
                language="typescript"
                filename="Contoh Request"
              />
            </div>
          </section>

          <section id="graphql" className="scroll-mt-24 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="bg-pink-100 dark:bg-pink-500/20 p-2 rounded-lg text-pink-600 dark:text-pink-400">
                <Code2 className="w-5 h-5" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">Dynamic GraphQL API</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Eksekusi query dan mutation GraphQL yang dibangkitkan dinamis dari skema workspace Anda.
            </p>
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-xs font-bold bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-400 rounded">
                  POST
                </span>
                <code className="text-sm font-semibold font-mono">/api/public/[tenant]/graphql</code>
              </div>
              <CodeBlock
                code={`query GetArticles {
  articles(limit: 5, sort: "createdAt:desc") {
    data {
      id
      title
      slug
      publishedAt
    }
    meta {
      pagination {
        total
        page
        pageSize
      }
    }
  }
}`}
                language="graphql"
                filename="Contoh Query GraphQL"
              />
            </div>
          </section>

          <hr className="border-border" />

          {/* ================================================================= */}
          {/* ENTERPRISE INFRASTRUCTURE & CUSTOM DOMAINS */}
          {/* ================================================================= */}
          <section id="dedicated-db" className="scroll-mt-24 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="bg-amber-100 dark:bg-amber-500/20 p-2 rounded-lg text-amber-600 dark:text-amber-400">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">Database &amp; Storage Khusus Enterprise</h2>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Seluruh paket reguler (<strong>Gratis, Standar/Starter, Profesional, serta Bisnis &amp; Agensi</strong>) berjalan
              di infrastruktur PostgreSQL &amp; Object Storage terkelola SaCMS dengan isolasi logis per workspace tanpa perlu
              mengurus server sendiri.
            </p>
            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 text-xs sm:text-sm space-y-2">
              <div className="flex items-center gap-2 font-bold text-foreground">
                <Lock className="w-4 h-4 text-amber-500" />
                Eksklusif Pemegang Lisensi Enterprise Aktif
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Akun dengan <strong>Lisensi Enterprise aktif</strong> memperoleh database PostgreSQL dedicated otomatis saat
                aktivasi lisensi, sekaligus akses ke panel <strong>Infrastruktur</strong> (<code>/dashboard/infrastructure</code>)
                untuk menyambungkan server VPS sendiri via SSH (One-Click Provisioning), <strong>BYODB PostgreSQL</strong>, dan{" "}
                <strong>BYOS MinIO / S3</strong>.
              </p>
            </div>
          </section>

          <section id="webhooks" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-bold tracking-tight">Webhooks: Tanda Tangan &amp; Pengiriman Ulang</h2>
            <p className="text-sm text-muted-foreground">
              SaCMS mengirim <code>POST</code> berisi JSON <code>{"{ event, timestamp, data, tenant: { id, slug } }"}</code>. Balas
              dengan status 2xx dalam 10 detik. Status lain atau timeout dihitung gagal.
            </p>
            <ul className="list-disc pl-5 space-y-1 text-sm text-muted-foreground">
              <li><code>X-Webhook-Event</code>: nama event, mis. <code>content.published</code>.</li>
              <li><code>X-Webhook-Timestamp</code>: waktu pengiriman (ISO 8601).</li>
              <li><code>X-Webhook-ID</code>: ID konfigurasi webhook. Ini bukan ID unik per pengiriman.</li>
              <li><code>X-Webhook-Signature</code>: <code>sha256=HMAC_SHA256(secret, body)</code>.</li>
              <li><code>X-Webhook-Signature-V2</code>: <code>t=&lt;waktu&gt;,v1=HMAC_SHA256(secret, &quot;&lt;waktu&gt;.&lt;body&gt;&quot;)</code>. Pakai yang ini, karena waktunya ikut ditandatangani.</li>
              <li><code>X-Webhook-Retry-Attempt</code>: hanya ada pada pengiriman ulang.</li>
            </ul>
            <p className="text-sm text-muted-foreground">
              Kedua header tanda tangan hanya dikirim jika webhook punya secret. Verifikasi terhadap body mentah:
            </p>
            <pre className="rounded-xl border bg-muted/40 p-4 text-xs">{"import { createHmac, timingSafeEqual } from \"node:crypto\"\n\nexport async function POST(request: Request) {\n  const body = await request.text() // raw body, before JSON.parse\n  const header = request.headers.get(\"x-webhook-signature-v2\") ?? \"\"\n  const [, t, v1] = /^t=(.+),v1=([0-9a-f]{64})$/.exec(header) ?? []\n  if (!t || Math.abs(Date.now() - Date.parse(t)) > 5 * 60_000) {\n    return new Response(\"stale or unsigned\", { status: 401 })\n  }\n  const expected = createHmac(\"sha256\", process.env.SACMS_WEBHOOK_SECRET!)\n    .update(t + \".\" + body)\n    .digest(\"hex\")\n  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(v1))) {\n    return new Response(\"bad signature\", { status: 401 })\n  }\n  const { event, data } = JSON.parse(body)\n  return new Response(\"ok\")\n}"}</pre>
            <p className="text-sm text-muted-foreground">
              Pengiriman yang gagal masuk antrean dan dicoba maksimal 5 kali (termasuk yang pertama), dengan jeda minimal 1 detik,
              5 detik, 30 detik, dan 5 menit. Antrean diproses berkala (tiap 2 menit), jadi jeda sebenarnya bisa lebih lama. Setelah
              itu statusnya <code>exhausted</code>. Satu event bisa sampai lebih dari sekali, jadi buat penerima Anda idempoten.
              Pengiriman ulang memakai body yang sama dengan <code>t</code> yang baru.
            </p>
          </section>

          <section id="domains" className="scroll-mt-24 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="bg-cyan-100 dark:bg-cyan-500/20 p-2 rounded-lg text-cyan-600 dark:text-cyan-400">
                <Server className="w-5 h-5" />
              </div>
              <h2 className="text-2xl font-bold tracking-tight">Custom Domains &amp; Konfigurasi DNS</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Hubungkan domain apex maupun subdomain kustom ke workspace SaCMS Anda melalui{" "}
              <strong>Dashboard Workspace → Infrastructure → Domains</strong>.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-border bg-card space-y-2">
                <div className="font-bold text-foreground">1. Apex / Root Domain (mis. perusahaan.com)</div>
                <ul className="space-y-1 text-muted-foreground font-mono">
                  <li>
                    • <strong>A Record</strong>: Host <code>@</code> → <code>164.68.116.79</code>
                  </li>
                  <li>
                    • <strong>TXT Record</strong>: Host <code>_sacms-challenge</code> → <code>&lt;token-verifikasi&gt;</code>
                  </li>
                </ul>
              </div>
              <div className="p-4 rounded-xl border border-border bg-card space-y-2">
                <div className="font-bold text-foreground">2. Subdomain (mis. cms.perusahaan.com)</div>
                <ul className="space-y-1 text-muted-foreground font-mono">
                  <li>
                    • <strong>CNAME Record</strong>: Host <code>cms</code> → <code>cname.sacms.cloud</code>
                  </li>
                  <li>
                    • <strong>TXT Record</strong>: Host <code>_sacms-challenge.cms</code> →{" "}
                    <code>&lt;token-verifikasi&gt;</code>
                  </li>
                </ul>
              </div>
            </div>

            <div className="p-4 rounded-xl border bg-muted/40 space-y-2 text-xs">
              <div className="font-bold text-foreground">Langkah Aktivasi di Dashboard:</div>
              <ol className="list-decimal pl-5 space-y-1 text-muted-foreground">
                <li>
                  Buka <strong>Dashboard Workspace → Infrastructure → Domains</strong> lalu tambahkan domain Anda.
                </li>
                <li>Salin DNS record dan token verifikasi TXT yang ditampilkan ke panel DNS registrar / Cloudflare Anda.</li>
                <li>
                  Klik <strong>Verifikasi DNS</strong> — setelah propagasi selesai, sertifikat SSL HTTPS akan aktif otomatis.
                </li>
              </ol>
            </div>
          </section>
        </main>
      </div>
    </div>
  )
}
