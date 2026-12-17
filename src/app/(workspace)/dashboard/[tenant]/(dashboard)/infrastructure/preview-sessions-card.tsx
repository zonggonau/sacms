"use client"

import { useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  ExternalLink,
  Sparkles,
  Clock,
  AlertTriangle,
  Play,
  Square,
  Terminal,
  Loader2,
  RefreshCw,
  Plus,
} from "lucide-react"
import { toast } from "sonner"

export type PreviewEntry = {
  label: string
  websiteTemplateId: string | null
  demoUrl: string | null
  session: {
    status: string
    previewUrl: string | null
    accessUrl: string | null
    revision?: number
    hasUnsavedChanges?: boolean
    expiresAt?: string | null
    sourceVersion?: string | null
  }
}

interface PreviewSessionsCardProps {
  previews: PreviewEntry[]
  tenantSlug?: string
  sourceRevision?: string | null
  isDemoWorkspace?: boolean
  onPreviewsUpdated?: (next: PreviewEntry[]) => void
}

type BusyKind = "start" | "extend" | "stop" | "logs"

function formatRemaining(expiresAt: string | null | undefined, nowMs: number): string | null {
  if (!expiresAt) return null
  const end = new Date(expiresAt)
  if (Number.isNaN(end.getTime())) return null
  const diffMin = Math.max(0, Math.ceil((end.getTime() - nowMs) / 60_000))
  const clock = end.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
  return diffMin > 0 ? `s/d ${clock} (${diffMin} mnt)` : `s/d ${clock}`
}

export function PreviewSessionsCard({
  tenantSlug,
  previews: propPreviews,
  sourceRevision = null,
  isDemoWorkspace = false,
  onPreviewsUpdated,
}: PreviewSessionsCardProps) {
  const [localPreviews, setLocalPreviews] = useState<PreviewEntry[]>(propPreviews)
  useEffect(() => {
    setLocalPreviews(propPreviews)
  }, [propPreviews])
  const previews = onPreviewsUpdated ? propPreviews : localPreviews
  const updatePreviews = (next: PreviewEntry[]) => {
    if (onPreviewsUpdated) onPreviewsUpdated(next)
    else setLocalPreviews(next)
  }
  const canControl = Boolean(tenantSlug)

  const [busyMap, setBusyMap] = useState<Record<string, BusyKind | null>>({})
  const [nowMs, setNowMs] = useState(() => Date.now())

  // Preview logs modal state
  const [logsTarget, setLogsTarget] = useState<{ label: string; websiteTemplateId: string | null } | null>(null)
  const [logsLoading, setLogsLoading] = useState(false)
  const [logsTab, setLogsTab] = useState<"dev" | "install">("dev")
  const [logsData, setLogsData] = useState<{
    revision: number
    devServer: string
    devServerTruncated: boolean
    install: string
  } | null>(null)

  // Confirm stop when unsaved edits exist
  const [confirmDiscardTarget, setConfirmDiscardTarget] = useState<{
    key: string
    label: string
    websiteTemplateId: string | null
  } | null>(null)

  const hasReadySession = previews.some((p) => p.session.status === "ready")
  useEffect(() => {
    if (!hasReadySession) return
    const timer = setInterval(() => setNowMs(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [hasReadySession])

  const shouldShow =
    previews.length > 0 &&
    (isDemoWorkspace ||
      Boolean(sourceRevision) ||
      previews.some((p) => p.session.status !== "inactive" || Boolean(p.demoUrl)))

  if (!shouldShow) return null

  const entryKeyOf = (p: PreviewEntry) => p.websiteTemplateId || "workspace"

  const runPreviewAction = async (
    key: string,
    kind: BusyKind,
    payload: Record<string, unknown>,
    opts: { loadingToast?: string; successToast?: string },
  ) => {
    setBusyMap((prev) => ({ ...prev, [key]: kind }))
    const toastId = opts.loadingToast ? toast.loading(opts.loadingToast) : undefined
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        toast.error(data.error || "Gagal memproses aksi Live Preview.", toastId ? { id: toastId } : undefined)
        return null
      }
      if (Array.isArray(data.previews)) {
        updatePreviews(data.previews)
      }
      if (opts.successToast) {
        toast.success(opts.successToast, toastId ? { id: toastId } : undefined)
      } else if (toastId) {
        toast.dismiss(toastId)
      }
      return data
    } catch {
      toast.error("Terjadi kesalahan koneksi saat menghubungi server preview.", toastId ? { id: toastId } : undefined)
      return null
    } finally {
      setBusyMap((prev) => ({ ...prev, [key]: null }))
    }
  }

  const handleStart = async (entry: PreviewEntry) => {
    const key = entryKeyOf(entry)
    const isResume = entry.session.status === "expired" && entry.session.hasUnsavedChanges
    await runPreviewAction(
      key,
      "start",
      {
        action: "preview-start",
        websiteTemplateId: entry.websiteTemplateId,
      },
      {
        loadingToast: isResume
          ? `Melanjutkan Sandbox Preview ${entry.label} (~30–60 dtk)...`
          : `Menyiapkan Sandbox Preview ${entry.label} (~30–60 dtk)...`,
        successToast: `Sandbox Preview ${entry.label} siap dibuka!`,
      },
    )
  }

  const handleExtend = async (entry: PreviewEntry) => {
    const key = entryKeyOf(entry)
    await runPreviewAction(
      key,
      "extend",
      {
        action: "preview-extend",
        websiteTemplateId: entry.websiteTemplateId,
      },
      {
        loadingToast: "Memperpanjang masa aktif Sandbox (+30 menit)...",
        successToast: "Masa aktif Sandbox Preview diperpanjang +30 menit.",
      },
    )
  }

  const handleStop = async (entry: PreviewEntry, discardChanges = false) => {
    const key = entryKeyOf(entry)
    if (entry.session.hasUnsavedChanges && !discardChanges) {
      setConfirmDiscardTarget({
        key,
        label: entry.label,
        websiteTemplateId: entry.websiteTemplateId,
      })
      return
    }
    const data = await runPreviewAction(
      key,
      "stop",
      {
        action: "preview-stop",
        websiteTemplateId: entry.websiteTemplateId,
        discardChanges,
      },
      {
        loadingToast: "Menghentikan Sandbox Preview...",
        successToast: "Sandbox Preview dihentikan.",
      },
    )
    if (data?.blockedByUnsavedChanges) {
      setConfirmDiscardTarget({
        key,
        label: entry.label,
        websiteTemplateId: entry.websiteTemplateId,
      })
    }
  }

  const handleConfirmDiscardStop = async () => {
    if (!confirmDiscardTarget) return
    const target = confirmDiscardTarget
    setConfirmDiscardTarget(null)
    await runPreviewAction(
      target.key,
      "stop",
      {
        action: "preview-stop",
        websiteTemplateId: target.websiteTemplateId,
        discardChanges: true,
      },
      {
        loadingToast: "Menghentikan Sandbox & membuang perubahan belum disimpan...",
        successToast: "Sandbox Preview dihentikan.",
      },
    )
  }

  const loadPreviewLogs = async (label: string, websiteTemplateId: string | null) => {
    setLogsTarget({ label, websiteTemplateId })
    setLogsLoading(true)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/ai-builder/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview-logs",
          websiteTemplateId,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.success) {
        setLogsData({
          revision: data.revision ?? 0,
          devServer: data.devServer || "",
          devServerTruncated: Boolean(data.devServerTruncated),
          install: data.install || "",
        })
      } else {
        toast.error(data.error || "Gagal memuat log Sandbox Preview.")
      }
    } catch {
      toast.error("Terjadi kesalahan koneksi saat memuat log preview.")
    } finally {
      setLogsLoading(false)
    }
  }

  const readyCount = previews.filter((p) => p.session.status === "ready").length

  return (
    <>
      <Card className="rounded-2xl border border-primary/25 bg-primary/5 shadow-xs overflow-hidden">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>Live Sandbox Preview</span>
              {readyCount > 0 ? (
                <Badge
                  variant="outline"
                  className="text-[10px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                >
                  {readyCount} Aktif
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px] text-muted-foreground border-border/80">
                  On-Demand
                </Badge>
              )}
            </div>
            <span className="text-[11px] text-muted-foreground">
              Jalankan, perpanjang, atau hentikan Sandbox Preview langsung tanpa harus lewat MCP
            </span>
          </div>

          <div className="space-y-2.5">
            {previews.map((entry) => {
              const key = entryKeyOf(entry)
              const busy = busyMap[key] ?? null
              const status = entry.session.status
              const isStarting = status === "starting" || busy === "start"
              const isReady = status === "ready" && Boolean(entry.session.accessUrl)
              const isExpired = status === "expired"
              const remainingLabel = isReady ? formatRemaining(entry.session.expiresAt, nowMs) : null
              const canStart = isDemoWorkspace || Boolean(sourceRevision) || Boolean(entry.session.hasUnsavedChanges) || isExpired

              return (
                <div key={key} className="space-y-2">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3 rounded-xl bg-background/95 border border-border/70 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-foreground">Sandbox Preview · {entry.label}</span>

                        {isReady && (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                          >
                            Live Sandbox{entry.session.revision ? ` · Rev #${entry.session.revision}` : ""}
                          </Badge>
                        )}

                        {isStarting && (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-primary/10 text-primary border-primary/30 inline-flex items-center gap-1"
                          >
                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            Menyiapkan Sandbox...
                          </Badge>
                        )}

                        {!isStarting && isExpired && (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30"
                          >
                            Sesi Berakhir
                          </Badge>
                        )}

                        {!isStarting && !isReady && !isExpired && (
                          <Badge variant="outline" className="text-[10px] text-muted-foreground border-border/80">
                            Siap Dijalankan
                          </Badge>
                        )}

                        {entry.session.hasUnsavedChanges && (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 inline-flex items-center gap-1"
                          >
                            <AlertTriangle className="h-2.5 w-2.5" /> Belum Disimpan
                          </Badge>
                        )}

                        {remainingLabel && (
                          <span className="text-[10px] text-muted-foreground inline-flex items-center gap-1 font-mono">
                            <Clock className="h-2.5 w-2.5" /> {remainingLabel}
                          </span>
                        )}
                      </div>

                      {isReady ? (
                        <p className="font-mono text-[11px] text-muted-foreground truncate">
                          {entry.session.previewUrl || entry.session.accessUrl}
                        </p>
                      ) : isStarting ? (
                        <p className="text-[11px] text-muted-foreground">
                          Menginstal dependensi &amp; menyalakan Next.js dev server (~30–60 detik). Status diperbarui otomatis.
                        </p>
                      ) : isExpired ? (
                        <p className="text-[11px] text-muted-foreground">
                          {entry.session.hasUnsavedChanges
                            ? "Sesi sebelumnya berakhir, tetapi perubahan belum tersimpan masih aman — klik Lanjutkan Preview untuk membukanya kembali."
                            : "Sesi preview 30 menit sebelumnya sudah berakhir. Klik tombol di samping untuk menyalakan ulang."}
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          {sourceRevision
                            ? `Menjalankan preview langsung dari revisi source tersimpan (${sourceRevision.slice(0, 12)}) dengan konten CMS terbaru.`
                            : "Menjalankan preview template katalog di Sandbox terisolasi."}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {isReady && entry.session.accessUrl ? (
                        <>
                          <Button
                            asChild
                            size="sm"
                            className="h-8 rounded-lg px-3 text-xs font-bold bg-primary text-primary-foreground shadow-xs"
                          >
                            <a href={entry.session.accessUrl} target="_blank" rel="noopener noreferrer">
                              Buka Preview <ExternalLink className="h-3 w-3 ml-1.5" />
                            </a>
                          </Button>
                          {canControl && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy !== null}
                                onClick={() => handleExtend(entry)}
                                title="Perpanjang masa aktif Sandbox +30 menit"
                                className="h-8 rounded-lg px-2.5 text-xs font-semibold cursor-pointer"
                              >
                                {busy === "extend" ? (
                                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                ) : (
                                  <Plus className="h-3 w-3 mr-1" />
                                )}
                                30 Mnt
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy !== null}
                                onClick={() => loadPreviewLogs(entry.label, entry.websiteTemplateId)}
                                title="Lihat dev-server & install logs Sandbox"
                                className="h-8 rounded-lg px-2.5 text-xs font-semibold cursor-pointer"
                              >
                                <Terminal className="h-3 w-3 mr-1" />
                                Logs
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy !== null}
                                onClick={() => handleStop(entry)}
                                title="Hentikan sesi Sandbox Preview"
                                className="h-8 rounded-lg px-2.5 text-xs font-semibold border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                              >
                                {busy === "stop" ? (
                                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                ) : (
                                  <Square className="h-3 w-3 mr-1 fill-current" />
                                )}
                                Stop
                              </Button>
                            </>
                          )}
                        </>
                      ) : canControl ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isStarting || busy !== null || !canStart}
                          onClick={() => handleStart(entry)}
                          className="h-8 rounded-lg px-3.5 text-xs font-bold bg-primary text-primary-foreground shadow-xs cursor-pointer"
                        >
                          {isStarting ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                              Menyiapkan...
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5 mr-1.5 fill-current" />
                              {isExpired && entry.session.hasUnsavedChanges
                                ? "Lanjutkan Preview"
                                : isExpired
                                  ? "Jalankan Ulang Preview"
                                  : "Jalankan Preview"}
                            </>
                          )}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {entry.demoUrl && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-background/80 border border-border/60 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <span className="font-semibold text-foreground">Demo Katalog · {entry.label}</span>
                        <p className="font-mono text-[11px] text-muted-foreground truncate">{entry.demoUrl}</p>
                      </div>
                      <a
                        href={entry.demoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline shrink-0"
                      >
                        Buka Demo <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* PREVIEW LOGS DIALOG */}
      <Dialog open={logsTarget !== null} onOpenChange={(open) => { if (!open) setLogsTarget(null) }}>
        <DialogContent className="rounded-2xl sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" />
              Sandbox Preview Logs
              {logsData && (
                <Badge variant="outline" className="font-mono text-[10px] ml-1">
                  Rev #{logsData.revision}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Output real-time dari server preview Next.js &amp; instalasi dependensi untuk {logsTarget?.label}.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={logsTab === "dev" ? "default" : "outline"}
              onClick={() => setLogsTab("dev")}
              className="h-7 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Dev Server
            </Button>
            <Button
              type="button"
              size="sm"
              variant={logsTab === "install" ? "default" : "outline"}
              onClick={() => setLogsTab("install")}
              className="h-7 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Install Log
            </Button>
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-3 max-h-[380px] overflow-y-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
            {logsLoading ? (
              <div className="flex items-center gap-2 text-muted-foreground py-8 justify-center">
                <Loader2 className="h-4 w-4 animate-spin" /> Memuat preview logs...
              </div>
            ) : logsTab === "dev" ? (
              logsData?.devServer ? (
                logsData.devServer
              ) : (
                <p className="text-muted-foreground text-center py-8">Belum ada output dev server.</p>
              )
            ) : logsData?.install ? (
              logsData.install
            ) : (
              <p className="text-muted-foreground text-center py-8">Belum ada output instalasi dependensi.</p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={logsLoading || !logsTarget}
              onClick={() => logsTarget && loadPreviewLogs(logsTarget.label, logsTarget.websiteTemplateId)}
              className="rounded-xl text-xs cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${logsLoading ? "animate-spin" : ""}`} /> Refresh Logs
            </Button>
            <Button type="button" size="sm" onClick={() => setLogsTarget(null)} className="rounded-xl text-xs font-bold cursor-pointer">
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRM STOP WITH UNSAVED CHANGES */}
      <Dialog open={confirmDiscardTarget !== null} onOpenChange={(open) => { if (!open) setConfirmDiscardTarget(null) }}>
        <DialogContent className="rounded-2xl border border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" /> Perubahan Belum Disimpan
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Sesi Sandbox <strong className="text-foreground">{confirmDiscardTarget?.label}</strong> masih memiliki perubahan kode dari MCP yang belum disimpan (<code className="font-mono">save_preview_changes</code>). Menghentikan sesi sekarang akan membuang perubahan tersebut secara permanen.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDiscardTarget(null)}
              className="rounded-xl text-xs cursor-pointer"
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmDiscardStop}
              className="rounded-xl text-xs font-bold cursor-pointer"
            >
              Ya, Hentikan &amp; Buang Perubahan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
