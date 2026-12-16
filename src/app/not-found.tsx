import Link from "next/link"
import { ArrowLeft, Compass, Home } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function NotFound() {
  return (
    <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="max-w-md w-full space-y-6 text-center">
        <div className="mx-auto w-20 h-20 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
          <Compass className="h-10 w-10 text-primary" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-primary">404 — Halaman Tidak Ditemukan</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Halaman yang Anda cari tidak tersedia
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Tautan mungkin sudah berubah, dipindahkan, atau tidak lagi aktif. Anda dapat kembali ke beranda atau membuka dashboard workspace Anda.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Button asChild className="w-full sm:w-auto rounded-xl">
            <Link href="/">
              <Home className="mr-2 h-4 w-4" aria-hidden="true" />
              Kembali ke Beranda
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full sm:w-auto rounded-xl">
            <Link href="/dashboard">
              <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
              Buka Dashboard
            </Link>
          </Button>
        </div>
      </div>
    </main>
  )
}
