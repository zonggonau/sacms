"use client"

import { useState } from "react"
import Link from "next/link"
import { signOut } from "next-auth/react"
import { Button } from "@/components/ui/button"
import { Logo } from "@/components/ui/logo"
import { Check, Loader2, ShieldCheck, AlertCircle } from "lucide-react"

interface ConsentFormProps {
  clientName: string
  redirectHost: string
  userEmail?: string
  switchAccountHref?: string
  workspaces: { slug: string; name: string }[]
  /** True when the client connected through one workspace's own URL: no choice is offered. */
  locked?: boolean
  request: {
    client_id: string
    redirect_uri: string
    state: string
    code_challenge: string
    code_challenge_method: string
    resource: string
  }
}

const REQUESTED_SCOPES = [
  "Membaca & memodifikasi schema (Content Types, Single Types, Components)",
  "Membaca, membuat & mempublikasikan entri konten serta media",
  "Mengelola preview sandbox & deployment frontend workspace",
]

export function ConsentForm({
  clientName,
  redirectHost,
  userEmail,
  switchAccountHref = "/login",
  workspaces,
  locked = false,
  request,
}: ConsentFormProps) {
  const [tenantSlug, setTenantSlug] = useState(workspaces[0]?.slug ?? "")
  const [busyAction, setBusyAction] = useState<"approve" | "deny" | null>(null)
  const [error, setError] = useState<string | null>(null)

  const busy = busyAction !== null

  const handleSwitchAccount = async () => {
    await signOut({ callbackUrl: switchAccountHref })
  }

  const send = async (decision: "approve" | "deny") => {
    setBusyAction(decision)
    setError(null)
    try {
      const res = await fetch("/api/oauth/grant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...request, tenant_slug: tenantSlug, decision }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.redirect) {
        setError(data.error || "Persetujuan gagal. Coba lagi.")
        setBusyAction(null)
        return
      }
      window.location.assign(data.redirect)
    } catch {
      setError("Jaringan bermasalah. Coba lagi.")
      setBusyAction(null)
    }
  }

  if (workspaces.length === 0) {
    return (
      <div className="max-w-md w-full rounded-2xl border border-border/80 bg-card p-6 sm:p-8 shadow-xs space-y-4">
        <Logo iconSize="sm" variant="wide" useOrange={true} />
        <div className="space-y-1.5">
          <h1 className="text-base font-bold text-foreground">Tidak ada workspace yang bisa disambungkan</h1>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Hanya owner dan admin workspace yang bisa menyambungkan aplikasi. Minta owner workspace menyambungkannya, buat workspace baru, atau masuk dengan akun lain.
          </p>
          {userEmail && (
            <p className="text-[11px] text-muted-foreground pt-1">
              Masuk sebagai <strong className="text-foreground">{userEmail}</strong>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          <Button asChild size="sm" className="rounded-xl text-xs font-bold">
            <Link href="/dashboard">Buka Dashboard</Link>
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={handleSwitchAccount} className="rounded-xl text-xs font-semibold">
            Ganti Akun
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-md w-full rounded-2xl border border-border/80 bg-card p-6 sm:p-8 shadow-xs space-y-5">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-border/60">
        <Logo iconSize="sm" variant="wide" useOrange={true} />
        {userEmail && (
          <div className="text-right min-w-0">
            <p className="text-[11px] font-medium text-muted-foreground truncate max-w-[180px]" title={userEmail}>
              {userEmail}
            </p>
            <button
              type="button"
              onClick={handleSwitchAccount}
              className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
            >
              Ganti akun
            </button>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <h1 className="text-base font-bold text-foreground">
          {locked && workspaces[0]
            ? `Izinkan ${clientName} mengakses workspace ${workspaces[0].name}?`
            : `Izinkan ${clientName} mengakses workspace SaCMS?`}
        </h1>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Akses dapat dicabut kapan saja di <strong>Developer → MCP</strong>. Setelah disetujui, browser akan diarahkan ke{" "}
          <span className="font-mono text-foreground">{redirectHost}</span>.
        </p>
      </div>

      <div className="rounded-xl border border-border/70 bg-muted/25 p-3.5 space-y-2">
        <p className="text-[11px] font-bold text-foreground flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
          Izin yang diminta:
        </p>
        <ul className="space-y-1.5">
          {REQUESTED_SCOPES.map((scope) => (
            <li key={scope} className="flex items-start gap-2 text-[11px] text-muted-foreground leading-snug">
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>{scope}</span>
            </li>
          ))}
        </ul>
      </div>

      {locked && workspaces[0] ? (
        <div className="space-y-1.5">
          <p className="text-xs font-bold text-foreground">Workspace</p>
          <div className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
            <p className="text-xs font-bold text-foreground">{workspaces[0].name}</p>
            <p className="text-[11px] font-mono text-muted-foreground">{workspaces[0].slug}</p>
          </div>
          <p className="text-[11px] text-muted-foreground">Koneksi ini hanya untuk workspace di atas. Tidak bisa dialihkan ke workspace lain.</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <label htmlFor="workspace" className="text-xs font-bold text-foreground">Workspace</label>
          <select
            id="workspace"
            value={tenantSlug}
            onChange={(e) => setTenantSlug(e.target.value)}
            className="w-full h-9 rounded-xl border border-border/80 bg-background px-3 text-xs"
          >
            {workspaces.map((w) => (
              <option key={w.slug} value={w.slug}>{w.name} ({w.slug})</option>
            ))}
          </select>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-start gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex gap-2 justify-end">
        <Button type="button" variant="outline" disabled={busy} onClick={() => send("deny")} className="rounded-xl text-xs font-bold h-9 gap-1.5">
          {busyAction === "deny" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {busyAction === "deny" ? "Menolak…" : "Tolak"}
        </Button>
        <Button type="button" disabled={busy || !tenantSlug} onClick={() => send("approve")} className="rounded-xl text-xs font-bold h-9 gap-1.5">
          {busyAction === "approve" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {busyAction === "approve" ? "Memproses…" : "Izinkan"}
        </Button>
      </div>
    </div>
  )
}
