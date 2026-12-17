"use client"

import { useState, useEffect, useCallback } from "react"
import {
  History,
  CheckCircle2,
  XCircle,
  Loader2,
  ChevronRight,
  Terminal,
  ExternalLink,
  AlertCircle,
  RefreshCw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { JsonViewer } from "@/components/ui/json-viewer"

interface WebhookLog {
  id: string
  event: string
  payload: unknown
  response: unknown
  statusCode: number | null
  success: boolean
  duration: number | null
  error: string | null
  createdAt: string
}

interface WebhookLogsDialogProps {
  tenantSlug: string
  webhookId: string
  webhookName: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function WebhookLogsDialog({
  tenantSlug,
  webhookId,
  webhookName,
  open,
  onOpenChange,
}: WebhookLogsDialogProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [logs, setLogs] = useState<WebhookLog[]>([])
  const [selectedLog, setSelectedLog] = useState<WebhookLog | null>(null)

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/tenant/${encodeURIComponent(tenantSlug)}/webhooks/${encodeURIComponent(webhookId)}/logs`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || "Gagal memuat riwayat webhook")
      }
      setLogs(Array.isArray(data.logs) ? data.logs : [])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gagal memuat riwayat webhook")
    } finally {
      setLoading(false)
    }
  }, [tenantSlug, webhookId])

  useEffect(() => {
    if (open) {
      fetchLogs()
      setSelectedLog(null)
    }
  }, [open, fetchLogs])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[900px] p-0 overflow-hidden border-border/80 shadow-2xl rounded-2xl h-[85vh] max-h-[85vh] flex flex-col bg-card">
        <DialogHeader className="bg-muted/30 px-6 py-4 pr-14 border-b border-border/60 shrink-0 text-left">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl border border-primary/20 bg-primary/10 flex items-center justify-center text-primary shrink-0">
                <History className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                  Riwayat Pengiriman Webhook
                </DialogTitle>
                <DialogDescription className="text-muted-foreground font-medium text-xs truncate">
                  Percobaan pengiriman terbaru untuk <span className="text-primary font-semibold">&ldquo;{webhookName}&rdquo;</span>
                </DialogDescription>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchLogs}
              disabled={loading}
              className="rounded-xl h-8 text-xs shrink-0 gap-1.5"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              Muat Ulang
            </Button>
          </div>
        </DialogHeader>

        <div className="flex-1 flex flex-col md:flex-row overflow-hidden bg-card min-h-0">
          {/* List Section */}
          <div className="w-full md:w-1/3 max-h-56 md:max-h-none border-b md:border-b-0 md:border-r border-border flex flex-col overflow-hidden shrink-0">
            <ScrollArea className="flex-1">
              {loading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  <p className="text-xs font-semibold text-muted-foreground">Memuat log pengiriman...</p>
                </div>
              ) : error ? (
                <div className="p-6 text-center space-y-2.5">
                  <AlertCircle className="h-8 w-8 mx-auto text-destructive" />
                  <p className="text-xs font-medium text-destructive">{error}</p>
                  <Button type="button" variant="outline" size="sm" onClick={fetchLogs} className="rounded-xl h-8 text-xs">
                    Coba Lagi
                  </Button>
                </div>
              ) : logs.length === 0 ? (
                <div className="text-center py-16 px-4 text-muted-foreground">
                  <AlertCircle className="h-9 w-9 mx-auto mb-2 opacity-40" />
                  <p className="text-xs font-semibold text-foreground">Belum ada log pengiriman</p>
                  <p className="text-[11px] text-muted-foreground mt-1">Riwayat akan muncul saat webhook terpicu.</p>
                </div>
              ) : (
                <div className="divide-y divide-border/70">
                  {logs.map((log) => (
                    <button
                      key={log.id}
                      type="button"
                      onClick={() => setSelectedLog(log)}
                      className={cn(
                        "w-full text-left p-3.5 hover:bg-muted/50 transition-colors flex items-center gap-3 group focus-visible:outline-none focus-visible:bg-muted/70",
                        selectedLog?.id === log.id && "bg-muted"
                      )}
                    >
                      <span
                        className={cn(
                          "w-2.5 h-2.5 rounded-full shrink-0",
                          log.success ? "bg-emerald-500" : "bg-destructive"
                        )}
                        aria-hidden="true"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-foreground truncate">{log.event}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {new Date(log.createdAt).toLocaleString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </p>
                      </div>
                      <ChevronRight
                        className={cn(
                          "h-4 w-4 text-muted-foreground opacity-50 group-hover:opacity-100 transition-all shrink-0",
                          selectedLog?.id === log.id && "opacity-100 translate-x-0.5 text-primary"
                        )}
                      />
                    </button>
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>

          {/* Detail Section */}
          <div className="flex-1 bg-muted/5 overflow-hidden flex flex-col min-h-0">
            {selectedLog ? (
              <ScrollArea className="flex-1 p-5 sm:p-6">
                <div className="space-y-5">
                  {/* Status Card */}
                  <div
                    className={cn(
                      "p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3",
                      selectedLog.success
                        ? "bg-emerald-500/10 border-emerald-500/25"
                        : "bg-destructive/10 border-destructive/25"
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {selectedLog.success ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="h-5 w-5 text-destructive shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground">
                          {selectedLog.success ? "Pengiriman Berhasil" : "Pengiriman Gagal"}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Kode Status: {selectedLog.statusCode ?? "N/A"} • Durasi: {selectedLog.duration ?? 0}ms
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={selectedLog.success ? "default" : "destructive"}
                      className={cn(
                        "font-bold text-[11px] rounded-lg shadow-none",
                        selectedLog.success
                          ? "bg-emerald-600 hover:bg-emerald-600 text-white"
                          : "bg-destructive hover:bg-destructive text-destructive-foreground"
                      )}
                    >
                      {selectedLog.statusCode ?? "ERROR"}
                    </Badge>
                  </div>

                  {selectedLog.error && (
                    <div className="p-4 rounded-xl bg-destructive/10 text-destructive border border-destructive/30 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span className="text-[11px] font-bold uppercase tracking-wider">Detail Error</span>
                      </div>
                      <p className="text-xs font-mono break-words">{selectedLog.error}</p>
                    </div>
                  )}

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-muted-foreground pl-1">
                        <Terminal className="h-3.5 w-3.5" />
                        <span className="text-[11px] font-bold uppercase tracking-wider">Payload Permintaan</span>
                      </div>
                      <div className="rounded-xl border border-border bg-card p-4 overflow-x-auto">
                        <JsonViewer
                          data={(() => {
                            if (typeof selectedLog.payload !== "string") return selectedLog.payload
                            try {
                              return JSON.parse(selectedLog.payload)
                            } catch {
                              return { raw: selectedLog.payload }
                            }
                          })()}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-muted-foreground pl-1">
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span className="text-[11px] font-bold uppercase tracking-wider">Respons Server</span>
                      </div>
                      <div className="rounded-xl border border-border bg-card p-4 overflow-x-auto">
                        {selectedLog.response !== null && selectedLog.response !== undefined && selectedLog.response !== "" ? (
                          <pre className="text-xs font-mono break-all text-foreground whitespace-pre-wrap">
                            {typeof selectedLog.response === "string"
                              ? selectedLog.response
                              : JSON.stringify(selectedLog.response, null, 2)}
                          </pre>
                        ) : (
                          <p className="text-xs italic text-muted-foreground">Tidak ada isi respons</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </ScrollArea>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-muted-foreground">
                <Terminal className="h-12 w-12 mb-3 opacity-25" />
                <p className="text-xs font-semibold">Pilih salah satu log untuk melihat detail</p>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
