"use client"

import { useEffect } from "react"
import { useParams } from "next/navigation"
import { AlertTriangle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  WorkspaceDbUnavailable,
  isTenantDbUnavailableError,
} from "@/components/dashboard/workspace-db-unavailable"

export default function DeveloperPortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const params = useParams()
  const tenantSlug = typeof params?.tenant === "string" ? params.tenant : undefined

  const isDbOutage = isTenantDbUnavailableError(error)

  useEffect(() => {
    if (!isDbOutage) {
      console.error("[Developer Portal Error]", error)
    }
  }, [error, isDbOutage])

  if (isDbOutage) {
    return <WorkspaceDbUnavailable tenantSlug={tenantSlug} onRetry={reset} />
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-center w-full min-h-[50vh] p-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500 mb-5">
        <AlertTriangle className="h-8 w-8" />
      </div>
      <h2 className="text-xl font-black tracking-tight mb-2">Gagal Memuat Developer Portal</h2>
      <p className="text-sm text-muted-foreground max-w-md mb-6">
        Terjadi kesalahan saat memuat halaman ini. Silakan coba lagi.
      </p>
      <Button onClick={() => reset()} className="rounded-xl font-bold px-6 text-xs h-9">
        <RefreshCw className="mr-2 h-3.5 w-3.5" />
        Coba Lagi
      </Button>
    </div>
  )
}
