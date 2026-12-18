import Link from "next/link"
import { Button } from "@/components/ui/button"
import { formatRupiah } from "@/lib/utils"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { PricingPlan } from "../types"

/** Every workspace plan with its real monthly price. Details are on /harga. */
export function PricingTeaserSection({ plans = [] }: { plans?: PricingPlan[] }) {
  if (plans.length === 0) return null

  return (
    <section className="border-b border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-8">
        <SectionHeading title="Harga per workspace" description="Mulai gratis. Bayar bulanan atau tahunan lewat Midtrans." />
        <ul className="divide-y divide-border border-y border-border">
          {plans.map((plan) => (
            <li key={plan.name} className="py-5 grid grid-cols-1 sm:grid-cols-12 gap-x-6 gap-y-1 sm:items-baseline">
              <p className="sm:col-span-3 text-lg font-semibold text-foreground">{plan.name}</p>
              <div
                className="sm:col-span-6 text-base text-muted-foreground leading-relaxed [&_p]:mb-0"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(plan.description) }}
              />
              <p className="sm:col-span-3 sm:text-right text-lg font-semibold text-foreground tabular-nums">
                {plan.price > 0 ? formatRupiah(plan.price) : "Gratis"}
                {plan.price > 0 && <span className="text-sm font-normal text-muted-foreground"> per bulan</span>}
              </p>
            </li>
          ))}
        </ul>
        <Button asChild variant="outline" className="h-11 px-5 text-base">
          <Link href="/harga">Bandingkan isi paket</Link>
        </Button>
      </div>
    </section>
  )
}
