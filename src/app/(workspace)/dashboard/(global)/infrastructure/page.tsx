"use client"

import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import {
  Server,
  Database,
  HardDrive,
  Save,
  Trash2,
  Loader2,
  CheckCircle2,
  XCircle,
  Lock,
  PlugZap,
  Terminal,
  Cpu,
  Layers,
  Zap,
  KeyRound,
  ShieldAlert,
  Unplug,
  Clock,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { cn } from "@/lib/utils"
import { useToast } from "@/hooks/use-toast"
import { StorageAllocationSection } from "@/components/dashboard/enterprise-license-banner"

type TabKey = "database" | "storage"

const MASK = "••••••••"

interface NavItem {
  key: TabKey
  label: string
  description: string
  icon: typeof Server
}

const NAV_ITEMS: NavItem[] = [
  { key: "database", label: "Database & Server VPS", description: "PostgreSQL & instalasi VPS otomatis (BYODB)", icon: Database },
  { key: "storage", label: "Storage", description: "MinIO/S3 milik Anda sendiri (BYOS) & alokasi per workspace", icon: HardDrive },
]

type TestResult = { status: "idle" | "success" | "error"; message?: string }

interface ServerNodeData {
  id: string
  host: string
  sshPort: number
  sshUser: string
  authMethod: "KEY"
  status: "CONNECTED" | "PROVISIONING" | "READY" | "FAILED"
  osInfo?: string | null
  cpuCores?: number | null
  ramTotalMb?: number | null
  diskTotalGb?: number | null
  lastProvisionAt?: string | null
  errorMessage?: string | null
  hasSecret?: boolean
}

function InfrastructureShell() {
  const { toast } = useToast()
  const searchParams = useSearchParams()
  const urlTab = searchParams.get("tab")

  const [tab, setTab] = useState<TabKey>(() => (urlTab === "storage" ? "storage" : "database"))

  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.set("tab", tab)
    window.history.replaceState({}, "", url.toString())
  }, [tab])

  const [loading, setLoading] = useState(true)
  const [eligible, setEligible] = useState(true)
  const [savingDb, setSavingDb] = useState(false)
  const [savingStorage, setSavingStorage] = useState(false)
  const [testingDb, setTestingDb] = useState(false)
  const [testingStorage, setTestingStorage] = useState(false)
  const [dbTestResult, setDbTestResult] = useState<TestResult>({ status: "idle" })
  const [storageTestResult, setStorageTestResult] = useState<TestResult>({ status: "idle" })

  const [dbUrl, setDbUrl] = useState("")
  const [endpoint, setEndpoint] = useState("")
  const [accessKey, setAccessKey] = useState("")
  const [secretKey, setSecretKey] = useState("")
  const [bucket, setBucket] = useState("")
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<"database" | "storage" | null>(null)

  // Server VPS & Provisioning state
  const [server, setServer] = useState<ServerNodeData | null>(null)
  const [sshHost, setSshHost] = useState("")
  const [sshPort, setSshPort] = useState(22)
  const [sshUser, setSshUser] = useState("root")
  const [sshPrivateKey, setSshPrivateKey] = useState("")
  const [testingSsh, setTestingSsh] = useState(false)
  const [connectingServer, setConnectingServer] = useState(false)
  const [sshTestResult, setSshTestResult] = useState<TestResult>({ status: "idle" })
  const [provisioning, setProvisioning] = useState(false)
  const [provisionLogs, setProvisionLogs] = useState<string>("")
  const [provisionResult, setProvisionResult] = useState<TestResult>({ status: "idle" })
  const [disconnectingServer, setDisconnectingServer] = useState(false)
  const [disconnectModalOpen, setDisconnectModalOpen] = useState(false)

  const loadData = (silent = false) => {
    if (!silent) setLoading(true)
    Promise.all([
      fetch("/api/user/infrastructure").then((res) => (res.ok ? res.json() : null)),
      fetch("/api/user/infrastructure/server").then((res) => (res.ok ? res.json() : null)),
    ])
      .then(([infraData, serverData]) => {
        if (infraData) {
          setEligible(infraData.eligible !== false)
          setDbUrl(infraData.masterDatabaseUrl || "")
          if (infraData.masterStorageConfig) {
            setEndpoint(infraData.masterStorageConfig.endpoint || "")
            setAccessKey(infraData.masterStorageConfig.accessKey || "")
            setSecretKey(infraData.masterStorageConfig.secretKey || "")
            setBucket(infraData.masterStorageConfig.bucket || "")
          }
        }
        if (serverData && serverData.server) {
          setServer(serverData.server)
        } else {
          setServer(null)
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadData()
  }, [])

  const saveDatabaseUrl = async (value: string | null) => {
    setSavingDb(true)
    try {
      const res = await fetch("/api/user/infrastructure", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ masterDatabaseUrl: value }),
      })
      const body = await res.json()
      if (res.ok) {
        setDbUrl(value || "")
        setDbTestResult({ status: "idle" })
        toast({
          title: value ? "Tersimpan" : "Dihapus",
          description: value
            ? "URL database berhasil disimpan."
            : "Database kustom dihapus — workspace kembali ke pool bersama SaCMS.",
        })
      } else {
        toast({
          variant: "destructive",
          title: "Gagal Menyimpan",
          description: body.error || "Gagal menyimpan URL database.",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menyimpan URL database." })
    } finally {
      setSavingDb(false)
    }
  }

  const saveStorageConfig = async (
    value: { endpoint: string; accessKey: string; secretKey: string; bucket: string } | null
  ) => {
    setSavingStorage(true)
    try {
      const res = await fetch("/api/user/infrastructure", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ masterStorageConfig: value }),
      })
      const body = await res.json()
      if (res.ok) {
        if (!value) {
          setEndpoint("")
          setAccessKey("")
          setSecretKey("")
          setBucket("")
        }
        setStorageTestResult({ status: "idle" })
        toast({
          title: value ? "Tersimpan" : "Dihapus",
          description: value
            ? "Konfigurasi storage MinIO berhasil disimpan."
            : "Storage kustom dihapus — workspace kembali ke pool bersama SaCMS.",
        })
      } else {
        toast({
          variant: "destructive",
          title: "Gagal Menyimpan",
          description: body.error || "Gagal menyimpan konfigurasi storage.",
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Terjadi Kesalahan", description: "Gagal menyimpan konfigurasi storage." })
    } finally {
      setSavingStorage(false)
    }
  }

  const handleSaveDb = () => {
    const trimmed = dbUrl.trim()
    saveDatabaseUrl(trimmed === "" ? null : trimmed)
  }

  const handleSaveStorage = () => {
    if (!endpoint.trim() || !accessKey.trim() || !secretKey.trim() || !bucket.trim()) {
      toast({
        variant: "destructive",
        title: "Form Belum Lengkap",
        description: "Isi Endpoint, Access Key, Secret Key, dan Bucket.",
      })
      return
    }
    saveStorageConfig({ endpoint: endpoint.trim(), accessKey: accessKey.trim(), secretKey, bucket: bucket.trim() })
  }

  const handleTestDb = async () => {
    if (!dbUrl.trim()) return
    setTestingDb(true)
    setDbTestResult({ status: "idle" })
    try {
      const res = await fetch("/api/user/infrastructure/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "database", url: dbUrl.trim() }),
      })
      const body = await res.json()
      setDbTestResult({ status: res.ok && body.success ? "success" : "error", message: body.message || body.error })
    } catch {
      setDbTestResult({ status: "error", message: "Gagal menghubungi server untuk tes koneksi." })
    } finally {
      setTestingDb(false)
    }
  }

  const handleTestStorage = async () => {
    if (!endpoint.trim() || !accessKey.trim() || !secretKey.trim() || !bucket.trim()) {
      toast({
        variant: "destructive",
        title: "Form Belum Lengkap",
        description: "Isi Endpoint, Access Key, Secret Key, dan Bucket sebelum tes koneksi.",
      })
      return
    }
    setTestingStorage(true)
    setStorageTestResult({ status: "idle" })
    try {
      const res = await fetch("/api/user/infrastructure/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "storage",
          config: { endpoint: endpoint.trim(), accessKey: accessKey.trim(), secretKey, bucket: bucket.trim() },
        }),
      })
      const body = await res.json()
      setStorageTestResult({ status: res.ok && body.success ? "success" : "error", message: body.message || body.error })
    } catch {
      setStorageTestResult({ status: "error", message: "Gagal menghubungi server untuk tes koneksi." })
    } finally {
      setTestingStorage(false)
    }
  }

  // --- SSH VPS Handlers ---

  const handleTestSsh = async () => {
    if (!sshHost.trim() || !sshPrivateKey.trim()) {
      toast({
        variant: "destructive",
        title: "Data Belum Lengkap",
        description: "Isi Host/IP dan SSH Private Key terlebih dahulu.",
      })
      return
    }
    setTestingSsh(true)
    setSshTestResult({ status: "idle" })
    try {
      const res = await fetch("/api/user/infrastructure/server/test-ssh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: sshHost.trim(),
          sshPort: Number(sshPort) || 22,
          sshUser: sshUser.trim() || "root",
          privateKey: sshPrivateKey,
        }),
      })
      const body = await res.json()
      setSshTestResult({
        status: res.ok && body.success ? "success" : "error",
        message: body.message || (res.ok ? "Koneksi SSH berhasil!" : "Gagal terhubung ke SSH."),
      })
    } catch {
      setSshTestResult({ status: "error", message: "Gagal menghubungi endpoint tes SSH." })
    } finally {
      setTestingSsh(false)
    }
  }

  const handleConnectServer = async () => {
    if (!sshHost.trim() || !sshPrivateKey.trim()) {
      toast({
        variant: "destructive",
        title: "Data Belum Lengkap",
        description: "Isi Host/IP dan SSH Private Key terlebih dahulu.",
      })
      return
    }
    setConnectingServer(true)
    setSshTestResult({ status: "idle" })
    try {
      const res = await fetch("/api/user/infrastructure/server", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: sshHost.trim(),
          sshPort: Number(sshPort) || 22,
          sshUser: sshUser.trim() || "root",
          privateKey: sshPrivateKey,
        }),
      })
      const body = await res.json()
      if (res.ok && body.success) {
        setServer(body.server)
        setSshPrivateKey("")
        toast({
          title: "Server Terpasang",
          description: "VPS Client berhasil terhubung dan terverifikasi. Tombol provisioning sekarang aktif!",
        })
      } else {
        setSshTestResult({
          status: "error",
          message: body.message || "Gagal menghubungkan server via SSH.",
        })
        toast({
          variant: "destructive",
          title: "Gagal Menghubungkan Server",
          description: body.message || "Gagal menghubungkan server via SSH.",
        })
      }
    } catch {
      toast({
        variant: "destructive",
        title: "Terjadi Kesalahan",
        description: "Gagal memproses koneksi server.",
      })
    } finally {
      setConnectingServer(false)
    }
  }

  const executeDisconnectServer = async () => {
    setDisconnectingServer(true)
    try {
      const res = await fetch("/api/user/infrastructure/server", { method: "DELETE" })
      if (res.ok) {
        setServer(null)
        setProvisionLogs("")
        toast({ title: "Server Terputus", description: "Koneksi VPS client telah dihapus." })
      } else {
        toast({ variant: "destructive", title: "Gagal", description: "Gagal memutuskan server." })
      }
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Terjadi kesalahan saat memutuskan server." })
    } finally {
      setDisconnectingServer(false)
    }
  }

  const executeProvisioning = async () => {
    if (!server) return

    setProvisioning(true)
    setProvisionResult({ status: "idle" })
    setProvisionLogs("Memulai proses provisioning jarak jauh via SSH...\nMenghubungi " + server.host + "...\n")

    try {
      const res = await fetch("/api/user/infrastructure/server/provision", {
        method: "POST",
      })
      const body = await res.json()

      if (res.ok && body.success) {
        setProvisionLogs(body.logs || "Provisioning sukses!")
        setProvisionResult({
          status: "success",
          message:
            body.message ||
            "Database PostgreSQL 17 & Storage MinIO terpasang otomatis secara terenkripsi.",
        })
        if (body.databaseUrl) setDbUrl(body.databaseUrl)
        if (body.storageConfig) {
          setEndpoint(body.storageConfig.endpoint || "")
          setAccessKey(body.storageConfig.accessKey || "")
          setSecretKey(body.storageConfig.secretKey || MASK)
          setBucket(body.storageConfig.bucket || "")
        }
        setDbTestResult({ status: "idle" })
        setStorageTestResult({ status: "idle" })
        toast({
          title: "Provisioning Berhasil",
          description: "Database PostgreSQL 17 dan MinIO Storage telah terinstal dan terpasang otomatis secara terenkripsi.",
        })
        loadData(true)
      } else {
        const errText = body.error || body.message || "Gagal menjalankan skrip instalasi di server."
        setProvisionLogs(body.logs || ((prev) => prev + "\n[ERROR] " + errText))
        setProvisionResult({ status: "error", message: errText })
        toast({
          variant: "destructive",
          title: "Provisioning Gagal",
          description: errText,
        })
      }
    } catch {
      const errText = "Terjadi timeout atau koneksi terputus saat proses instalasi."
      setProvisionLogs((prev) => prev + "\n[ERROR] " + errText)
      setProvisionResult({ status: "error", message: errText })
      toast({
        variant: "destructive",
        title: "Koneksi Terputus",
        description: errText,
      })
    } finally {
      setProvisioning(false)
    }
  }

  const TestResultBadge = ({ result }: { result: TestResult }) => {
    if (result.status === "idle") return null
    const ok = result.status === "success"
    return (
      <div
        className={cn(
          "flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs",
          ok
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            : "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400"
        )}
      >
        {ok ? <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" /> : <XCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />}
        <span>{result.message || (ok ? "Koneksi berhasil." : "Koneksi gagal.")}</span>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col w-full min-h-[calc(100vh-4rem)] bg-background">
      {/* Top Banner Header */}
      <div className="border-b border-border/70 bg-card/40 backdrop-blur-xs px-4 md:px-6 lg:px-8 py-5">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0 shadow-xs">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl lg:text-2xl font-black tracking-tight text-foreground">Infrastruktur</h1>
                <Badge variant="outline" className="text-[10px] font-bold uppercase tracking-wider text-primary border-primary/30 bg-primary/5">
                  Enterprise Only
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Hubungkan VPS client melalui SSH untuk provisioning otomatis, atau konfigurasi database PostgreSQL dan storage MinIO sendiri.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Top Horizontal Navigation Bar */}
      <div className="border-b border-border/70 bg-card/25 px-4 md:px-6 lg:px-8 sticky top-0 z-10 backdrop-blur-md">
        <div className="max-w-5xl mx-auto flex items-center gap-1.5 py-2.5 overflow-x-auto scrollbar-none">
          {NAV_ITEMS.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={cn(
                  "flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-all cursor-pointer group",
                  active
                    ? "bg-primary text-primary-foreground shadow-xs shadow-primary/20"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                )}
              >
                <item.icon className={cn("h-4 w-4 shrink-0", active ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground")} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex-1 w-full max-w-5xl mx-auto p-4 md:p-6 lg:p-8 space-y-6">
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-full max-w-md rounded-xl" />
            <Skeleton className="h-56 w-full rounded-2xl" />
          </div>
        ) : (
          <>
            {!eligible && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-700 dark:text-amber-400">
                <Lock className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>
                  Infrastruktur VPS, database, &amp; storage sendiri hanya tersedia untuk akun dengan <strong>Lisensi Enterprise</strong> aktif. Paket Akun Gratis, Standar, Profesional, dan Bisnis &amp; Agensi tetap menggunakan database &amp; storage terkelola SaCMS. Anda tetap bisa menghapus konfigurasi lama di bawah, tapi tidak bisa menyimpan atau menguji yang baru sampai mengaktifkan Lisensi Enterprise.
                </span>
              </div>
            )}

            {/* Tab: Database & Server VPS */}
            <div hidden={tab !== "database"} className="space-y-6">
              {/* CARD 1: SSH VPS Client & Automated Provisioning */}
              <Card className="rounded-2xl border-primary/20 shadow-xs overflow-hidden bg-gradient-to-b from-card to-card/60">
                <div className="h-1 bg-gradient-to-r from-primary via-indigo-500 to-sky-500" />
                <CardHeader>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                        <Terminal className="h-4 w-4" />
                      </div>
                      <div>
                        <CardTitle className="text-base font-bold flex items-center gap-2">
                          SSH VPS Client &amp; One-Click Provisioning
                        </CardTitle>
                        <CardDescription className="text-xs">
                          Pasang akses SSH server VPS client Anda, lalu klik tombol provisioning untuk menginstal PostgreSQL &amp; MinIO secara otomatis.
                        </CardDescription>
                      </div>
                    </div>
                    {server && (
                      <Badge
                        variant="outline"
                        className={cn(
                          "px-2.5 py-1 text-xs font-semibold shrink-0 gap-1.5",
                          server.status === "READY"
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : server.status === "PROVISIONING"
                            ? "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400 animate-pulse"
                            : "border-primary/40 bg-primary/10 text-primary"
                        )}
                      >
                        <span className="w-2 h-2 rounded-full bg-current" />
                        {server.status === "READY"
                          ? "Infrastruktur Siap (Ready)"
                          : server.status === "PROVISIONING"
                          ? "Sedang Menginstal..."
                          : "Server Terhubung"}
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-5">
                  {!server ? (
                    /* FORM CONNECT SERVER */
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-xl border border-border/80 bg-muted/30 text-xs text-muted-foreground flex items-start gap-2.5">
                        <KeyRound className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                        <span>
                          Koneksi server wajib menggunakan <strong>SSH Private Key</strong> (tanpa passphrase). SaCMS akan memverifikasi koneksi dan menyimpan private key Anda dengan enkripsi AES-256-GCM.
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div className="sm:col-span-2 space-y-1.5">
                          <Label className="text-xs font-bold">Host / IP Publik VPS</Label>
                          <Input
                            placeholder="123.45.67.89 atau vps.domain-anda.com"
                            value={sshHost}
                            onChange={(e) => setSshHost(e.target.value)}
                            className="font-mono text-xs"
                            disabled={testingSsh || connectingServer}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-bold">Port SSH</Label>
                          <Input
                            type="number"
                            placeholder="22"
                            value={sshPort}
                            onChange={(e) => setSshPort(Number(e.target.value))}
                            className="font-mono text-xs"
                            disabled={testingSsh || connectingServer}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-bold">Username</Label>
                          <Input
                            placeholder="root"
                            value={sshUser}
                            onChange={(e) => setSshUser(e.target.value)}
                            className="font-mono text-xs"
                            disabled={testingSsh || connectingServer}
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-bold">SSH Private Key</Label>
                          <span className="text-[11px] text-muted-foreground">Format OpenSSH / PEM (tanpa passphrase)</span>
                        </div>

                        <Textarea
                          placeholder={"-----BEGIN OPENSSH PRIVATE KEY-----\n...\n-----END OPENSSH PRIVATE KEY-----"}
                          value={sshPrivateKey}
                          onChange={(e) => {
                            setSshPrivateKey(e.target.value)
                            setSshTestResult({ status: "idle" })
                          }}
                          className="font-mono text-xs min-h-[110px]"
                          disabled={testingSsh || connectingServer}
                        />
                        <p className="text-[11px] text-muted-foreground">
                          Belum punya key khusus? Jalankan di VPS:{" "}
                          <code className="px-1.5 py-0.5 rounded bg-muted font-mono text-[10px] text-foreground">
                            ssh-keygen -t ed25519 -f ~/.ssh/sacms_key -N &quot;&quot; &amp;&amp; cat ~/.ssh/sacms_key.pub &gt;&gt; ~/.ssh/authorized_keys &amp;&amp; cat ~/.ssh/sacms_key
                          </code>
                        </p>
                      </div>

                      <TestResultBadge result={sshTestResult} />

                      <div className="flex justify-end gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleTestSsh}
                          disabled={testingSsh || connectingServer || !sshHost.trim() || !sshPrivateKey.trim() || !eligible}
                        >
                          {testingSsh ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5 mr-1.5" />}
                          Tes Koneksi SSH
                        </Button>
                        <Button
                          size="sm"
                          onClick={handleConnectServer}
                          disabled={connectingServer || testingSsh || !sshHost.trim() || !sshPrivateKey.trim() || !eligible}
                        >
                          {connectingServer ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}
                          Pasang Server VPS
                        </Button>
                      </div>
                    </div>
                  ) : (
                    /* SERVER CONNECTED - SHOW SPECS & PROVISIONING ACTION */
                    <div className="space-y-4">
                      {/* Specs card */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl border border-border/80 bg-muted/20">
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Host Server</span>
                          <p className="text-xs font-mono font-bold text-foreground truncate">{server.host}:{server.sshPort}</p>
                          <span className="text-[10px] text-muted-foreground">User: {server.sshUser}</span>
                        </div>
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Sistem Operasi</span>
                          <p className="text-xs font-semibold text-foreground truncate">{server.osInfo || "Linux OS"}</p>
                          <span className="text-[10px] text-muted-foreground">Docker Ready</span>
                        </div>
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Spesifikasi</span>
                          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                            <span>{server.cpuCores ? `${server.cpuCores} Core` : "-"}</span>
                            <span>•</span>
                            <span>{server.ramTotalMb ? `${Math.round(server.ramTotalMb / 1024)} GB RAM` : "-"}</span>
                          </div>
                          <span className="text-[10px] text-muted-foreground">{server.diskTotalGb ? `${server.diskTotalGb} GB Disk` : "-"}</span>
                        </div>
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">Terakhir Di-provision</span>
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Clock className="h-3 w-3 text-muted-foreground" />
                            <span>
                              {server.lastProvisionAt ? new Date(server.lastProvisionAt).toLocaleDateString("id-ID") : "Belum pernah"}
                            </span>
                          </div>
                          <span className="text-[10px] text-muted-foreground">
                            {server.status === "READY" ? "Status: Aktif & Sinkron" : "Perlu Provisioning"}
                          </span>
                        </div>
                      </div>

                      {/* PRIMARY ACTION: PROVISIONING BUTTON */}
                      <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                            <Zap className="h-4 w-4 text-primary fill-primary/20" />
                            Provisioning Database &amp; Storage Otomatis
                          </h4>
                          <p className="text-xs text-muted-foreground max-w-xl">
                            Eksekusi script otomatisasi via SSH untuk menginstal Docker, PostgreSQL 17, dan MinIO S3 di server client Anda, lalu sambungkan konfigurasi secara instan.
                          </p>
                        </div>
                        <Button
                          size="default"
                          onClick={executeProvisioning}
                          disabled={provisioning || !eligible}
                          className="shrink-0 bg-primary text-primary-foreground font-bold shadow-md shadow-primary/20 hover:shadow-lg transition-all"
                        >
                          {provisioning ? (
                            <>
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                              Sedang Menginstal...
                            </>
                          ) : (
                            <>
                              <Zap className="h-4 w-4 mr-2" />
                              Mulai Provisioning
                            </>
                          )}
                        </Button>
                      </div>

                      <TestResultBadge result={provisionResult} />

                      {/* TERMINAL LOGS DISPLAY DIRECTLY BELOW BUTTON */}
                      {(provisioning || provisionLogs) && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <Label className="text-xs font-bold flex items-center gap-1.5 text-muted-foreground">
                              <Terminal className="h-3.5 w-3.5" />
                              Terminal Log Instalasi
                            </Label>
                            {provisioning && (
                              <span className="text-[11px] text-sky-500 font-mono animate-pulse flex items-center gap-1">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Eksekusi script berjalan...
                              </span>
                            )}
                          </div>
                          <div className="p-3.5 rounded-xl bg-muted text-foreground font-mono text-[11px] max-h-64 overflow-y-auto whitespace-pre-wrap leading-relaxed border border-border shadow-inner">
                            {provisionLogs}
                          </div>
                        </div>
                      )}

                      <div className="flex justify-end gap-2 pt-1 border-t border-border/50">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDisconnectModalOpen(true)}
                          disabled={disconnectingServer || provisioning}
                          className="text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          {disconnectingServer ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5 mr-1.5" />}
                          Putuskan Server VPS
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* CARD 2: POSTGRESQL CONNECTION STRING */}
              <Card className="rounded-2xl border-border/80 shadow-xs">
                <CardHeader>
                  <CardTitle className="text-base font-bold">Database PostgreSQL Sendiri (BYODB)</CardTitle>
                  <CardDescription className="text-xs">
                    Semua workspace yang Anda miliki akan memakai database ini sebagai pengganti pool bersama SaCMS. Nilai ini terisi otomatis setelah provisioning selesai.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold">URL Database PostgreSQL</Label>
                      {dbUrl === MASK && (
                        <Badge variant="outline" className="text-[10px] border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          <Lock className="h-2.5 w-2.5 mr-1" />
                          Terenkripsi &amp; Terpasang
                        </Badge>
                      )}
                    </div>
                    <Input
                      type="password"
                      autoComplete="off"
                      placeholder="postgresql://user:password@host:5432/dbname"
                      value={dbUrl}
                      onChange={(e) => {
                        setDbUrl(e.target.value)
                        setDbTestResult({ status: "idle" })
                      }}
                      className="font-mono text-xs"
                      disabled={savingDb || testingDb}
                    />
                  </div>

                  <TestResultBadge result={dbTestResult} />

                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setConfirmDeleteTarget("database")} disabled={savingDb || dbUrl === ""}>
                      <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                      Hapus
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleTestDb}
                      disabled={testingDb || !dbUrl.trim() || !eligible}
                    >
                      {testingDb ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5 mr-1.5" />}
                      Tes Koneksi
                    </Button>
                    <Button size="sm" onClick={handleSaveDb} disabled={savingDb || dbUrl === MASK || !eligible}>
                      {savingDb ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
                      Simpan
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Tab: Storage */}
            <div hidden={tab !== "storage"} className="space-y-6">
              <Card className="rounded-2xl border-border/80 shadow-xs">
                <CardHeader>
                  <CardTitle className="text-base font-bold">Storage MinIO Sendiri (BYOS)</CardTitle>
                  <CardDescription className="text-xs">
                    Semua workspace yang Anda miliki akan memakai storage ini sebagai pengganti pool bersama SaCMS. Konfigurasi ini terisi otomatis saat Anda melakukan provisioning server VPS di tab Database.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5 col-span-2">
                      <Label className="text-xs font-bold">Endpoint MinIO</Label>
                      <Input
                        placeholder="http://123.45.67.89:9000 atau https://minio.domain-anda.com"
                        value={endpoint}
                        onChange={(e) => {
                          setEndpoint(e.target.value)
                          setStorageTestResult({ status: "idle" })
                        }}
                        className="text-xs font-mono"
                        disabled={savingStorage || testingStorage}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">Access Key</Label>
                      <Input
                        value={accessKey}
                        onChange={(e) => setAccessKey(e.target.value)}
                        className="text-xs font-mono"
                        disabled={savingStorage || testingStorage}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">Secret Key</Label>
                      <Input
                        type="password"
                        value={secretKey}
                        onChange={(e) => setSecretKey(e.target.value)}
                        className="text-xs font-mono"
                        disabled={savingStorage || testingStorage}
                      />
                    </div>
                    <div className="space-y-1.5 col-span-2">
                      <Label className="text-xs font-bold">Nama Bucket</Label>
                      <Input
                        value={bucket}
                        onChange={(e) => setBucket(e.target.value)}
                        className="text-xs font-mono"
                        disabled={savingStorage || testingStorage}
                      />
                    </div>
                  </div>

                  <TestResultBadge result={storageTestResult} />

                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setConfirmDeleteTarget("storage")} disabled={savingStorage || !endpoint}>
                      <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                      Hapus
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleTestStorage} disabled={testingStorage || !eligible}>
                      {testingStorage ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5 mr-1.5" />}
                      Tes Koneksi
                    </Button>
                    <Button size="sm" onClick={handleSaveStorage} disabled={savingStorage || !eligible}>
                      {savingStorage ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
                      Simpan
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card className="rounded-2xl border-border/80 shadow-xs">
                <CardContent className="pt-5">
                  <StorageAllocationSection />
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>

      {/* Modal Konfirmasi Putuskan Server VPS */}
      <ConfirmDialog
        open={disconnectModalOpen}
        onOpenChange={setDisconnectModalOpen}
        title="Putuskan Server VPS?"
        description="Koneksi SSH dan data server VPS ini akan dihapus dari SaCMS. Konfigurasi Database/Storage yang sudah tersimpan tidak akan ikut terhapus."
        confirmLabel="Ya, Putuskan Server"
        cancelLabel="Batal"
        variant="destructive"
        onConfirm={executeDisconnectServer}
      />

      {/* Modal Konfirmasi Hapus Konfigurasi BYODB / BYOS */}
      <ConfirmDialog
        open={confirmDeleteTarget !== null}
        onOpenChange={(open) => { if (!open) setConfirmDeleteTarget(null) }}
        title={confirmDeleteTarget === "database" ? "Hapus Database Sendiri (BYODB)?" : "Hapus Storage Sendiri (BYOS)?"}
        description={
          confirmDeleteTarget === "database"
            ? "Seluruh workspace yang memakai database akun Anda akan kembali ke pool SaCMS. Data di server eksternal tidak dihapus, tetapi tidak akan dibaca lagi."
            : "Seluruh workspace yang memakai storage akun Anda akan kembali ke storage default SaCMS."
        }
        confirmLabel="Ya, Hapus Konfigurasi"
        cancelLabel="Batal"
        variant="destructive"
        onConfirm={async () => {
          const target = confirmDeleteTarget
          setConfirmDeleteTarget(null)
          if (target === "database") await saveDatabaseUrl(null)
          else if (target === "storage") await saveStorageConfig(null)
        }}
      />
    </div>
  )
}

export default function AccountInfrastructurePage() {
  return (
    <Suspense
      fallback={
        <div className="p-4 md:p-6 lg:p-8 w-full max-w-5xl mx-auto space-y-6">
          <Skeleton className="h-10 w-full max-w-md rounded-xl" />
          <Skeleton className="h-56 w-full rounded-2xl" />
        </div>
      }
    >
      <InfrastructureShell />
    </Suspense>
  )
}
