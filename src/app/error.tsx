"use client"

import { useEffect } from "react"
import * as Sentry from "@sentry/nextjs"
import {
  AlertCircle, RefreshCcw, Home,
  ChevronLeft, ShieldAlert, Bug
} from "lucide-react"
import { Button } from "@/components/ui/button"

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // Log the error to Sentry
    Sentry.captureException(error)
    console.error("Error Boundary caught:", error)
  }, [error])

  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-6 w-full">
      <div className="max-w-md w-full space-y-8 text-center">
        {/* Error Icon */}
        <div className="relative inline-block">
          <div className="w-24 h-24 rounded-2xl bg-destructive/10 flex items-center justify-center animate-pulse motion-reduce:animate-none">
            <Bug className="h-12 w-12 text-destructive" aria-hidden="true" />
          </div>
          <div className="absolute -bottom-2 -right-2 w-10 h-10 rounded-full bg-card border-4 border-background flex items-center justify-center">
            <ShieldAlert className="h-5 w-5 text-destructive" aria-hidden="true" />
          </div>
        </div>

        {/* Error Content */}
        <div className="space-y-3">
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">Terjadi Gangguan Sistem</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Terjadi kesalahan saat memproses halaman ini. Laporan teknis telah dikirim otomatis ke tim kami.
          </p>
        </div>

        {/* Error Detail */}
        <div className="p-4 rounded-2xl bg-muted/50 border border-border text-left space-y-2">
          <div className="flex items-center gap-2 text-muted-foreground">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="text-[11px] font-semibold uppercase tracking-wider">ID Referensi Error</span>
          </div>
          <p className="text-xs font-mono text-destructive break-all">
            {error.digest || "ERR_INTERNAL_EXCEPTION"}
          </p>
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-3">
          <Button
            onClick={() => reset()}
            className="h-11 rounded-xl font-semibold shadow-sm"
          >
            <RefreshCcw className="mr-2 h-4 w-4" aria-hidden="true" /> Coba Lagi
          </Button>
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              onClick={() => window.history.back()}
              className="h-11 rounded-xl font-medium"
            >
              <ChevronLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Kembali
            </Button>
            <Button
              variant="outline"
              asChild
              className="h-11 rounded-xl font-medium"
            >
              <a href="/"><Home className="mr-2 h-4 w-4" aria-hidden="true" /> Beranda</a>
            </Button>
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground font-medium">
          SaCMS — Smart Content Management System
        </p>
      </div>
    </main>
  )
}
