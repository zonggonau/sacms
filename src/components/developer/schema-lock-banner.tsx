"use client"

import Link from "next/link"
import { Lock, Globe, ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"

interface SchemaLockBannerProps {
  tenantSlug: string
  isSchemaFinalized?: boolean
  isGlobalReadOnly?: boolean
  entityLabel?: string
}

export function SchemaLockBanner({
  tenantSlug,
  isSchemaFinalized = false,
  isGlobalReadOnly = false,
  entityLabel = "skema",
}: SchemaLockBannerProps) {
  if (!isSchemaFinalized && !isGlobalReadOnly) return null

  if (isGlobalReadOnly) {
    return (
      <div
        role="status"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3.5 text-xs"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Globe className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-foreground">
              Skema Global / Bawaan Sistem (Hanya Baca)
            </p>
            <p className="text-muted-foreground leading-relaxed">
              Definisi {entityLabel} ini dikelola secara global oleh platform dan tidak dapat diubah dari workspace ini. Anda tetap dapat melihat struktur field-nya sebagai referensi.
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      role="status"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3.5 text-xs"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Lock className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <p className="font-bold text-amber-900 dark:text-amber-200">
            Skema Workspace Terkunci (Status Final)
          </p>
          <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
            Skema sudah dipublish/final sehingga pembuatan, perubahan, dan penghapusan {entityLabel} dinonaktifkan dari dashboard. Ubah status kembali ke Draft di halaman Diagram Schema untuk mengedit.
          </p>
        </div>
      </div>
      <Button
        asChild
        size="sm"
        variant="outline"
        className="shrink-0 h-8 rounded-xl border-amber-500/40 bg-background/80 hover:bg-background text-xs font-semibold text-amber-900 dark:text-amber-200"
      >
        <Link href={`/dashboard/${tenantSlug}/developer/schema`}>
          Buka Diagram Schema
          <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
        </Link>
      </Button>
    </div>
  )
}
