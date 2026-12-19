"use client"

import { Suspense, useState } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { Loader2, CheckCircle2, Eye, EyeOff, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Logo } from "@/components/ui/logo"
import { toast } from "sonner"

/**
 * Minimal SaCMS-hosted fallback for the member password-reset link.
 *
 * Headless tenants normally set `memberPasswordResetRedirect` to their own
 * frontend. This page only runs when that isn't configured: it POSTs the
 * `?code=` plus the new password to the tenant's member API.
 */
function ResetInner() {
  const params = useParams<{ tenant: string }>()
  const search = useSearchParams()
  const code = search.get("code")
  const tenant = params?.tenant

  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (!code || !tenant) {
      const msg = "Tautan ini tidak memiliki kode reset."
      setFormError(msg)
      toast.error(msg)
      return
    }
    if (password.length < 8) {
      const msg = "Kata sandi minimal 8 karakter."
      setFormError(msg)
      toast.error(msg)
      return
    }
    if (password !== confirm) {
      const msg = "Kata sandi tidak cocok."
      setFormError(msg)
      toast.error(msg)
      return
    }
    setLoading(true)
    try {
      const res = await fetch(`/api/public/${encodeURIComponent(tenant)}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, password, passwordConfirmation: confirm }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setDone(true)
      } else {
        const msg = data.error || "Tautan reset ini tidak valid atau sudah kedaluwarsa."
        setFormError(msg)
        toast.error(msg)
      }
    } catch {
      const msg = "Tidak dapat menghubungi server. Silakan coba lagi."
      setFormError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-2xl border border-border/80 bg-card p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex justify-center">
          <Logo variant="wide" />
        </div>

        {!code || !tenant ? (
          <div className="text-center space-y-3" role="alert">
            <AlertCircle className="mx-auto h-10 w-10 text-destructive" />
            <h1 className="text-lg font-black tracking-tight text-foreground">Tautan reset tidak valid</h1>
            <p className="text-sm text-muted-foreground">
              Kode reset tidak ditemukan pada tautan ini. Silakan minta ulang tautan reset kata sandi dari aplikasi Anda.
            </p>
          </div>
        ) : done ? (
          <div className="text-center space-y-3">
            <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
            <h1 className="text-lg font-black tracking-tight text-foreground">Kata sandi berhasil diperbarui</h1>
            <p className="text-sm text-muted-foreground">
              Kata sandi Anda telah diubah. Anda bisa menutup tab ini dan masuk kembali.
            </p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1 text-center">
              <h1 className="text-lg font-black tracking-tight text-foreground">Pilih kata sandi baru</h1>
              <p className="text-sm text-muted-foreground">Masukkan kata sandi baru minimal 8 karakter untuk akun Anda.</p>
            </div>
            {formError && (
              <div role="alert" className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="password">Kata sandi baru</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  aria-invalid={Boolean(formError)}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md p-0.5"
                  aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm">Konfirmasi kata sandi</Label>
              <Input
                id="confirm"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                aria-invalid={Boolean(confirm && confirm !== password)}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
                minLength={8}
              />
            </div>
            <Button type="submit" className="w-full rounded-xl" disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Perbarui kata sandi
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}

export default function MemberResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <ResetInner />
    </Suspense>
  )
}
