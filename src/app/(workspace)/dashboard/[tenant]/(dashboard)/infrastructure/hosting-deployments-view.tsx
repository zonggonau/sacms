"use client"

import { useState, useEffect, useCallback } from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { copyToClipboard } from "@/lib/clipboard"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Rocket,
  Globe,
  ExternalLink,
  Copy,
  CheckCircle2,
  RefreshCw,
  Server,
  Zap,
  Bot,
  ArrowRight,
  Terminal,
  Link2,
  Loader2,
  Activity,
  ShieldCheck,
  Cpu,
  HardDrive,
  Check,
  AlertTriangle,
  Clock,
  Radio,
  Share2,
  Plus,
  Trash2,
  Sparkles,
  Info,
  Star,
  LayoutDashboard,
  FileText,
} from "lucide-react"
import { toast } from "sonner"
import Link from "next/link"
import { PreviewSessionsCard, type PreviewEntry } from "./preview-sessions-card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { BuyDomainDialog } from "@/components/domains/buy-domain-dialog"
import { parseDomainInfo, getExpectedDnsRecords, ExpectedDnsRecord, DnsDiagnosticsResult, PUBLIC_GATEWAY_IP, PUBLIC_CNAME_TARGET } from "@/lib/domain-parser"

// ─── Shared types ────────────────────────────────────────────────────────────

interface VercelDeploymentData {
  url: string
  subdomain: string | null
  projectId: string | null
  customDomain: string | null
  status?: string
  updatedAt?: string
}

interface PingMetrics {
  status: number
  statusText: string
  latencyMs: number
  regionCode: string | null
  server: string
  ssl: boolean
  checkedAt: string
}

type DomainTarget = "cms" | "workspace"

// "api" (Headless API Gateway) used to be a third destination here, but a
// custom domain only ever needs to land a human on CMS or the Workspace Hub
// — which page they see after login already follows their role (CMS roles
// go straight to /cms, owner/admin go straight to the workspace), so a
// dedicated "api" portal target was redundant. Removed per product
// decision; the REST/GraphQL API itself is unaffected (still reachable at
// /api/public/... regardless of a domain's portal target).
const DOMAIN_TARGETS: { value: DomainTarget; label: string; desc: string; icon: React.ReactNode; example: string }[] = [
  {
    value: "cms",
    label: "CMS Content Manager",
    desc: "Langsung masuk ke manajer konten tenant",
    icon: <FileText className="h-3.5 w-3.5" />,
    example: "admin.domain.com → /cms",
  },
  {
    value: "workspace",
    label: "Workspace Hub",
    desc: "Langsung masuk ke dashboard workspace",
    icon: <LayoutDashboard className="h-3.5 w-3.5" />,
    example: "portal.domain.com → /workspace",
  },
]

interface DomainItem {
  id: string
  domain: string
  status: "verified" | "pending" | "failed"
  isPrimary?: boolean
  target?: DomainTarget
  verifiedAt?: string
  dnsRecords?: ExpectedDnsRecord[]
  dnsVerification?: {
    type: string
    name: string
    value: string
  }
}

interface WorkspaceReleaseItem {
  id: string
  version: string
  changelog: string | null
  sourceRevision: string | null
  createdAt: string
  deployedAt: string | null
}

const REGION_LABELS: Record<string, string> = {
  sin1: "Singapore",
  hnd1: "Tokyo",
  hkg1: "Hong Kong",
  syd1: "Sydney",
  bom1: "Mumbai",
  icn1: "Seoul",
  iad1: "Washington DC",
  sfo1: "San Francisco",
  pdx1: "Portland",
  cle1: "Cleveland",
  cdg1: "Paris",
  fra1: "Frankfurt",
  lhr1: "London",
  arn1: "Stockholm",
  dub1: "Dublin",
  gru1: "São Paulo",
}

function formatEdgeRegion(regionCode: string | null | undefined): string {
  if (!regionCode) return "—"
  const clean = regionCode.toLowerCase().trim()
  const city = REGION_LABELS[clean]
  return city ? `${clean.toUpperCase()} (${city})` : clean.toUpperCase()
}

export function HostingDeploymentsView({
  tenantSlug,
  visibleSection,
  onNavigate,
  onTelemetrySync,
}: {
  tenantSlug: string
  visibleSection: "hosting" | "domains"
  onNavigate?: (tab: string) => void
  onTelemetrySync?: (patch: { hasProduction?: boolean; hasSource?: boolean; domainsCount?: number }) => void
}) {
  const { data: session, status: authStatus } = useSession()
  const router = useRouter()

  const [loading, setLoading] = useState(true)
  const [resolvedSlug, setResolvedSlug] = useState(tenantSlug)
  const [vercelDeployment, setVercelDeployment] = useState<VercelDeploymentData | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  // Real-time Ping state
  const [isPinging, setIsPinging] = useState(false)
  const [pingMetrics, setPingMetrics] = useState<PingMetrics | null>(null)

  // Manual link dialog state
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false)
  const [linkUrlInput, setLinkUrlInput] = useState("")
  const [linkProjectIdInput, setLinkProjectIdInput] = useState("")
  const [isSavingLink, setIsSavingLink] = useState(false)

  // Redeploy, Releases & Build Logs state
  const [sourceRevision, setSourceRevision] = useState<string | null>(null)
  const [sourceUpdatedAt, setSourceUpdatedAt] = useState<string | null>(null)
  const [hasProduction, setHasProduction] = useState(false)
  const [isDemoWorkspace, setIsDemoWorkspace] = useState(false)
  const [previews, setPreviews] = useState<PreviewEntry[]>([])
  const [releases, setReleases] = useState<WorkspaceReleaseItem[]>([])
  const [isRedeploying, setIsRedeploying] = useState(false)
  const [activeBuildPoll, setActiveBuildPoll] = useState<{ deploymentId: string; state: string } | null>(null)
  const [buildLogsOpen, setBuildLogsOpen] = useState(false)
  const [loadingLogs, setLoadingLogs] = useState(false)
  const [buildLogsData, setBuildLogsData] = useState<{
    deploymentId: string | null
    state: string
    logs: Array<{ type?: string; text?: string; created?: number }>
  } | null>(null)

  // Confirm delete custom domain modal (replaces ephemeral toast confirmation)
  const [confirmDeleteDomain, setConfirmDeleteDomain] = useState<string | null>(null)

  // Delete project (irreversible — wipes the Vercel project; no auto-redeploy)
  const [isDeleteProjectDialogOpen, setIsDeleteProjectDialogOpen] = useState(false)
  const [deleteProjectConfirmText, setDeleteProjectConfirmText] = useState("")
  const [isDeletingProject, setIsDeletingProject] = useState(false)

  // Deployment custom domain dialog (the Vercel project's own domain — NOT
  // the white-label CMS/Workspace routing domains managed in the Domains tab)
  const [isDeployDomainDialogOpen, setIsDeployDomainDialogOpen] = useState(false)
  const [deployDomainInput, setDeployDomainInput] = useState("")
  const [savingDeployDomain, setSavingDeployDomain] = useState(false)
  const [removingDeployDomain, setRemovingDeployDomain] = useState(false)
  const [deployDomainDns, setDeployDomainDns] = useState<{ cname?: string; aRecord?: string; configured?: boolean; error?: string } | null>(null)

  // Domains tab state
  const [domains, setDomains] = useState<DomainItem[]>([])
  const [domainsLoading, setDomainsLoading] = useState(true)
  const [newDomainInput, setNewDomainInput] = useState("")
  const [newDomainTarget, setNewDomainTarget] = useState<DomainTarget>("cms")
  const [addingDomain, setAddingDomain] = useState(false)
  const [verifyingMap, setVerifyingMap] = useState<Record<string, boolean>>({})
  const [diagnosticsMap, setDiagnosticsMap] = useState<Record<string, DnsDiagnosticsResult>>({})
  const [deletingDomain, setDeletingDomain] = useState<string | null>(null)
  const [settingPrimary, setSettingPrimary] = useState<string | null>(null)
  const [updatingTargetMap, setUpdatingTargetMap] = useState<Record<string, boolean>>({})
  const [showBuyDialog, setShowBuyDialog] = useState(false)

  const livePreviewInfo = newDomainInput.trim() ? parseDomainInfo(newDomainInput.trim()) : null

  useEffect(() => {
    if (authStatus === "unauthenticated") {
      router.push("/auth/login")
    }
  }, [authStatus, router])

  // ── Overview tab: deployment status, health ping, manual link ─────────────

  const runHealthPing = useCallback(async (targetUrl?: string) => {
    if (!tenantSlug) return
    setIsPinging(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ping",
          url: targetUrl || vercelDeployment?.url,
        }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        setPingMetrics({
          status: data.status,
          statusText: data.statusText,
          latencyMs: data.latencyMs,
          regionCode: data.regionCode,
          server: data.server,
          ssl: data.ssl,
          checkedAt: data.checkedAt,
        })
      } else {
        setPingMetrics({
          status: data.status || 0,
          statusText: data.statusText || "Offline / Error",
          latencyMs: data.latencyMs || 0,
          regionCode: null,
          server: "Unknown",
          ssl: false,
          checkedAt: new Date().toISOString(),
        })
      }
    } catch {
      // ignore
    } finally {
      setIsPinging(false)
    }
  }, [tenantSlug, vercelDeployment?.url])

  const fetchDeploymentData = useCallback(async () => {
    if (!tenantSlug) return
    try {
      const [deployRes, domainRes] = await Promise.all([
        fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`),
        fetch(`/api/tenant/${tenantSlug}/white-label/domain`).catch(() => null),
      ])

      if (deployRes.ok) {
        const deployData = await deployRes.json()
        if (deployData.tenantSlug) setResolvedSlug(deployData.tenantSlug)
        setSourceRevision(deployData.sourceRevision ?? null)
        setSourceUpdatedAt(deployData.sourceUpdatedAt ?? null)
        setHasProduction(deployData.hasProduction === true)
        setIsDemoWorkspace(deployData.isDemoWorkspace === true)
        setPreviews(Array.isArray(deployData.previews) ? deployData.previews : [])
        setReleases(Array.isArray(deployData.releases) ? deployData.releases : [])
        const domainData = domainRes?.ok ? await domainRes.json() : null
        if (domainData && Array.isArray(domainData.domains)) {
          setDomains(domainData.domains)
          setDomainsLoading(false)
        }

        const activeVercelUrl = deployData.vercelDeploymentUrl || domainData?.vercelDeployment?.url || null
        const activeProjectId = deployData.vercelProjectId || domainData?.vercelDeployment?.projectId || null
        const activeCustomDomain = deployData.customDomain || domainData?.vercelDeployment?.customDomain || null

        onTelemetrySync?.({
          hasProduction: Boolean(activeVercelUrl && deployData.hasProduction),
          hasSource: Boolean(deployData.sourceRevision),
          ...(domainData && Array.isArray(domainData.domains) ? { domainsCount: domainData.domains.length } : {}),
        })

        if (activeVercelUrl && deployData.hasProduction) {
          const formattedUrl = activeVercelUrl.startsWith("http") ? activeVercelUrl : `https://${activeVercelUrl}`
          let host = formattedUrl
          try {
            host = new URL(formattedUrl).hostname
          } catch {}

          setVercelDeployment({
            url: formattedUrl,
            subdomain: host,
            projectId: activeProjectId || "my-project",
            customDomain: activeCustomDomain,
            status: "READY",
          })
          setLinkUrlInput(formattedUrl)
          setLinkProjectIdInput(activeProjectId || "")
        } else {
          setVercelDeployment(null)
          setPingMetrics(null)
        }
      }
    } catch {
      toast.error("Gagal memuat status deployment")
    } finally {
      setLoading(false)
    }
  }, [tenantSlug, onTelemetrySync])

  useEffect(() => {
    if (tenantSlug && session?.user) {
      fetchDeploymentData()
    }
  }, [tenantSlug, session, fetchDeploymentData])

  // Auto-poll whenever a Sandbox preview session is currently booting ("starting")
  const hasStartingPreview = previews.some((p) => p.session.status === "starting")
  useEffect(() => {
    if (!hasStartingPreview || !tenantSlug) return
    const timer = setInterval(() => {
      fetchDeploymentData()
    }, 4000)
    return () => clearInterval(timer)
  }, [hasStartingPreview, tenantSlug, fetchDeploymentData])

  // Initial ping once deployment data is loaded
  useEffect(() => {
    if (vercelDeployment?.url && !pingMetrics && !isPinging) {
      runHealthPing(vercelDeployment.url)
    }
  }, [vercelDeployment?.url, pingMetrics, isPinging, runHealthPing])

  const copyText = (text: string, id: string) => {
    copyToClipboard(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
    toast.success("Tersalin ke clipboard!")
  }

  const handleSaveManualLink = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!linkUrlInput.trim()) {
      toast.error("Masukkan URL deployment Anda")
      return
    }

    setIsSavingLink(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "link",
          url: linkUrlInput.trim(),
          projectId: linkProjectIdInput.trim() || undefined,
        }),
      })

      const data = await res.json()
      if (res.ok && data.success) {
        toast.success("URL Deployment berhasil diperbarui!")
        setIsLinkDialogOpen(false)
        await fetchDeploymentData()
        runHealthPing(linkUrlInput.trim())
      } else {
        toast.error(data.error || "Gagal memperbarui deployment")
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi saat menyimpan URL")
    } finally {
      setIsSavingLink(false)
    }
  }

  const handleRedeploy = async () => {
    setIsRedeploying(true)
    const toastId = toast.loading("Memulai deploy production...")
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deploy-production", sourceRevision }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success("Deploy production dimulai — memantau progres build otomatis...", { id: toastId })
        if (data.deploymentId && data.hostType !== "simulation") {
          setActiveBuildPoll({ deploymentId: data.deploymentId, state: "BUILDING" })
        }
        await fetchDeploymentData()
        if (data.url) runHealthPing(data.url)
      } else {
        toast.error(data.error || "Gagal melakukan redeploy", { id: toastId })
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi saat redeploy", { id: toastId })
    } finally {
      setIsRedeploying(false)
    }
  }

  // Auto-poll build status after triggering Deploy/Redeploy Production
  const pollDeploymentId = activeBuildPoll?.deploymentId ?? null
  useEffect(() => {
    if (!pollDeploymentId || !tenantSlug) return
    let cancelled = false
    let ticks = 0
    const poll = async () => {
      if (cancelled) return
      ticks++
      try {
        const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "deploy-status", deploymentId: pollDeploymentId }),
        })
        const data = await res.json()
        if (!cancelled && res.ok && data.success) {
          const state = String(data.state || "BUILDING").toUpperCase()
          if (state === "READY") {
            setActiveBuildPoll(null)
            toast.success("Deploy production selesai & LIVE!")
            await fetchDeploymentData()
            if (data.url) runHealthPing(data.url.startsWith("http") ? data.url : `https://${data.url}`)
            return
          }
          if (state === "ERROR" || state === "CANCELED") {
            setActiveBuildPoll(null)
            toast.error(`Build deployment berakhir dengan status ${state}. Buka Build Logs untuk melihat penyebabnya.`)
            return
          }
          setActiveBuildPoll((prev) => (prev ? { ...prev, state } : null))
        }
      } catch {
        // ignore transient network errors
      }
      if (!cancelled && ticks < 30) {
        setTimeout(poll, 4000)
      } else if (!cancelled) {
        setActiveBuildPoll(null)
      }
    }
    const timer = setTimeout(poll, 4000)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [pollDeploymentId, tenantSlug, fetchDeploymentData, runHealthPing])

  const handleLoadBuildLogs = async () => {
    setBuildLogsOpen(true)
    setLoadingLogs(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "build-logs", deploymentId: activeBuildPoll?.deploymentId }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        setBuildLogsData({
          deploymentId: data.deploymentId ?? null,
          state: data.state ?? "UNKNOWN",
          logs: Array.isArray(data.logs) ? data.logs : [],
        })
      } else {
        toast.error(data.error || "Gagal membaca build logs")
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi saat memuat build logs")
    } finally {
      setLoadingLogs(false)
    }
  }

  const handleDeleteProject = async () => {
    setIsDeletingProject(true)
    const toastId = toast.loading("Menghapus project...")
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete-project" }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success("Project berhasil dihapus. Deploy ulang kapan pun Anda siap.", { id: toastId })
        setIsDeleteProjectDialogOpen(false)
        setDeleteProjectConfirmText("")
        await fetchDeploymentData()
      } else {
        toast.error(data.error || "Gagal menghapus project", { id: toastId })
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi saat menghapus project", { id: toastId })
    } finally {
      setIsDeletingProject(false)
    }
  }

  const openDeployDomainDialog = () => {
    setDeployDomainInput(vercelDeployment?.customDomain || "")
    setDeployDomainDns(null)
    setIsDeployDomainDialogOpen(true)
  }

  const handleSaveDeployDomain = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    const domainValue = deployDomainInput.trim().toLowerCase()
    if (!domainValue) return

    setSavingDeployDomain(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "domain", domain: domainValue }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success(`Domain ${domainValue} tersimpan. Atur DNS record sesuai instruksi di bawah.`)
        setDeployDomainDns(data.dns || null)
        await fetchDeploymentData()
      } else {
        toast.error(data.error || "Gagal menyimpan domain")
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi saat menyimpan domain")
    } finally {
      setSavingDeployDomain(false)
    }
  }

  const handleRemoveDeployDomain = async () => {
    setRemovingDeployDomain(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove-domain" }),
      })
      if (res.ok) {
        toast.success("Domain berhasil dilepas.")
        setDeployDomainInput("")
        setDeployDomainDns(null)
        setIsDeployDomainDialogOpen(false)
        await fetchDeploymentData()
      } else {
        const data = await res.json()
        toast.error(data.error || "Gagal melepas domain")
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi saat melepas domain")
    } finally {
      setRemovingDeployDomain(false)
    }
  }

  // ── Domains tab: BYOD add/verify/delete/target/primary ────────────────────

  const fetchDomains = useCallback(async () => {
    if (!tenantSlug) return
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/white-label/domain`)
      if (res.ok) {
        const data = await res.json()
        const list = data.domains || []
        setDomains(list)
        onTelemetrySync?.({ domainsCount: list.length })
      } else {
        toast.error("Gagal memuat daftar domain kustom")
      }
    } catch {
      toast.error("Terjadi kesalahan saat memuat domain")
    } finally {
      setDomainsLoading(false)
    }
  }, [tenantSlug, onTelemetrySync])

  // Note: fetchDeploymentData already hydrates domains on mount to avoid
  // duplicate GET /white-label/domain calls on initial page load.

  const handleAddDomain = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    const domain = newDomainInput.trim().toLowerCase()
    if (!domain) return

    setAddingDomain(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/white-label/domain`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customDomain: domain, target: newDomainTarget }),
      })

      const data = await res.json()
      if (res.ok) {
        toast.success(`Domain ${domain} berhasil ditambahkan dengan tujuan "${newDomainTarget}". Silakan atur DNS record di bawah.`)
        setNewDomainInput("")
        setNewDomainTarget("cms")
        await fetchDomains()
      } else {
        toast.error(data.error || "Gagal menambahkan domain")
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi saat menambahkan domain")
    } finally {
      setAddingDomain(false)
    }
  }

  const handleUpdateTarget = async (domainName: string, target: DomainTarget) => {
    setUpdatingTargetMap((prev) => ({ ...prev, [domainName]: true }))
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/white-label/domain`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customDomain: domainName, target }),
      })
      const data = await res.json()
      if (res.ok) {
        toast.success(`Tujuan domain diperbarui ke "${target}".`)
        setDomains((prev) => prev.map((d) => d.domain === domainName ? { ...d, target } : d))
      } else {
        toast.error(data.error || "Gagal memperbarui tujuan domain")
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi")
    } finally {
      setUpdatingTargetMap((prev) => ({ ...prev, [domainName]: false }))
    }
  }

  const handleVerifyDns = async (domainName: string) => {
    setVerifyingMap((prev) => ({ ...prev, [domainName]: true }))
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/white-label/domain`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customDomain: domainName }),
      })

      const data = await res.json()
      if (res.ok && data.verified) {
        toast.success(`Domain ${domainName} berhasil diverifikasi dan aktif!`)
        if (data.diagnostics) {
          setDiagnosticsMap((prev) => ({ ...prev, [domainName]: data.diagnostics }))
        }
        await fetchDomains()
      } else {
        if (data.diagnostics) {
          setDiagnosticsMap((prev) => ({ ...prev, [domainName]: data.diagnostics }))
        }
        toast.error(data.diagnostics?.summaryMessage || data.error || "Konfigurasi DNS belum sesuai atau belum tersebar.")
      }
    } catch {
      toast.error("Gagal melakukan pengecekan DNS. Silakan coba beberapa saat lagi.")
    } finally {
      setVerifyingMap((prev) => ({ ...prev, [domainName]: false }))
    }
  }

  const handleSetPrimary = async (domainName: string) => {
    setSettingPrimary(domainName)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/white-label/domain`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customDomain: domainName, isPrimary: true }),
      })

      if (res.ok) {
        toast.success(`Domain ${domainName} ditetapkan sebagai domain utama.`)
        await fetchDomains()
      } else {
        const data = await res.json()
        toast.error(data.error || "Gagal mengubah domain utama")
      }
    } catch {
      toast.error("Terjadi kesalahan saat mengubah status domain")
    } finally {
      setSettingPrimary(null)
    }
  }

  const executeDeleteDomain = async (domainName: string) => {
    setConfirmDeleteDomain(null)
    setDeletingDomain(domainName)
    const toastId = toast.loading(`Menghapus domain ${domainName}...`)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/white-label/domain`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customDomain: domainName }),
      })

      if (res.ok) {
        toast.success(`Domain ${domainName} berhasil dihapus.`, { id: toastId })
        await fetchDomains()
      } else {
        const data = await res.json()
        toast.error(data.error || "Gagal menghapus domain", { id: toastId })
      }
    } catch {
      toast.error("Terjadi kesalahan saat menghapus domain", { id: toastId })
    } finally {
      setDeletingDomain(null)
    }
  }

  const handleDeleteDomain = (domainName: string) => {
    setConfirmDeleteDomain(domainName)
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-in fade-in duration-200">
        <Skeleton className="h-56 w-full rounded-2xl" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">

      <div className="space-y-6">
        {/* ── SECTION: HOSTING ─────────────────────────────────────── */}
        <div hidden={visibleSection !== "hosting"} className="space-y-8">

          {/* Hosting Section Toolbar */}
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <div className="flex items-center gap-2">
              {vercelDeployment ? (
                <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-xs font-bold rounded-full flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live di SaCMS Cloud Hosting
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground text-xs rounded-full">
                  Belum Di-deploy
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  setRefreshing(true)
                  await fetchDeploymentData()
                  if (vercelDeployment?.url) await runHealthPing()
                  setRefreshing(false)
                  toast.success("Status deployment diperbarui")
                }}
                disabled={refreshing}
                className="rounded-xl h-9 px-3.5 text-xs font-semibold border-border/80 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${refreshing ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => runHealthPing()}
                disabled={isPinging || !vercelDeployment}
                className="rounded-xl h-9 px-3.5 text-xs font-semibold border-border/80 cursor-pointer"
              >
                <Activity className={`h-3.5 w-3.5 mr-1.5 text-emerald-500 ${isPinging ? "animate-spin" : ""}`} />
                {isPinging ? "Memeriksa..." : "Ping Health Check"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleLoadBuildLogs}
                disabled={!vercelDeployment && !activeBuildPoll}
                className="rounded-xl h-9 px-3.5 text-xs font-semibold border-border/80 cursor-pointer"
              >
                <Terminal className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                Build Logs
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRedeploy}
                disabled={isDemoWorkspace || isRedeploying || (!sourceRevision && !hasProduction)}
                title={isDemoWorkspace ? "Workspace demo tidak di-deploy ke production" : "Rilis versi source tersimpan ke production"}
                className="rounded-xl h-9 px-3.5 text-xs font-semibold border-border/80 cursor-pointer"
              >
                <Rocket className={`h-3.5 w-3.5 mr-1.5 text-primary ${isRedeploying ? "animate-pulse" : ""}`} />
                {isRedeploying ? "Memulai deploy..." : hasProduction ? "Redeploy Production" : "Deploy Production"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsDeleteProjectDialogOpen(true)}
                disabled={!vercelDeployment}
                title="Hapus project Vercel ini secara permanen — tidak bisa dibatalkan"
                className="rounded-xl h-9 px-3.5 text-xs font-semibold border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                Hapus Project
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsLinkDialogOpen(true)}
                className="rounded-xl h-9 px-3.5 text-xs font-bold border-border/80 cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5 mr-1.5 text-primary" />
                Hubungkan URL Manual
              </Button>
              <Button
                asChild
                className="rounded-xl h-9 px-4 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs cursor-pointer"
              >
                <Link href={`/dashboard/${tenantSlug}/website-templates`}>
                  <Bot className="h-3.5 w-3.5 mr-1.5" />
                  Website Template
                </Link>
              </Button>
            </div>
          </div>

              {activeBuildPoll && (
                <div className="rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs font-semibold text-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                    <span>
                      Deploy Production sedang berjalan (Status: <code className="font-mono font-bold text-primary">{activeBuildPoll.state}</code>) — memeriksa otomatis setiap 4 detik...
                    </span>
                  </div>
                  <Button variant="outline" size="sm" onClick={handleLoadBuildLogs} className="h-7 text-xs rounded-lg cursor-pointer">
                    <Terminal className="h-3 w-3 mr-1" /> Lihat Build Logs
                  </Button>
                </div>
              )}

              <PreviewSessionsCard
                tenantSlug={tenantSlug}
                previews={previews}
                sourceRevision={sourceRevision}
                isDemoWorkspace={isDemoWorkspace}
                onPreviewsUpdated={setPreviews}
              />

              {/* MAIN PRODUCTION DEPLOYMENT CARD */}
              {vercelDeployment ? (
                <Card className="rounded-2xl border-2 border-emerald-500/30 bg-gradient-to-br from-emerald-500/5 via-card to-card shadow-sm overflow-hidden">
                  <CardHeader className="p-5 pb-3 border-b border-emerald-500/20 bg-emerald-500/5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                          <Zap className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <CardTitle className="text-base font-bold text-foreground">
                              Frontend Website Deployment (SaCMS Cloud Hosting)
                            </CardTitle>
                            <Badge className="bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[11px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1.5">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              Ready & Live
                            </Badge>
                          </div>
                          <CardDescription className="text-xs text-muted-foreground mt-0.5">
                            Website Anda aktif secara global di SaCMS Edge Network dan terhubung live ke SaCMS Headless Content Hub.
                          </CardDescription>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setIsLinkDialogOpen(true)}
                          className="rounded-xl h-8 px-3 text-xs font-semibold border-border/80"
                        >
                          Ubah URL / Project
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 space-y-4">
                    {/* Big Live URL Banner */}
                    <div className="p-4 rounded-xl bg-background/90 border border-emerald-500/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <Globe className="h-3.5 w-3.5 text-emerald-500" />
                          Subdomain Produksi Live
                        </div>
                        <div className="flex items-center gap-2">
                          <code className="text-sm md:text-lg font-mono font-black text-foreground break-all">
                            {vercelDeployment.url}
                          </code>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => copyText(vercelDeployment.url, "main-live-url")}
                          className="rounded-xl h-9 px-3.5 text-xs font-semibold border-border/80"
                        >
                          {copiedId === "main-live-url" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                          )}
                          Salin Subdomain
                        </Button>
                        <a
                          href={vercelDeployment.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center rounded-xl h-9 px-4 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs gap-1.5 transition-colors"
                        >
                          Buka Website
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>

                    {/* Sub info grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-muted/30 border border-border/60">
                        <div className="text-[11px] text-muted-foreground font-medium">Project Name & ID:</div>
                        <div className="font-mono font-bold text-foreground mt-0.5 truncate">
                          {vercelDeployment.projectId || "my-project"}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-muted/30 border border-border/60">
                        <div className="text-[11px] text-muted-foreground font-medium">Custom Domain:</div>
                        <div className="font-mono font-bold text-foreground mt-0.5 flex items-center gap-1.5">
                          {vercelDeployment.customDomain ? (
                            <>
                              <a
                                href={`https://${vercelDeployment.customDomain}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline inline-flex items-center gap-1 truncate"
                              >
                                {vercelDeployment.customDomain}
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                              <button
                                onClick={openDeployDomainDialog}
                                className="text-muted-foreground hover:text-primary transition-colors cursor-pointer shrink-0"
                                title="Ubah domain"
                              >
                                <Link2 className="h-3 w-3" />
                              </button>
                            </>
                          ) : (
                            <button
                              onClick={openDeployDomainDialog}
                              className="text-muted-foreground font-normal italic hover:text-primary hover:not-italic transition-colors cursor-pointer"
                            >
                              Belum dikonfigurasi — klik untuk atur domain
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-muted/30 border border-border/60">
                        <div className="text-[11px] text-muted-foreground font-medium">Framework & Engine:</div>
                        <div className="font-bold text-foreground mt-0.5 flex items-center gap-1.5">
                          <Zap className="h-3.5 w-3.5 text-amber-500" /> SaCMS Deployment Engine
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-muted/30 border border-border/60">
                        <div className="text-[11px] text-muted-foreground font-medium">Koneksi Database SaCMS:</div>
                        <div className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Terhubung Otomatis
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <Card className="rounded-2xl border border-dashed border-border/80 bg-muted/20 p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0 mt-0.5">
                        <Rocket className="h-6 w-6" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                          Belum Ada Deployment Frontend Aktif
                        </h3>
                        <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
                          Website frontend belum dipublikasikan ke cloud hosting. Bangun &amp; uji website melalui Sandbox MCP (<code className="font-mono text-primary">start_preview</code> → <code className="font-mono text-primary">verify_preview_build</code> → <code className="font-mono text-primary">audit_website_quality</code> → <code className="font-mono text-primary">save_preview_changes</code>), lalu klik <strong>Deploy Production</strong> di atas saat siap rilis.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setIsLinkDialogOpen(true)}
                        className="rounded-xl h-9 px-3.5 text-xs font-bold border-border/80"
                      >
                        <Link2 className="h-3.5 w-3.5 mr-1.5" />
                        Hubungkan URL yang Ada
                      </Button>
                      <Button
                        asChild
                        className="rounded-xl h-9 px-4 text-xs font-bold bg-primary text-primary-foreground shadow-xs"
                      >
                        <Link href={`/dashboard/${tenantSlug}/developer/mcp`}>
                          <Bot className="h-3.5 w-3.5 mr-1.5" />
                          Buka Server MCP
                        </Link>
                      </Button>
                    </div>
                  </div>
                </Card>
              )}

              {/* REAL-TIME MONITORING & PERFORMANCE DIAGNOSTICS — only shown when a live deployment exists */}
              {vercelDeployment && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-emerald-500" />
                      <h2 className="text-base font-bold text-foreground">
                        Monitoring Performa &amp; Status Edge Live
                      </h2>
                    </div>
                    {pingMetrics?.checkedAt && (
                      <span className="text-[11px] text-muted-foreground flex items-center gap-1 font-mono">
                        <Clock className="h-3 w-3" />
                        Dicek: {new Date(pingMetrics.checkedAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                    {/* Card 1: HTTP Status */}
                    <Card className="rounded-2xl border border-border/70 bg-card p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted-foreground">HTTP Status</span>
                        {pingMetrics && pingMetrics.status >= 200 && pingMetrics.status < 400 ? (
                          <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px] font-bold">
                            ● {pingMetrics.status} {pingMetrics.statusText}
                          </Badge>
                        ) : pingMetrics ? (
                          <Badge variant="destructive" className="text-[10px] font-bold">
                            {pingMetrics.status || "ERR"} {pingMetrics.statusText}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px]">
                            {isPinging ? "Memeriksa..." : "Belum dicek"}
                          </Badge>
                        )}
                      </div>
                      <div className="text-xl font-mono font-black text-foreground">
                        {pingMetrics
                          ? pingMetrics.status > 0
                            ? `${pingMetrics.status} ${pingMetrics.statusText}`
                            : "Offline"
                          : "—"}
                      </div>
                      <p className="text-[11px] text-muted-foreground">Status respons server global</p>
                    </Card>

                    {/* Card 2: Response Latency */}
                    <Card className="rounded-2xl border border-border/70 bg-card p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted-foreground">Latency (Ping)</span>
                        <Radio className={`h-3.5 w-3.5 ${isPinging ? "animate-pulse text-primary" : pingMetrics?.status ? "text-emerald-500" : "text-muted-foreground"}`} />
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xl font-mono font-black text-foreground">
                          {pingMetrics && pingMetrics.status > 0 ? pingMetrics.latencyMs : "—"}
                        </span>
                        {pingMetrics && pingMetrics.status > 0 && (
                          <>
                            <span className="text-xs font-bold text-muted-foreground">ms</span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded ml-auto ${
                                pingMetrics.latencyMs < 400
                                  ? "text-emerald-600 bg-emerald-500/10"
                                  : pingMetrics.latencyMs < 1000
                                    ? "text-amber-600 bg-amber-500/10"
                                    : "text-rose-600 bg-rose-500/10"
                              }`}
                            >
                              {pingMetrics.latencyMs < 400 ? "Sangat Cepat" : pingMetrics.latencyMs < 1000 ? "Normal" : "Lambat"}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">Round-trip time ke Anycast Edge</p>
                    </Card>

                    {/* Card 3: Edge Datacenter */}
                    <Card className="rounded-2xl border border-border/70 bg-card p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted-foreground">Edge Datacenter</span>
                        <Globe className="h-3.5 w-3.5 text-primary" />
                      </div>
                      <div className="text-base font-mono font-bold text-foreground truncate">
                        {formatEdgeRegion(pingMetrics?.regionCode)}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {pingMetrics?.server ? `Server: ${pingMetrics.server}` : "SaCMS Anycast Edge Network"}
                      </p>
                    </Card>

                    {/* Card 4: SSL & Security */}
                    <Card className="rounded-2xl border border-border/70 bg-card p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted-foreground">SSL / TLS Enforced</span>
                        <ShieldCheck className={`h-3.5 w-3.5 ${pingMetrics?.ssl && pingMetrics.status > 0 ? "text-emerald-500" : "text-muted-foreground"}`} />
                      </div>
                      <div
                        className={`text-base font-bold flex items-center gap-1 ${
                          pingMetrics?.ssl && pingMetrics.status > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-muted-foreground"
                        }`}
                      >
                        {pingMetrics ? (
                          pingMetrics.ssl && pingMetrics.status > 0 ? (
                            <>
                              <CheckCircle2 className="h-4 w-4" /> HTTPS Active
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="h-4 w-4 text-amber-500" /> Tidak Terdeteksi
                            </>
                          )
                        ) : (
                          "—"
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">Sertifikat SSL otomatis diperpanjang</p>
                    </Card>
                  </div>
                </div>
              )}

              {/* SEMANTIC RELEASES & SAVED REVISION PANEL (P2) */}
              {(releases.length > 0 || sourceRevision) && (
                <Card className="rounded-2xl border border-border/80 bg-card overflow-hidden shadow-xs">
                  <CardHeader className="p-5 pb-3 border-b border-border/60 bg-muted/20 flex flex-row items-center justify-between gap-3">
                    <div>
                      <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                        <Clock className="h-4 w-4 text-primary" />
                        Riwayat Rilis &amp; Revisi Source
                      </CardTitle>
                      <CardDescription className="text-xs text-muted-foreground mt-0.5">
                        {sourceRevision
                          ? `Revisi source tersimpan terbaru: ${sourceRevision.slice(0, 12)}${sourceUpdatedAt ? ` · ${new Date(sourceUpdatedAt).toLocaleString("id-ID")}` : ""}`
                          : "Versi semantik yang ditandai melalui MCP (tag_system_release)."}
                      </CardDescription>
                    </div>
                    {vercelDeployment && (
                      <Button variant="outline" size="sm" onClick={handleLoadBuildLogs} className="h-8 text-xs font-semibold rounded-xl cursor-pointer shrink-0">
                        <Terminal className="h-3.5 w-3.5 mr-1.5" /> Build Logs
                      </Button>
                    )}
                  </CardHeader>
                  <CardContent className="p-5 pt-3">
                    {releases.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Source tersimpan siap dirilis ke production. Gunakan tool MCP <code className="font-mono text-primary">tag_system_release</code> untuk memberi nomor versi semantik (<code className="font-mono">v1.0.0</code>) dan catatan changelog.
                      </p>
                    ) : (
                      <div className="divide-y divide-border/60">
                        {releases.slice(0, 5).map((rel, idx) => (
                          <div key={rel.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2">
                                <Badge variant={idx === 0 ? "default" : "outline"} className="font-mono text-[10px] font-bold">
                                  v{rel.version}
                                </Badge>
                                {rel.sourceRevision && (
                                  <code className="text-[10px] font-mono text-muted-foreground">
                                    rev: {rel.sourceRevision.slice(0, 10)}
                                  </code>
                                )}
                              </div>
                              {rel.changelog && (
                                <p className="text-xs text-muted-foreground line-clamp-2">{rel.changelog}</p>
                              )}
                            </div>
                            <span className="text-[11px] text-muted-foreground font-mono shrink-0">
                              {new Date(rel.createdAt).toLocaleString("id-ID", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* QUICK DEVELOPER & MCP INSTRUCTIONS CARD */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Deploy via MCP Card */}
                <Card className="rounded-2xl border border-border/80 bg-card p-5 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                      <Terminal className="h-4 w-4" />
                    </div>
                    <h3 className="font-bold text-sm text-foreground">Alur Build &amp; Rilis via MCP (ChatGPT / IDE)</h3>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Alur resmi MCP v5.3: bangun di Sandbox (<code className="font-mono text-primary font-bold">start_preview</code>), lolos audit (<code className="font-mono text-primary font-bold">verify_preview_build</code> &amp; <code className="font-mono text-primary font-bold">audit_website_quality</code>), simpan (<code className="font-mono text-primary font-bold">save_preview_changes</code>), lalu rilis ke production melalui tombol <strong>Deploy / Redeploy Production</strong> di halaman ini.
                  </p>
                  <div className="p-3 rounded-xl bg-muted/40 border border-border/60 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground">
                      <span>Contoh Prompt AI di ChatGPT / IDE:</span>
                      <button
                        onClick={() => copyText("Jalankan prompt build-website di SaCMS Workspace MCP: pilih preset desain, impor media nyata, bangun & verifikasi di Sandbox hingga Grade A/B, lalu simpan revisi untuk dirilis di Hosting.", "prompt-copy")}
                        className="text-primary hover:underline cursor-pointer flex items-center gap-1"
                      >
                        {copiedId === "prompt-copy" ? "Tersalin!" : "Salin Prompt"}
                      </button>
                    </div>
                    <code className="text-[11px] font-mono text-foreground block bg-background p-2 rounded-lg border border-border/50">
                      Jalankan prompt build-website di SaCMS Workspace MCP: pilih preset desain, impor media nyata, bangun &amp; verifikasi di Sandbox hingga Grade A/B, lalu simpan revisi untuk dirilis di Hosting.
                    </code>
                  </div>
                </Card>

                {/* Custom Domain Routing Card */}
                <Card className="rounded-2xl border border-border/80 bg-card p-5 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                      <Globe className="h-4 w-4" />
                    </div>
                    <h3 className="font-bold text-sm text-foreground">Domain Website Publik vs Portal CMS</h3>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Kelola <strong>Domain Website Publik</strong> (frontend) maupun <strong>Domain Portal Admin CMS White-Label</strong> (<code className="font-mono text-primary">{PUBLIC_GATEWAY_IP}</code> / <code className="font-mono text-primary">{PUBLIC_CNAME_TARGET}</code>) secara terpisah dan jelas di tab Domains.
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => onNavigate?.("domains")}
                    className="w-full rounded-xl h-9 text-xs font-bold border-border/80 cursor-pointer"
                  >
                    <Globe className="h-3.5 w-3.5 mr-1.5 text-primary" />
                    Buka Tab Domains
                    <ArrowRight className="h-3.5 w-3.5 ml-auto" />
                  </Button>
                </Card>
              </div>

            </div>

            {/* ── SECTION: DOMAINS ─────────────────────────────────────── */}
            <div hidden={visibleSection !== "domains"} className="space-y-8">

              {domainsLoading ? (
                <div className="space-y-4">
                  <Skeleton className="h-40 w-full rounded-2xl" />
                  <Skeleton className="h-64 w-full rounded-2xl" />
                </div>
              ) : (
                <>
                  {/* SECTION 1: WEBSITE PUBLIC FRONTEND DOMAIN (VERCEL) */}
                  <Card className="rounded-2xl border border-primary/25 bg-primary/5 shadow-xs overflow-hidden">
                    <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="text-[10px] font-bold bg-primary/15 text-primary border-primary/30">
                            1. Domain Website Publik
                          </Badge>
                          <h3 className="text-sm font-bold text-foreground">
                            Domain Frontend Website (Pengunjung Umum)
                          </h3>
                        </div>
                        <p className="text-xs text-muted-foreground max-w-2xl">
                          Domain utama tempat pengunjung membuka website Anda (mis. <code className="font-mono text-foreground">perusahaan.com</code>). Mengarah ke SaCMS Cloud Hosting (<code className="font-mono">76.76.21.21</code> / <code className="font-mono">cname.vercel-dns.com</code>).
                        </p>
                        {vercelDeployment ? (
                          <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-muted-foreground">Aktif saat ini:</span>
                            {vercelDeployment.customDomain ? (
                              <a
                                href={`https://${vercelDeployment.customDomain}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono font-bold text-primary hover:underline inline-flex items-center gap-1"
                              >
                                {vercelDeployment.customDomain} <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <code className="font-mono text-foreground">{vercelDeployment.url}</code>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] text-amber-700 dark:text-amber-400 pt-1">
                            Deploy website Anda di Tab Hosting terlebih dahulu untuk menghubungkan domain website publik.
                          </p>
                        )}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!vercelDeployment}
                        onClick={openDeployDomainDialog}
                        className="rounded-xl h-9 px-4 text-xs font-bold border-primary/30 bg-background shrink-0 cursor-pointer"
                      >
                        <Globe className="h-3.5 w-3.5 mr-1.5 text-primary" />
                        {vercelDeployment?.customDomain ? "Ubah Domain Website" : "Atur Domain Website"}
                      </Button>
                    </CardContent>
                  </Card>

                  {/* SECTION 2: WHITE-LABEL CMS / WORKSPACE PORTAL DOMAINS */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px] font-bold">
                          2. Domain Portal Admin White-Label
                        </Badge>
                        <h3 className="text-sm font-bold text-foreground">
                          Domain Login CMS, Workspace Hub &amp; REST/GraphQL API
                        </h3>
                      </div>
                      <p className="text-xs text-muted-foreground max-w-2xl">
                        Hubungkan subdomain/domain khusus admin (mis. <code className="font-mono text-primary">cms.perusahaan.com</code>) yang mengarah ke SaCMS Edge Gateway (<code className="font-mono text-primary">{PUBLIC_GATEWAY_IP}</code> / <code className="font-mono text-primary">{PUBLIC_CNAME_TARGET}</code>) untuk login editor/admin white-label dan akses API publik.
                      </p>
                    </div>
                    <Button
                      onClick={() => setShowBuyDialog(true)}
                      className="rounded-xl h-9 px-4 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Beli Domain Baru
                    </Button>
                  </div>

                  {/* Add Domain Card */}
                  <Card className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
                    <CardHeader className="p-5 pb-3 border-b border-border/60 bg-muted/20">
                      <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                        <Plus className="h-4 w-4 text-primary" />
                        Hubungkan Domain Milik Sendiri (BYOD)
                      </CardTitle>
                      <CardDescription className="text-xs text-muted-foreground mt-0.5">
                        Masukkan domain utama (misal: <span className="font-mono font-semibold text-foreground">intanjayakab.go.id</span>) atau subdomain (misal: <span className="font-mono font-semibold text-foreground">dpr.intanjayakab.go.id</span>).
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="p-5 space-y-5">
                      <form onSubmit={handleAddDomain} className="flex flex-col gap-4">
                        <div className="flex flex-col sm:flex-row gap-3">
                          <div className="relative flex-1">
                            <Input
                              placeholder="Contoh: admin.domainanda.go.id atau portal.perusahaan.com"
                              value={newDomainInput}
                              onChange={(e) => setNewDomainInput(e.target.value)}
                              className="rounded-xl h-10 text-xs bg-background border-border/80 font-mono pl-9"
                            />
                            <Globe className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                          </div>
                          <Button
                            type="submit"
                            disabled={addingDomain || !newDomainInput.trim()}
                            className="rounded-xl h-10 px-5 text-xs font-bold bg-primary text-primary-foreground shadow-xs shrink-0"
                          >
                            {addingDomain ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1.5 h-3.5 w-3.5" />}
                            Tambahkan Domain
                          </Button>
                        </div>

                        {/* Portal Target Selector */}
                        <div className="space-y-2">
                          <Label className="text-xs font-bold text-foreground">Tujuan Portal Domain</Label>
                          <p className="text-[11px] text-muted-foreground">Pilih ke mana pengunjung akan diarahkan saat membuka domain ini.</p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {DOMAIN_TARGETS.map((t) => (
                              <button
                                key={t.value}
                                type="button"
                                onClick={() => setNewDomainTarget(t.value)}
                                className={`flex items-start gap-3 p-3 rounded-xl border text-left transition-all ${
                                  newDomainTarget === t.value
                                    ? "border-primary bg-primary/5 shadow-xs"
                                    : "border-border/60 hover:border-border hover:bg-muted/40"
                                }`}
                              >
                                <span className={`mt-0.5 ${newDomainTarget === t.value ? "text-primary" : "text-muted-foreground"}`}>
                                  {t.icon}
                                </span>
                                <div className="flex-1 min-w-0">
                                  <div className={`text-xs font-bold ${newDomainTarget === t.value ? "text-primary" : "text-foreground"}`}>{t.label}</div>
                                  <div className="text-[11px] text-muted-foreground">{t.desc}</div>
                                  <code className="text-[10px] text-muted-foreground/70 font-mono">{t.example}</code>
                                </div>
                                {newDomainTarget === t.value && (
                                  <CheckCircle2 className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      </form>

                      {/* Live Preview Type Detection */}
                      {livePreviewInfo && (
                        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-2 animate-in fade-in duration-200">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Info className="h-3.5 w-3.5 text-primary" />
                              Tipe Terdeteksi:{" "}
                              <Badge variant="outline" className="bg-primary/20 text-primary border-primary/30 font-mono text-[10px]">
                                {livePreviewInfo.isApex ? "Apex / Root Domain (@)" : `Subdomain (${livePreviewInfo.subdomainPrefix})`}
                              </Badge>
                            </span>
                            <span className="text-[11px] text-muted-foreground font-mono">
                              Root: {livePreviewInfo.rootDomain}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {livePreviewInfo.isApex
                              ? "Domain ini akan memerlukan A Record (@) mengarah ke IP Server Gateway SaCMS."
                              : `Domain ini akan memerlukan CNAME Record (${livePreviewInfo.subdomainPrefix}) mengarah ke Edge Host SaCMS.`}
                          </p>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Connected Domains List & View Mode Switcher */}
                  <div className="space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                        <Server className="h-4 w-4 text-primary" />
                        Daftar Domain Terhubung ({domains.length})
                      </h2>

                      {domains.length > 0 && (
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              const allText = domains.flatMap(dom => {
                                const recs = dom.dnsRecords || []
                                return recs.map(r => `${r.type}\t${r.name}\t${r.value}\t${r.ttl}\t# ${dom.domain} (${r.description})`)
                              }).join("\n")
                              copyText(allText, "all-unified-records")
                            }}
                            className="rounded-xl h-8 px-3 text-xs font-bold border-primary/30 text-primary hover:bg-primary/10"
                          >
                            {copiedId === "all-unified-records" ? (
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 mr-1.5" />
                            )}
                            Salin Semua Record DNS
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* UNIFIED ALL-IN-ONE DNS MASTER TABLE CARD — shown only when 2+ domains exist to avoid duplicating a single-domain table */}
                    {domains.length > 1 && (
                      <Card className="rounded-2xl border-2 border-primary/20 bg-gradient-to-b from-primary/5 via-card to-card shadow-sm overflow-hidden">
                        <CardHeader className="p-5 pb-3 border-b border-border/60 bg-muted/20">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                                <Sparkles className="h-4 w-4 text-primary" />
                                Tabel DNS Terpadu (Seluruh Record dalam 1 Tabel)
                              </CardTitle>
                              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                                Salin dan masukkan seluruh baris record di bawah ini ke DNS Manager Anda (Cloudflare, cPanel, Domainesia, Niagahoster, dll.) sekaligus.
                              </CardDescription>
                            </div>
                            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[11px] font-mono font-bold self-start sm:self-auto">
                              {domains.reduce((acc, d) => acc + (d.dnsRecords?.length || 0), 0)} Total Record
                            </Badge>
                          </div>
                        </CardHeader>
                        <CardContent className="p-0">
                          <Table className="text-left">
                            <TableHeader className="bg-muted/50 text-muted-foreground border-b border-border/60 font-semibold">
                              <TableRow>
                                <TableHead className="p-3.5 pl-5 h-auto">Domain Tujuan</TableHead>
                                <TableHead className="p-3.5 h-auto">Type</TableHead>
                                <TableHead className="p-3.5 h-auto">Name / Host</TableHead>
                                <TableHead className="p-3.5 h-auto">Value / Target</TableHead>
                                <TableHead className="p-3.5 h-auto">Keterangan</TableHead>
                                <TableHead className="p-3.5 h-auto">TTL</TableHead>
                                <TableHead className="p-3.5 h-auto">Status</TableHead>
                                <TableHead className="p-3.5 h-auto pr-5 text-right">Aksi</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody className="divide-y divide-border/60">
                              {domains.flatMap((dom) => {
                                const expectedRecords = dom.dnsRecords || []
                                const diagnostics = diagnosticsMap[dom.domain]

                                return expectedRecords.map((rec, recIdx) => {
                                  const diagRec =
                                    diagnostics?.records?.find((r) => r.type === rec.type && r.name === rec.name) ??
                                    diagnostics?.records?.find((r) => r.type === rec.type)
                                  const status = diagRec?.status || (dom.status === "verified" ? "valid" : "pending")
                                  const rowId = `unified-${dom.id}-${recIdx}`

                                  return (
                                    <TableRow key={rowId} className="hover:bg-muted/30 transition-colors">
                                      <TableCell className="p-3.5 pl-5 font-mono font-bold text-foreground whitespace-normal">
                                        <div className="flex items-center gap-1.5">
                                          <Globe className="h-3 w-3 text-primary shrink-0" />
                                          <span>{dom.domain}</span>
                                          {dom.isPrimary && (
                                            <Badge className="bg-primary/15 text-primary border-primary/20 text-[9px] font-bold px-1.5 py-0 h-4">
                                              Primary
                                            </Badge>
                                          )}
                                        </div>
                                      </TableCell>
                                      <TableCell className="p-3.5 font-bold font-mono">
                                        <Badge
                                          variant="outline"
                                          className={`font-mono text-[11px] font-bold ${
                                            rec.type === "CNAME"
                                              ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                                              : rec.type === "A"
                                              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                                              : "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                                          }`}
                                        >
                                          {rec.type}
                                        </Badge>
                                      </TableCell>
                                      <TableCell className="p-3.5 font-mono font-semibold text-foreground whitespace-normal">
                                        <div className="flex items-center gap-1.5">
                                          <span className="bg-muted px-1.5 py-0.5 rounded font-bold">{rec.name}</span>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-6 w-6 rounded-md"
                                            onClick={() => copyText(rec.name, `uname-${rowId}`)}
                                          >
                                            {copiedId === `uname-${rowId}` ? (
                                              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                            ) : (
                                              <Copy className="h-3 w-3 text-muted-foreground" />
                                            )}
                                          </Button>
                                        </div>
                                      </TableCell>
                                      <TableCell className="p-3.5 font-mono text-foreground whitespace-normal">
                                        <div className="flex items-center gap-1.5">
                                          <code className="bg-muted/70 px-2 py-0.5 rounded font-mono break-all">{rec.value}</code>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-6 w-6 rounded-md shrink-0"
                                            onClick={() => copyText(rec.value, `uval-${rowId}`)}
                                          >
                                            {copiedId === `uval-${rowId}` ? (
                                              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                            ) : (
                                              <Copy className="h-3 w-3 text-muted-foreground" />
                                            )}
                                          </Button>
                                        </div>
                                      </TableCell>
                                      <TableCell className="p-3.5 text-[11px] text-muted-foreground max-w-[180px] whitespace-normal">
                                        {rec.description}
                                      </TableCell>
                                      <TableCell className="p-3.5 text-muted-foreground font-mono">{rec.ttl}</TableCell>
                                      <TableCell className="p-3.5">
                                        {status === "valid" ? (
                                          <span className="inline-flex items-center text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">
                                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Valid
                                          </span>
                                        ) : status === "invalid" ? (
                                          <span className="inline-flex items-center text-rose-600 dark:text-rose-400 font-bold text-[11px]">
                                            <AlertTriangle className="w-3.5 h-3.5 mr-1" /> Salah
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center text-muted-foreground text-[11px]">
                                            Menunggu
                                          </span>
                                        )}
                                      </TableCell>
                                      <TableCell className="p-3.5 pr-5 text-right">
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="h-7 text-[11px] font-bold rounded-lg border-border/80"
                                          onClick={() => copyText(`${rec.type}\t${rec.name}\t${rec.value}`, `urow-${rowId}`)}
                                        >
                                          {copiedId === `urow-${rowId}` ? "Tersalin" : "Salin Record"}
                                        </Button>
                                      </TableCell>
                                    </TableRow>
                                  )
                                })
                              })}
                            </TableBody>
                          </Table>
                        </CardContent>
                      </Card>
                    )}

                    {domains.length === 0 ? (
                      <Card className="rounded-2xl border border-dashed border-border/80 p-8 text-center bg-card">
                        <div className="max-w-md mx-auto space-y-3">
                          <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mx-auto text-muted-foreground">
                            <Globe className="h-6 w-6" />
                          </div>
                          <h3 className="font-bold text-sm text-foreground">Belum Ada Domain Kustom</h3>
                          <p className="text-xs text-muted-foreground">
                            Anda belum menghubungkan domain publik kustom. Tambahkan nama domain Anda di atas atau beli domain baru untuk mengaktifkan URL brand resmi.
                          </p>
                        </div>
                      </Card>
                    ) : (
                      <div className="space-y-6">
                        {domains.map((dom) => {
                          const info = parseDomainInfo(dom.domain)
                          const expectedRecords = dom.dnsRecords || []
                          const isVerifying = verifyingMap[dom.domain] || false
                          const diagnostics = diagnosticsMap[dom.domain]

                          const currentTarget = dom.target || "cms"
                          const currentTargetInfo = DOMAIN_TARGETS.find((t) => t.value === currentTarget)

                          return (
                            <Card key={dom.id} className="rounded-2xl border border-border/80 shadow-xs bg-card overflow-hidden">
                              {/* Domain Header Bar */}
                              <div className="p-5 border-b border-border/60 bg-muted/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <span className="font-mono font-bold text-sm text-foreground">{dom.domain}</span>

                                  {/* Status Badge */}
                                  {dom.status === "verified" ? (
                                    <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] font-bold">
                                      <CheckCircle2 className="w-3 h-3 mr-1" /> Valid Configuration
                                    </Badge>
                                  ) : dom.status === "failed" ? (
                                    <Badge variant="outline" className="bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20 text-[10px] font-bold">
                                      <AlertTriangle className="w-3 h-3 mr-1" /> Invalid Configuration
                                    </Badge>
                                  ) : (
                                    <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[10px] font-bold">
                                      <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> Menunggu DNS
                                    </Badge>
                                  )}

                                  {dom.isPrimary ? (
                                    <Badge className="bg-primary/20 text-primary border-primary/30 text-[10px] font-bold rounded-full">
                                      <Star className="w-3 h-3 mr-1 fill-current" /> Primary Domain
                                    </Badge>
                                  ) : (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleSetPrimary(dom.domain)}
                                      disabled={settingPrimary === dom.domain}
                                      className="h-6 px-2 text-[10px] font-semibold text-muted-foreground hover:text-foreground rounded-lg"
                                    >
                                      {settingPrimary === dom.domain ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                                      Jadikan Primary
                                    </Button>
                                  )}

                                  <Badge variant="outline" className="text-[10px] text-muted-foreground border-border/60">
                                    {info.isApex ? "Apex Domain (@)" : `Subdomain (${info.subdomainPrefix})`}
                                  </Badge>

                                  {/* Portal Target Badge */}
                                  <Badge variant="outline" className="text-[10px] border-border/60 flex items-center gap-1">
                                    {currentTargetInfo?.icon}
                                    <span className="ml-0.5">{currentTargetInfo?.label || currentTarget}</span>
                                  </Badge>
                                </div>

                                <div className="flex items-center gap-2">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleVerifyDns(dom.domain)}
                                    disabled={isVerifying}
                                    className="rounded-xl text-xs font-bold h-8 border-border/80"
                                  >
                                    {isVerifying ? (
                                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                    )}
                                    Cek Status DNS
                                  </Button>

                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleDeleteDomain(dom.domain)}
                                    disabled={deletingDomain === dom.domain}
                                    className="h-8 w-8 text-rose-500 hover:text-rose-600 rounded-xl hover:bg-rose-500/10"
                                  >
                                    {deletingDomain === dom.domain ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                                  </Button>
                                </div>
                              </div>

                              {/* Diagnostic Alert if invalid */}
                              {diagnostics && diagnostics.status !== "verified" && (
                                <div className="p-4 bg-amber-500/10 border-b border-amber-500/20 text-xs space-y-1">
                                  <p className="font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                                    <AlertTriangle className="h-4 w-4" />
                                    {diagnostics.summaryMessage}
                                  </p>
                                </div>
                              )}

                              {/* Vercel-style DNS Records Table */}
                              <CardContent className="p-5 space-y-4">
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between">
                                    <Label className="text-xs font-bold text-foreground">
                                      Petunjuk Konfigurasi DNS Record
                                    </Label>
                                    <span className="text-[11px] text-muted-foreground">
                                      Tambahkan record berikut pada DNS Manager (Cloudflare, cPanel, Domainesia, dll.)
                                    </span>
                                  </div>

                                  <div className="rounded-xl border border-border/80 overflow-hidden">
                                    <Table className="text-left">
                                      <TableHeader className="bg-muted/40 text-muted-foreground border-b border-border/60 font-semibold">
                                        <TableRow>
                                          <TableHead className="p-3 h-auto">Type</TableHead>
                                          <TableHead className="p-3 h-auto">Name / Host</TableHead>
                                          <TableHead className="p-3 h-auto">Value / Target</TableHead>
                                          <TableHead className="p-3 h-auto">Keterangan</TableHead>
                                          <TableHead className="p-3 h-auto">TTL</TableHead>
                                          <TableHead className="p-3 h-auto">Status</TableHead>
                                          <TableHead className="p-3 h-auto text-right">Aksi</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody className="divide-y divide-border/60">
                                        {expectedRecords.map((rec, i) => {
                                          const diagRec =
                                            diagnostics?.records.find((r) => r.type === rec.type && r.name === rec.name) ??
                                            diagnostics?.records.find((r) => r.type === rec.type)
                                          const status = diagRec?.status || (dom.status === "verified" ? "valid" : "pending")

                                          return (
                                            <TableRow key={i} className="hover:bg-muted/20 transition-colors">
                                              <TableCell className="p-3 font-bold font-mono">
                                                <Badge
                                                  variant="outline"
                                                  className={`font-mono text-[11px] font-bold ${
                                                    rec.type === "CNAME"
                                                      ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                                                      : rec.type === "A"
                                                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                                                      : "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                                                  }`}
                                                >
                                                  {rec.type}
                                                </Badge>
                                              </TableCell>
                                              <TableCell className="p-3 font-mono font-semibold text-foreground whitespace-normal">
                                                <div className="flex items-center gap-1.5">
                                                  <span>{rec.name}</span>
                                                  <Button
                                                    size="icon"
                                                    variant="ghost"
                                                    className="h-6 w-6 rounded-md"
                                                    onClick={() => copyText(rec.name, `name-${dom.id}-${i}`)}
                                                  >
                                                    {copiedId === `name-${dom.id}-${i}` ? (
                                                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                                    ) : (
                                                      <Copy className="h-3 w-3 text-muted-foreground" />
                                                    )}
                                                  </Button>
                                                </div>
                                              </TableCell>
                                              <TableCell className="p-3 font-mono text-foreground whitespace-normal">
                                                <div className="flex items-center gap-1.5">
                                                  <code className="bg-muted/50 px-1.5 py-0.5 rounded break-all">{rec.value}</code>
                                                  <Button
                                                    size="icon"
                                                    variant="ghost"
                                                    className="h-6 w-6 rounded-md shrink-0"
                                                    onClick={() => copyText(rec.value, `val-${dom.id}-${i}`)}
                                                  >
                                                    {copiedId === `val-${dom.id}-${i}` ? (
                                                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                                    ) : (
                                                      <Copy className="h-3 w-3 text-muted-foreground" />
                                                    )}
                                                  </Button>
                                                </div>
                                              </TableCell>
                                              <TableCell className="p-3 text-[11px] text-muted-foreground max-w-[200px] whitespace-normal">
                                                {rec.description}
                                              </TableCell>
                                              <TableCell className="p-3 text-muted-foreground font-mono">{rec.ttl}</TableCell>
                                              <TableCell className="p-3">
                                                {status === "valid" ? (
                                                  <span className="inline-flex items-center text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">
                                                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Valid
                                                  </span>
                                                ) : status === "invalid" ? (
                                                  <span className="inline-flex items-center text-rose-600 dark:text-rose-400 font-bold text-[11px]">
                                                    <AlertTriangle className="w-3.5 h-3.5 mr-1" /> Salah
                                                  </span>
                                                ) : (
                                                  <span className="inline-flex items-center text-muted-foreground text-[11px]">
                                                    Menunggu
                                                  </span>
                                                )}
                                              </TableCell>
                                              <TableCell className="p-3 text-right">
                                                <Button
                                                  variant="outline"
                                                  size="sm"
                                                  className="h-7 text-[11px] font-bold rounded-lg border-border/80"
                                                  onClick={() => copyText(`${rec.type} ${rec.name} ${rec.value}`, `all-${dom.id}-${i}`)}
                                                >
                                                  {copiedId === `all-${dom.id}-${i}` ? "Tersalin" : "Salin Record"}
                                                </Button>
                                              </TableCell>
                                            </TableRow>
                                          )
                                        })}
                                      </TableBody>
                                    </Table>
                                  </div>
                                </div>

                                {/* Portal Target Selector */}
                                <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-2">
                                  <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                    <ArrowRight className="h-3.5 w-3.5 text-primary" />
                                    Tujuan Portal Domain
                                  </Label>
                                  <p className="text-[11px] text-muted-foreground">Pilih ke mana pengunjung akan diarahkan saat membuka <code className="font-mono text-foreground">{dom.domain}</code></p>
                                  <div className="grid grid-cols-2 gap-2">
                                    {DOMAIN_TARGETS.map((t) => (
                                      <button
                                        key={t.value}
                                        type="button"
                                        disabled={updatingTargetMap[dom.domain]}
                                        onClick={() => currentTarget !== t.value && handleUpdateTarget(dom.domain, t.value)}
                                        className={`flex items-center gap-2 p-2.5 rounded-lg border text-left transition-all ${
                                          currentTarget === t.value
                                            ? "border-primary bg-primary/10"
                                            : "border-border/50 hover:border-border hover:bg-muted/40 cursor-pointer"
                                        }`}
                                      >
                                        <span className={currentTarget === t.value ? "text-primary" : "text-muted-foreground"}>{t.icon}</span>
                                        <div className="flex-1 min-w-0">
                                          <div className={`text-[11px] font-bold truncate ${currentTarget === t.value ? "text-primary" : "text-foreground"}`}>{t.label}</div>
                                          <code className="text-[10px] text-muted-foreground/70 font-mono">{t.example}</code>
                                        </div>
                                        {currentTarget === t.value && <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                {/* SSL & Target URL Footer */}
                                <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-muted-foreground border-t border-border/60">
                                  <div className="flex items-center gap-1.5">
                                    <ShieldCheck
                                      className={`h-4 w-4 ${dom.status === "verified" ? "text-emerald-500" : "text-muted-foreground"}`}
                                    />
                                    <span>
                                      SSL Certificate:{" "}
                                      <strong>
                                        {dom.status === "verified"
                                          ? "Auto Let's Encrypt / On-Demand TLS Aktif"
                                          : "Menunggu Verifikasi DNS (otomatis terbit setelah valid)"}
                                      </strong>
                                    </span>
                                  </div>

                                  <a
                                    href={`https://${dom.domain}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary hover:underline flex items-center gap-1 font-semibold"
                                  >
                                    Buka https://{dom.domain} <ExternalLink className="h-3 w-3" />
                                  </a>
                                </div>
                              </CardContent>
                            </Card>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* Buy Domain Modal */}
                  <BuyDomainDialog
                    open={showBuyDialog}
                    onOpenChange={setShowBuyDialog}
                    tenantSlug={tenantSlug}
                    onSuccess={fetchDomains}
                  />
                </>
              )}

            </div>
          </div>

          {/* MANUAL LINK MODAL (shared, used from the Hosting section) */}
          <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
            <DialogContent className="rounded-2xl sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base font-bold flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-primary" />
                  Hubungkan URL Deployment
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Jika Anda men-deploy website dari terminal, IDE, atau secara terpisah, masukkan URL produksi untuk menghubungkannya dengan workspace ini.
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleSaveManualLink} className="space-y-4 py-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">URL Deployment Live *</Label>
                  <Input
                    placeholder="https://my-project-prod.example.com"
                    value={linkUrlInput}
                    onChange={(e) => setLinkUrlInput(e.target.value)}
                    className="font-mono text-xs rounded-xl h-10"
                    required
                  />
                  <p className="text-[10px] text-muted-foreground">URL produksi yang dihasilkan saat proses deploy.</p>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">Project ID / Name (Opsional)</Label>
                  <Input
                    placeholder="my-project"
                    value={linkProjectIdInput}
                    onChange={(e) => setLinkProjectIdInput(e.target.value)}
                    className="font-mono text-xs rounded-xl h-10"
                  />
                </div>

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsLinkDialogOpen(false)}
                    className="rounded-xl h-9 text-xs cursor-pointer"
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSavingLink || !linkUrlInput.trim()}
                    className="rounded-xl h-9 text-xs font-bold bg-primary text-primary-foreground cursor-pointer"
                  >
                    {isSavingLink ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}
                    Simpan & Hubungkan
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          {/* DELETE PROJECT MODAL — irreversible, requires typing the project
              name to confirm, same convention as Schema Template's delete */}
          <Dialog
            open={isDeleteProjectDialogOpen}
            onOpenChange={(open) => {
              setIsDeleteProjectDialogOpen(open)
              if (!open) setDeleteProjectConfirmText("")
            }}
          >
            <DialogContent className="rounded-2xl border border-border bg-card sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base font-bold text-destructive flex items-center gap-2">
                  <Trash2 className="h-4 w-4" /> Hapus Project Vercel?
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Tindakan ini akan menghapus project <strong className="text-foreground font-bold">sacms-{resolvedSlug}</strong> beserta seluruh riwayat deployment-nya secara permanen di Vercel. Tidak bisa dibatalkan. Website Anda akan offline sampai Anda men-deploy ulang (lewat MCP/IDE atau Website Template).
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 py-2">
                <div className="p-3 bg-destructive/10 rounded-xl border border-destructive/20 text-xs">
                  <p className="font-semibold text-destructive">Ketik nama project persis untuk konfirmasi:</p>
                  <p className="font-mono font-bold mt-1 text-foreground">sacms-{resolvedSlug}</p>
                </div>
                <Input
                  value={deleteProjectConfirmText}
                  onChange={(e) => setDeleteProjectConfirmText(e.target.value)}
                  placeholder="Ketik nama project"
                  className="h-9 text-xs rounded-xl font-mono"
                />
              </div>

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsDeleteProjectDialogOpen(false)}
                  className="rounded-xl h-9 text-xs cursor-pointer"
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isDeletingProject || deleteProjectConfirmText !== `sacms-${resolvedSlug}`}
                  onClick={handleDeleteProject}
                  className="rounded-xl h-9 text-xs font-bold cursor-pointer"
                >
                  {isDeletingProject ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                  {isDeletingProject ? "Menghapus..." : "Hapus Permanen"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* DEPLOYMENT CUSTOM DOMAIN MODAL — the Vercel project's own domain,
              separate from the white-label CMS/Workspace routing domains in
              the Domains tab */}
          <Dialog open={isDeployDomainDialogOpen} onOpenChange={setIsDeployDomainDialogOpen}>
            <DialogContent className="rounded-2xl sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base font-bold flex items-center gap-2">
                  <Globe className="h-4 w-4 text-primary" />
                  Domain Kustom Deployment
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Hubungkan domain Anda sendiri (mis. situs.com) ke website yang di-deploy ini, menggantikan subdomain bawaan.
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleSaveDeployDomain} className="space-y-4 py-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">Nama Domain *</Label>
                  <Input
                    placeholder="situs.com atau www.situs.com"
                    value={deployDomainInput}
                    onChange={(e) => setDeployDomainInput(e.target.value)}
                    className="font-mono text-xs rounded-xl h-10"
                    required
                  />
                </div>

                {deployDomainDns && (
                  <div className="p-3 rounded-xl bg-muted/40 border border-border/60 space-y-2 text-xs">
                    <p className="font-bold text-foreground">Atur DNS record berikut di registrar domain Anda:</p>
                    {deployDomainDns.error ? (
                      <p className="text-amber-600 dark:text-amber-400 text-[11px]">{deployDomainDns.error}</p>
                    ) : (
                      <>
                        <div className="flex items-center justify-between font-mono text-[11px] bg-background/80 rounded-lg px-2.5 py-1.5 border border-border/50">
                          <span>A @ → {deployDomainDns.aRecord || "76.76.21.21"}</span>
                        </div>
                        <div className="flex items-center justify-between font-mono text-[11px] bg-background/80 rounded-lg px-2.5 py-1.5 border border-border/50">
                          <span>CNAME www → {deployDomainDns.cname || "cname.vercel-dns.com"}</span>
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                          {deployDomainDns.configured ? "✅ DNS sudah terdeteksi benar." : "Propagasi DNS bisa memerlukan waktu beberapa menit hingga beberapa jam."}
                        </p>
                      </>
                    )}
                  </div>
                )}

                <DialogFooter className="pt-2 flex-row justify-between sm:justify-between">
                  {vercelDeployment?.customDomain ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleRemoveDeployDomain}
                      disabled={removingDeployDomain || savingDeployDomain}
                      className="rounded-xl h-9 text-xs text-destructive border-destructive/30 hover:bg-destructive/10 cursor-pointer"
                    >
                      {removingDeployDomain ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                      Hapus Domain
                    </Button>
                  ) : (
                    <span />
                  )}
                  <Button
                    type="submit"
                    disabled={savingDeployDomain || !deployDomainInput.trim()}
                    className="rounded-xl h-9 text-xs font-bold bg-primary text-primary-foreground cursor-pointer"
                  >
                    {savingDeployDomain ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}
                    Simpan Domain
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          {/* BUILD LOGS DIALOG (P2) */}
          <Dialog open={buildLogsOpen} onOpenChange={setBuildLogsOpen}>
            <DialogContent className="rounded-2xl sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle className="text-base font-bold flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-primary" />
                  Deployment Build Logs
                  {buildLogsData?.state && (
                    <Badge variant="outline" className="font-mono text-[10px] ml-1">
                      {buildLogsData.state}
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  {buildLogsData?.deploymentId
                    ? `Deployment ID: ${buildLogsData.deploymentId}`
                    : "Output build terbaru dari SaCMS Cloud Hosting."}
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-xl border border-border bg-muted/40 p-3 max-h-[380px] overflow-y-auto font-mono text-[11px] leading-relaxed">
                {loadingLogs ? (
                  <div className="flex items-center gap-2 text-muted-foreground py-8 justify-center">
                    <Loader2 className="h-4 w-4 animate-spin" /> Memuat build logs...
                  </div>
                ) : !buildLogsData || buildLogsData.logs.length === 0 ? (
                  <p className="text-muted-foreground text-center py-8">
                    Belum ada baris log build tersedia untuk deployment ini.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {buildLogsData.logs.map((line, idx) => (
                      <div
                        key={idx}
                        className={
                          line.type === "stderr"
                            ? "text-rose-600 dark:text-rose-400 break-all"
                            : "text-foreground break-all"
                        }
                      >
                        {line.text || ""}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" size="sm" onClick={handleLoadBuildLogs} disabled={loadingLogs} className="rounded-xl text-xs cursor-pointer">
                  <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loadingLogs ? "animate-spin" : ""}`} /> Refresh Logs
                </Button>
                <Button size="sm" onClick={() => setBuildLogsOpen(false)} className="rounded-xl text-xs font-bold cursor-pointer">
                  Tutup
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* CONFIRM DELETE CUSTOM DOMAIN DIALOG (P1) */}
          <Dialog open={confirmDeleteDomain !== null} onOpenChange={(open) => { if (!open) setConfirmDeleteDomain(null) }}>
            <DialogContent className="rounded-2xl border border-border bg-card sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="text-base font-bold text-destructive flex items-center gap-2">
                  <Trash2 className="h-4 w-4" /> Hapus Domain Kustom?
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Domain <code className="font-mono font-bold text-foreground">{confirmDeleteDomain}</code> akan dilepas dari workspace ini. Routing portal CMS/Workspace dan API melalui domain ini akan berhenti bekerja.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" size="sm" onClick={() => setConfirmDeleteDomain(null)} className="rounded-xl text-xs cursor-pointer">
                  Batal
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => confirmDeleteDomain && executeDeleteDomain(confirmDeleteDomain)}
                  className="rounded-xl text-xs font-bold cursor-pointer"
                >
                  Ya, Hapus Domain
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

    </div>
  )
}
