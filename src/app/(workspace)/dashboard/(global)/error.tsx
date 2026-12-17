"use client"

import { useEffect } from "react"
import { AlertTriangle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function GlobalDashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="flex-1 flex flex-col items-center justify-center w-full min-h-[50vh] p-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-destructive/10 border border-destructive/20 flex items-center justify-center text-destructive mb-6">
        <AlertTriangle className="h-8 w-8" />
      </div>
      <h2 className="text-xl font-black tracking-tight mb-2 text-foreground">Terjadi Kesalahan</h2>
      <p className="text-sm text-muted-foreground max-w-md mb-8">
        Gagal memuat halaman dashboard akun Anda. Silakan coba lagi atau pindah ke menu lain.
      </p>
      <Button
        onClick={() => reset()}
        className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold px-6 shadow-xs"
      >
        <RefreshCw className="mr-2 h-4 w-4" />
        Coba Lagi
      </Button>
    </div>
  )
}
