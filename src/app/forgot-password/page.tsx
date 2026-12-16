"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Loader2, Mail, AlertCircle } from "lucide-react"
import { Logo } from "@/components/ui/logo"
import { useToast } from "@/hooks/use-toast"
import { forgotPassword } from "@/actions/auth"

export default function ForgotPasswordPage() {
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [email, setEmail] = useState("")
  const [isSent, setIsSent] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setLoading(true)

    try {
      const response = await forgotPassword(email)

      if (response.error) {
        throw new Error(response.error)
      }

      setIsSent(true)
      toast({
        title: "Tautan Terkirim",
        description: response.message || "Tautan reset kata sandi telah dikirim ke email Anda.",
      })
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "Terjadi kesalahan saat memproses permintaan."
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
          <h1 className="text-xl sm:text-2xl font-black tracking-tight mb-1">Lupa Kata Sandi</h1>
          <p className="text-xs sm:text-sm font-medium text-muted-foreground text-center">
            Masukkan email untuk menerima tautan reset kata sandi.
          </p>
        </div>

        {isSent ? (
          <div className="text-center space-y-4">
            <div className="mx-auto w-14 h-14 bg-primary/10 rounded-2xl flex items-center justify-center mb-2 text-primary">
              <Mail className="w-7 h-7" />
            </div>
            <h2 className="text-base font-bold">Periksa Email Anda</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Jika akun dengan alamat <span className="font-semibold text-foreground">{email}</span> terdaftar, email berisi petunjuk telah dikirim.
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full h-11 rounded-full text-xs font-bold"
              onClick={() => setIsSent(false)}
            >
              Gunakan email lain
            </Button>
            <div className="pt-2">
              <Link href="/login" className="text-xs font-bold text-primary hover:underline">
                &larr; Kembali ke halaman masuk
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <div role="alert" className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="font-medium leading-relaxed">{formError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-xs font-bold text-foreground/80">Alamat Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                aria-invalid={Boolean(formError)}
                placeholder="nama@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-11 bg-background/50 text-xs rounded-xl border-border/60 px-4"
              />
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs rounded-full shadow-lg shadow-primary/20 mt-4"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Kirim Tautan Reset
            </Button>

            <div className="mt-6 text-center text-xs font-medium text-muted-foreground">
              Ingat kata sandi Anda?{" "}
              <Link href="/login" className="text-primary font-bold hover:underline">
                Masuk sekarang
              </Link>
            </div>
          </form>
        )}
      </div>
    </main>
  )
}
