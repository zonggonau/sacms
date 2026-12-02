"use client"

import { Database, RefreshCw, Settings, Server } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

interface WorkspaceDbUnavailableProps {
  tenantSlug?: string
  canManageOwnerInfra?: boolean
  onRetry?: () => void
}

export function isTenantDbUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const e = error as { name?: string; message?: string }
  return (
    e.name === "TenantDatabaseUnavailableError" ||
    (typeof e.message === "string" &&
      e.message.includes("Workspace database is temporarily unavailable"))
  )
}

export function WorkspaceDbUnavailable({
  tenantSlug,
  canManageOwnerInfra = true,
  onRetry,
}: WorkspaceDbUnavailableProps) {
  const router = useRouter()

  const handleRetry = () => {
    if (onRetry) {
      onRetry()
    } else {
      router.refresh()
    }
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-center w-full min-h-[60vh] p-6">
      <Card className="w-full max-w-lg rounded-2xl border border-amber-500/30 bg-card shadow-sm">
        <CardContent className="p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <Database className="h-7 w-7" />
          </div>

          <div className="space-y-2">
            <h2 className="text-lg font-black tracking-tight text-foreground">
              Database Dedicated Workspace Tidak Dapat Terhubung
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Workspace ini dikonfigurasi menggunakan database PostgreSQL eksternal (BYODB Enterprise), namun koneksi
              atau autentikasi ke server database saat ini gagal. Demi keamanan isolasi data, SaCMS tidak mengalihkan
              permintaan ke database shared.
            </p>
          </div>

          <div className="rounded-xl bg-muted/40 border border-border/70 p-3.5 text-left text-[11px] text-muted-foreground space-y-1">
            <p className="font-bold text-foreground">Langkah perbaikan cepat:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Pastikan server PostgreSQL eksternal aktif dan port 5432 dapat diakses.</li>
              <li>Verifikasi username &amp; password pada Database URL Anda di pengaturan Infrastruktur.</li>
              <li>Atau nonaktifkan BYODB untuk mengembalikan workspace ke database terkelola SaCMS.</li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Button onClick={handleRetry} className="rounded-xl font-bold text-xs h-9 px-4">
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Coba Lagi
            </Button>
            {canManageOwnerInfra && (
              <Button variant="outline" asChild className="rounded-xl font-bold text-xs h-9 px-4">
                <Link href="/dashboard/infrastructure?tab=database">
                  <Server className="mr-1.5 h-3.5 w-3.5" />
                  Perbaiki Database BYODB
                </Link>
              </Button>
            )}
            {tenantSlug && (
              <Button variant="ghost" asChild className="rounded-xl font-semibold text-xs h-9 px-3">
                <Link href={`/dashboard/${tenantSlug}/infrastructure`}>
                  <Settings className="mr-1.5 h-3.5 w-3.5" />
                  Infrastruktur Workspace
                </Link>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
