"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Clock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { splitRemaining } from "@/lib/trial-countdown"

export function TrialBanner({ endsAt, initialNow, upgradeHref }: { endsAt: string; initialNow: number; upgradeHref: string }) {
  const router = useRouter()
  // The first render uses the server's clock so hydration matches.
  const [now, setNow] = useState(initialNow)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const { days, hours, minutes, seconds, done } = splitRemaining(new Date(endsAt).getTime() - now)

  // At zero the server decides what happens next (the subscription gate).
  useEffect(() => {
    if (done) router.refresh()
  }, [done, router])

  const pad = (n: number) => String(n).padStart(2, "0")

  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm md:px-6">
      <div className="flex items-center gap-3">
        <Clock className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <p>
          <span className="font-semibold">Masa percobaan 7 hari.</span>{" "}
          {done ? "Masa percobaan sudah berakhir." : (
            <>
              Sisa waktu{" "}
              <span className="font-mono font-semibold tabular-nums" aria-live="off">
                {days} hari {pad(hours)}:{pad(minutes)}:{pad(seconds)}
              </span>
            </>
          )}
        </p>
      </div>
      <Button asChild size="sm">
        <Link href={upgradeHref}>Pilih paket</Link>
      </Button>
    </div>
  )
}
