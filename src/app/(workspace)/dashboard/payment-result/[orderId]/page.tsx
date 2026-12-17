"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import { useRouter, useParams } from "next/navigation"
import { Loader2, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function GlobalPaymentResultPage() {
  const { status, update } = useSession()
  const router = useRouter()
  const params = useParams()
  const orderId = params?.orderId as string

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login")
      return
    }

    if (status === "authenticated" && orderId) {
      const resolveAndRedirect = async () => {
        try {
          const res = await fetch(`/api/billing/payment/${encodeURIComponent(orderId)}/status`)
          if (!res.ok) throw new Error("Payment not found")
          
          const data = await res.json()
          
          // Force NextAuth to refetch session from DB so user.plan updates
          await update()

          if (data.workspace?.slug) {
            const workspace = encodeURIComponent(data.workspace.slug)
            router.replace("/dashboard/" + workspace + "/subscriptions/payment/" + encodeURIComponent(orderId))
          } else {
            router.replace("/dashboard/billing")
          }
        } catch (err) {
          console.error("Redirect error:", err)
          setError("Tidak dapat memuat detail pembayaran. Silakan periksa halaman langganan di dashboard Anda.")
          setLoading(false)
        }
      }

      resolveAndRedirect()
    }
  }, [status, orderId, router, update])

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center space-y-4 bg-background text-foreground">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
        <p className="text-xs font-bold animate-pulse uppercase tracking-widest text-muted-foreground">Memuat Status Pembayaran...</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6 bg-background text-foreground">
      <div className="w-16 h-16 rounded-2xl bg-destructive/10 border border-destructive/20 flex items-center justify-center text-destructive">
        <AlertCircle className="h-9 w-9" />
      </div>
      <div className="space-y-2">
        <h1 className="text-2xl font-black tracking-tight">Terjadi Kesalahan</h1>
        <p className="text-sm text-muted-foreground max-w-md mx-auto">{error}</p>
      </div>
      <Button onClick={() => router.push("/dashboard")} className="font-bold px-8 h-11 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs">
        Kembali ke Dashboard
      </Button>
    </div>
  )
}
