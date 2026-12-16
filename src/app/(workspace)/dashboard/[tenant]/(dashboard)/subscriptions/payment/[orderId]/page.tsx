"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import { useRouter, useParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { CheckCircle2, XCircle, Clock, Loader2 } from "lucide-react"

export default function PaymentResultPage() {
  const { data: session, status: sessionStatus } = useSession()
  const router = useRouter()
  const params = useParams()
  const tenantSlug = params?.tenant as string
  const orderId = params?.orderId as string

  const [status, setStatus] = useState<"loading" | "success" | "failed" | "pending" | "needs_review">("loading")
  const [transaction, setTransaction] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (sessionStatus === "unauthenticated") {
      router.push("/login")
      return
    }
    if (!session?.user?.id) return

    const controller = new AbortController()
    let active = true
    let polls = 0
    const MAX_POLLS = 40 // ~2 minutes max polling

    const fetchTransactionStatus = async (): Promise<boolean> => {
      try {
        const res = await fetch(`/api/billing/payment/${encodeURIComponent(orderId)}/status`, {
          signal: controller.signal,
        })

        if (!res.ok) {
          throw new Error("Failed to fetch transaction status")
        }

        const data = await res.json()
        if (!active) return false
        setTransaction(data)

        if (data.status === "success") {
          setStatus("success")
          return false
        } else if (data.status === "failed") {
          setStatus("failed")
          return false
        } else if (data.status === "needs_review") {
          setStatus("needs_review")
          return false
        } else {
          setStatus("pending")
          return true
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError" || !active) return false
        console.error("Error fetching transaction:", err)
        setError("Gagal memuat status pembayaran.")
        setStatus("failed")
        return false
      }
    }

    let timer: ReturnType<typeof setInterval> | null = null
    fetchTransactionStatus().then((shouldContinue) => {
      if (!shouldContinue || !active) return
      timer = setInterval(async () => {
        polls += 1
        if (polls >= MAX_POLLS) {
          if (timer) clearInterval(timer)
          return
        }
        const keepGoing = await fetchTransactionStatus()
        if (!keepGoing && timer) clearInterval(timer)
      }, 3000)
    })

    return () => {
      active = false
      controller.abort()
      if (timer) clearInterval(timer)
    }
  }, [session?.user?.id, sessionStatus, orderId, router])

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      minimumFractionDigits: 0,
    }).format(price)
  }

  const getStatusIcon = () => {
    switch (status) {
      case "success":
        return (
          <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-9 w-9" />
          </div>
        )
      case "failed":
        return (
          <div className="w-16 h-16 rounded-2xl bg-destructive/10 border border-destructive/20 flex items-center justify-center text-destructive">
            <XCircle className="h-9 w-9" />
          </div>
        )
      case "needs_review":
      case "pending":
        return (
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 animate-pulse">
            <Clock className="h-9 w-9" />
          </div>
        )
      default:
        return (
          <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
            <Loader2 className="h-9 w-9 animate-spin" />
          </div>
        )
    }
  }

  const getStatusTitle = () => {
    switch (status) {
      case "success":
        return "Pembayaran Berhasil!"
      case "failed":
        return "Pembayaran Gagal"
      case "pending":
        return "Menunggu Pembayaran"
      case "needs_review":
        return "Pesanan Sedang Ditinjau"
      default:
        return "Memproses Pembayaran"
    }
  }

  const getStatusMessage = () => {
    switch (status) {
      case "success":
        return "Pembayaran dikonfirmasi dan pesanan Anda sudah selesai diproses."
      case "failed":
        return "Pembayaran tidak dapat diproses. Silakan coba lagi atau hubungi tim dukungan jika kendala berlanjut."
      case "pending":
        if (transaction?.paymentStatus === "success") {
          return "Pembayaran sudah dikonfirmasi. Pesanan Anda sedang diproses."
        }
        return "Pembayaran Anda sedang diproses. Mohon tunggu beberapa saat sementara kami mengonfirmasi transaksi Anda."
      case "needs_review":
        return "Pembayaran sudah dikonfirmasi. Hubungi dukungan dengan ID pesanan di bawah agar kami dapat menyelesaikannya."
      default:
        return "Mohon tunggu sementara kami mengonfirmasi status pembayaran Anda..."
    }
  }

  return (
    <div className="p-6 lg:p-8 flex items-center justify-center text-foreground flex-1 flex-col w-full">
      <div className="max-w-2xl w-full">
        <Card className="border border-border rounded-2xl shadow-sm bg-card text-card-foreground overflow-hidden">
          <CardHeader className="text-center pb-6 border-b border-border/60">
            <div className="flex justify-center mb-5">
              {getStatusIcon()}
            </div>
            <CardTitle className="text-2xl sm:text-3xl font-black tracking-tight">{getStatusTitle()}</CardTitle>
            <CardDescription className="text-xs sm:text-sm text-muted-foreground font-medium mt-2 max-w-md mx-auto">
              {getStatusMessage()}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-6 space-y-6">
            {error && (
              <div className="mb-4 p-4 bg-destructive/10 border border-destructive/30 text-destructive font-semibold text-xs rounded-xl">
                {error}
              </div>
            )}

            {transaction && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-4">Detail Transaksi</h3>
                  <div className="space-y-3 text-xs font-semibold text-muted-foreground">
                    <div className="flex justify-between gap-4">
                      <span>ID Pesanan</span>
                      <span className="font-mono text-foreground font-bold text-right break-all">{transaction.orderId}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span>Nominal</span>
                      <span className="text-foreground font-black text-sm">{formatPrice(transaction.amount)}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span>Metode Pembayaran</span>
                      <span className="text-foreground font-bold capitalize">
                        {transaction.paymentType || "-"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span>ID Transaksi</span>
                      <span className="font-mono text-foreground font-bold text-right break-all">
                        {transaction.transactionId || "-"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span>Tanggal</span>
                      <span className="text-foreground font-bold">
                        {new Date(transaction.createdAt).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                  </div>
                </div>

                {transaction.subscription && (
                  <div className="border-t border-border/60 pt-6">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-4">Langganan</h3>
                    <div className="space-y-3 text-xs font-semibold text-muted-foreground">
                      <div className="flex justify-between gap-4">
                        <span>Paket</span>
                        <span className="text-foreground font-bold uppercase tracking-wider">
                          {transaction.subscription.plan}
                        </span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span>Status</span>
                        <span
                          className={`font-bold uppercase tracking-wider ${
                            transaction.subscription.status === "active"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {transaction.subscription.status}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-8 flex flex-col sm:flex-row gap-3">
              <Button
                onClick={() => router.push(transaction?.isDomainPurchase
                  ? `/dashboard/${tenantSlug}/infrastructure?tab=domains`
                  : `/dashboard/${tenantSlug}/subscriptions`)}
                variant="outline"
                className="flex-1 rounded-xl font-bold text-xs h-11 border-border hover:bg-muted"
              >
                {transaction?.isDomainPurchase ? "Kembali ke Domain" : "Kembali ke Langganan"}
              </Button>
              {status === "success" && (
                <Button
                  onClick={() => router.push(`/dashboard/${tenantSlug}`)}
                  className="flex-1 rounded-xl font-bold text-xs h-11 bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  Ke Dashboard Workspace
                </Button>
              )}
              {!transaction?.isDomainPurchase && (status === "failed" || status === "pending") && (
                <Button
                  onClick={() => {
                    const retryPlan = transaction?.subscription?.plan
                    router.push(
                      retryPlan
                        ? `/dashboard/${tenantSlug}/subscriptions/checkout?plan=${encodeURIComponent(retryPlan)}`
                        : `/dashboard/${tenantSlug}/subscriptions`,
                    )
                  }}
                  className="flex-1 rounded-xl font-bold text-xs h-11 bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  Coba Lagi
                </Button>
              )}
            </div>

            {status === "pending" && (
              <div className="mt-6 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <strong className="text-amber-700 dark:text-amber-400 block mb-1">Catatan:</strong> Beberapa metode pembayaran (seperti transfer bank) memerlukan waktu lebih lama untuk diverifikasi. Anda dapat memuat ulang halaman ini nanti untuk melihat status terbaru.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="mt-6 text-center">
          <Button
            variant="ghost"
            onClick={() => router.push(`/dashboard/${tenantSlug}`)}
            className="text-muted-foreground hover:text-foreground font-bold text-xs rounded-xl"
          >
            ← Kembali ke Dashboard
          </Button>
        </div>
      </div>
    </div>
  )
}
