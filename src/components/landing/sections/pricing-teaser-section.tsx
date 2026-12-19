import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn, formatRupiah } from "@/lib/utils"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { CARD, CARD_HOVER, SectionHeading } from "../section-heading"
import type { PricingPlan } from "../types"

/** Every workspace plan with its real monthly price. Details are on /harga. */
export function PricingTeaserSection({ plans = [] }: { plans?: (PricingPlan & { is_popular?: boolean })[] }) {
  if (plans.length === 0) return null

  return (
    <section className="border-b border-border/60 bg-muted/40">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-28 space-y-12">
        <SectionHeading title="Harga per workspace" description="Mulai gratis. Bayar bulanan atau tahunan lewat Midtrans." />
        <ul className="flex flex-wrap justify-center gap-5">
          {plans.map((plan) => (
            <li
              key={plan.name}
              className={cn(CARD, CARD_HOVER, "flex w-full flex-col p-6 sm:w-[calc(50%-0.625rem)] lg:w-[calc(25%-0.9375rem)]", plan.is_popular && "border-primary")}
            >
              <p className="text-base font-semibold text-foreground">{plan.name}</p>
              <p className="mt-3 text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {plan.price > 0 ? formatRupiah(plan.price) : "Gratis"}
                {plan.price > 0 && <span className="text-sm font-normal tracking-normal text-muted-foreground"> per bulan</span>}
              </p>
              <div
                className="mt-3 text-[15px] text-muted-foreground leading-relaxed [&_p]:mb-0"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(plan.description) }}
              />
            </li>
          ))}
        </ul>
        <div className="text-center">
          <Button asChild className="h-12 rounded-full px-7 has-[>svg]:px-7 text-base font-semibold">
            <Link href="/harga">
              Bandingkan isi paket
              <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  )
}
