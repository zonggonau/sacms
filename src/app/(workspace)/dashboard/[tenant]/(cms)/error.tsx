"use client"

import { useEffect } from "react"
import { useParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { AlertTriangle, RefreshCw } from "lucide-react"
import {
  WorkspaceDbUnavailable,
  isTenantDbUnavailableError,
} from "@/components/dashboard/workspace-db-unavailable"

export default function CmsErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const params = useParams<{ tenant?: string }>()
  const tenantSlug = typeof params?.tenant === "string" ? params.tenant : undefined

  useEffect(() => {
    console.error("[CMS Studio Error Boundary]:", error)
  }, [error])

  if (isTenantDbUnavailableError(error)) {
    return <WorkspaceDbUnavailable tenantSlug={tenantSlug} onRetry={reset} />
  }

  return (
    <div className="flex-1 flex items-center justify-center min-h-[60vh] p-6">
      <Card className="w-full max-w-md rounded-2xl border-destructive/30 bg-card shadow-sm">
        <CardContent className="p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-foreground">Terjadi Kesalahan di CMS Studio</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Halaman mengalami gangguan sementara. Data Anda aman — silakan muat ulang halaman ini.
            </p>
          </div>
          <Button onClick={reset} className="rounded-xl text-xs font-bold h-9 px-4 gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" /> Muat Ulang
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
