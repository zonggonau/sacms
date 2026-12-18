"use client"

import { useEffect, useState } from "react"
import { AlertTriangle, Bot, Check, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { toast } from "sonner"

interface PendingRequest {
  id: string
  reason: string
  createdAt: string
  problem: string | null
  lines: { text: string; risky: boolean }[]
}

/** Changes an AI agent proposed over MCP. Shows nothing when none are waiting. */
export function PendingMemberChanges({ tenantSlug }: { tenantSlug: string }) {
  const [requests, setRequests] = useState<PendingRequest[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetch(`/api/tenant/${tenantSlug}/member-changes`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.requests)) setRequests(data.requests)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [tenantSlug])

  const decide = async (id: string, decision: "approve" | "reject") => {
    setBusy(`${id}:${decision}`)
    try {
      const res = await fetch(`/api/tenant/${tenantSlug}/member-changes/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Gagal memproses pengajuan")
      if (decision === "approve") {
        // The page's forms hold their own copies of fields and permissions.
        window.location.reload()
        return
      }
      setRequests((prev) => prev.filter((r) => r.id !== id))
      toast.success("Pengajuan ditolak")
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Gagal memproses pengajuan")
    }
    setBusy(null)
  }

  return requests.map((request) => (
    <Card key={request.id} className="border-amber-500/40 bg-amber-500/5">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Bot className="h-4 w-4 text-amber-600 dark:text-amber-400" /> Pengajuan perubahan dari AI
        </CardTitle>
        <CardDescription>
          Belum berlaku sampai Anda setujui. Alasan AI: &ldquo;{request.reason}&rdquo;
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="space-y-1.5 text-sm">
          {request.lines.map((line) => (
            <li key={line.text} className="flex items-start gap-2">
              {line.risky ? (
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Memperluas akses" />
              ) : (
                <span className="h-1.5 w-1.5 mx-[5px] mt-2 shrink-0 rounded-full bg-muted-foreground/50" aria-hidden />
              )}
              <span className="break-words min-w-0">{line.text}</span>
            </li>
          ))}
          {request.lines.length === 0 && <li className="text-muted-foreground">Tidak ada lagi yang berubah.</li>}
        </ul>
        {request.lines.some((line) => line.risky) && (
          <p className="text-xs text-amber-700 dark:text-amber-400">Baris bertanda peringatan memperluas akses. Pastikan memang Anda inginkan.</p>
        )}
        {request.problem && <p className="text-xs text-destructive">Tidak bisa diterapkan: {request.problem}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => decide(request.id, "reject")} className="gap-1.5">
            {busy === `${request.id}:reject` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />} Tolak
          </Button>
          <Button type="button" size="sm" disabled={busy !== null || !!request.problem} onClick={() => decide(request.id, "approve")} className="gap-1.5">
            {busy === `${request.id}:approve` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Setujui
          </Button>
        </div>
      </CardContent>
    </Card>
  ))
}
