"use client"

import { useState, Suspense } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Loader2, CheckCircle2, Eye, EyeOff, AlertCircle, Check } from "lucide-react"
import { Logo } from "@/components/ui/logo"
import { useToast } from "@/hooks/use-toast"
import { resetPassword } from "@/actions/auth"

function ResetPasswordForm() {
  const searchParams = useSearchParams()
  const token = searchParams.get("token")
  const { toast } = useToast()

  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formData, setFormData] = useState({
    password: "",
    confirmPassword: "",
  })

  const passwordChecks = {
    minLength: formData.password.length >= 8,
    hasUpper: /[A-Z]/.test(formData.password),
    hasDigit: /\d/.test(formData.password),
    hasSymbol: /[!@#$%^&*(),.?":{}|<>_\-+=[\]\\/`~;']/.test(formData.password),
  }
  const strength =
    (passwordChecks.minLength ? 1 : 0) +
    (passwordChecks.hasUpper ? 1 : 0) +
    (passwordChecks.hasDigit ? 1 : 0) +
    (passwordChecks.hasSymbol ? 1 : 0)
  const isPasswordValid = passwordChecks.minLength && strength >= 3
  const strengthLabels = ["Sangat Lemah", "Lemah", "Sedang", "Kuat", "Sangat Kuat"]
  const strengthColors = ["bg-red-500", "bg-red-500", "bg-amber-500", "bg-emerald-500", "bg-emerald-600"]

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (!token) {
      const msg = "Token reset kata sandi tidak ditemukan."
      setFormError(msg)
      toast({ title: "Perhatian", description: msg, variant: "destructive" })
      return
    }

    if (formData.password !== formData.confirmPassword) {
      const msg = "Konfirmasi kata sandi tidak cocok."
      setFormError(msg)
      toast({ title: "Perhatian", description: msg, variant: "destructive" })
      return
    }

    if (!isPasswordValid) {
      const msg = "Kata sandi wajib minimal 8 karakter dan memenuhi minimal 3 kriteria kekuatan (huruf besar, angka, simbol)."
      setFormError(msg)
      toast({ title: "Perhatian", description: msg, variant: "destructive" })
      return
    }

    setLoading(true)

    try {
      const response = await resetPassword({
        token,
        password: formData.password,
      })

      if (response.error) {
        throw new Error(response.error)
      }

      setIsSuccess(true)
      toast({
        title: "Berhasil",
        description: response.message || "Kata sandi Anda berhasil diperbarui.",
      })
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "Terjadi kesalahan saat mengatur ulang kata sandi."
      setFormError(msg)
      toast({
        title: "Terjadi Kesalahan",
        description: msg,
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }

  if (isSuccess) {
    return (
      <div className="text-center space-y-4">
        <div className="mx-auto w-14 h-14 bg-emerald-500/10 rounded-2xl flex items-center justify-center mb-2 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-bold">Kata Sandi Berhasil Diperbarui</h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Silakan masuk dengan kata sandi baru Anda.
        </p>
        <Button asChild className="w-full h-11 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs rounded-full shadow-lg shadow-primary/20">
          <Link href="/login">Masuk ke Akun</Link>
        </Button>
      </div>
    )
  }

  if (!token) {
    return (
      <div className="text-center space-y-4">
        <div className="mx-auto w-14 h-14 bg-destructive/10 rounded-2xl flex items-center justify-center text-destructive">
          <AlertCircle className="w-7 h-7" />
        </div>
        <h2 className="text-base font-bold text-destructive">Tautan Tidak Valid</h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Tautan reset kata sandi tidak valid atau sudah kadaluarsa.
        </p>
        <Button asChild variant="outline" className="w-full h-11 rounded-full text-xs font-bold">
          <Link href="/forgot-password">Minta Tautan Baru</Link>
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {formError && (
        <div role="alert" className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="font-medium leading-relaxed">{formError}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="password" className="text-xs font-bold text-foreground/80">Kata Sandi Baru</Label>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            aria-invalid={Boolean(formData.password && !isPasswordValid)}
            placeholder="••••••••"
            value={formData.password}
            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
            required
            className="h-11 bg-background/50 text-xs border-border/60 rounded-xl px-4 pr-11"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md p-0.5"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        {formData.password && (
          <div className="mt-2 space-y-1">
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className={`h-full transition-all duration-300 ${strengthColors[strength]}`}
                style={{ width: `${(strength === 0 ? 1 : strength) * 25}%` }}
              />
            </div>
            <p className={`text-[10px] font-bold uppercase tracking-wide ${!passwordChecks.minLength || strength < 2 ? "text-destructive" : strength < 3 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
              {passwordChecks.minLength ? strengthLabels[strength] : "Terlalu Pendek (< 8 karakter)"}
            </p>
          </div>
        )}
        <ul className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 text-[10px] text-muted-foreground">
          {[
            { ok: passwordChecks.minLength, label: "Min. 8 karakter (wajib)" },
            { ok: passwordChecks.hasUpper, label: "1 huruf besar (A-Z)" },
            { ok: passwordChecks.hasDigit, label: "1 angka (0-9)" },
            { ok: passwordChecks.hasSymbol, label: "1 simbol khusus (!@#)" },
          ].map((rule) => (
            <li key={rule.label} className={`flex items-center gap-1 ${rule.ok ? "text-emerald-600 dark:text-emerald-400 font-semibold" : ""}`}>
              <Check className={`w-3 h-3 shrink-0 ${rule.ok ? "opacity-100" : "opacity-30"}`} />
              <span>{rule.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="confirmPassword" className="text-xs font-bold text-foreground/80">Konfirmasi Kata Sandi Baru</Label>
        <Input
          id="confirmPassword"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          aria-invalid={Boolean(formData.confirmPassword && formData.confirmPassword !== formData.password)}
          placeholder="••••••••"
          value={formData.confirmPassword}
          onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
          required
          className="h-11 bg-background/50 text-xs border-border/60 rounded-xl px-4"
        />
      </div>

      <Button
        type="submit"
        disabled={loading}
        className="w-full h-11 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs rounded-full shadow-lg shadow-primary/20 mt-4"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
        Atur Ulang Kata Sandi
      </Button>
    </form>
  )
}

export default function ResetPasswordPage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground px-4 py-8 relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none">
        <div className="absolute -top-[20%] -left-[10%] w-[50%] h-[50%] bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-primary/20 via-transparent to-transparent blur-3xl opacity-50" />
        <div className="absolute -bottom-[20%] -right-[10%] w-[50%] h-[50%] bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-blue-500/20 via-transparent to-transparent blur-3xl opacity-50" />
      </div>
      <div className="w-full max-w-md relative z-10 bg-card/40 backdrop-blur-2xl border border-border/50 rounded-[2rem] p-8 sm:p-10 shadow-2xl shadow-primary/5">
        <div className="flex flex-col items-center mb-8">
          <Link href="/" className="inline-block mb-4">
            <Logo iconSize="md" variant="wide" showText={true} useOrange={true} />
          </Link>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight mb-1">Buat Kata Sandi Baru</h1>
          <p className="text-xs sm:text-sm font-medium text-muted-foreground text-center">
            Buat kata sandi yang aman untuk akun Anda
          </p>
        </div>

        <Suspense fallback={<div className="flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </main>
  )
}
