"use client"

import { useState } from "react"
import Link from "next/link"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { resolveYearlyPrice } from "@/lib/billing/plan-price"
import { cn, formatRupiah } from "@/lib/utils"
import { CARD, CARD_HOVER, SectionHeading } from "../section-heading"

interface PricingGridProps {
  plans?: any[]
  title: string
  description?: string
}

const COLUMNS: Record<number, string> = {
  1: "max-w-md mx-auto",
  2: "md:grid-cols-2 max-w-4xl mx-auto",
  3: "md:grid-cols-3",
}

export function PricingGrid({ plans = [], title, description }: PricingGridProps) {
  const [cycle, setCycle] = useState<"monthly" | "yearly">("yearly")
  if (plans.length === 0) return null

  return (
    <section className="border-b border-border/60">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24 space-y-12">
        <div className="space-y-8 text-center">
          <SectionHeading title={title} description={description} />
          <div role="group" aria-label="Periode tagihan" className="inline-flex rounded-full border border-border/70 bg-muted/40 p-1">
            {(["monthly", "yearly"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={cycle === value}
                onClick={() => setCycle(value)}
                className={cn(
                  "h-10 px-5 rounded-full text-sm font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  cycle === value ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {value === "monthly" ? "Bulanan" : "Tahunan"}
              </button>
            ))}
          </div>
        </div>

        <div className={cn("grid grid-cols-1 gap-5", COLUMNS[plans.length] ?? "sm:grid-cols-2 lg:grid-cols-4")}>
          {plans.map((plan: any) => {
            const price = Number(plan.price) || 0
            const yearlyPrice = resolveYearlyPrice(price, plan.yearly_price)
            const yearly = cycle === "yearly" && yearlyPrice > 0
            const shownPrice = yearly ? yearlyPrice : price
            const saving = price * 12 - yearlyPrice
            const features: string[] = Array.isArray(plan.features) ? plan.features : []

            return (
              <div
                key={plan.plan_slug}
                className={cn(CARD, CARD_HOVER, "flex flex-col p-6", plan.is_popular && "border-primary shadow-lg shadow-primary/10")}
              >
                <h3 className="text-lg font-bold text-foreground">{plan.name}</h3>
                {plan.description && (
                  <div
                    className="mt-1 text-sm text-muted-foreground leading-relaxed lg:min-h-[5.75rem] [&_p]:mb-0"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(plan.description) }}
                  />
                )}

                <div className="mt-5 sm:min-h-[4.75rem]">
                  <p className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                    {shownPrice > 0 ? formatRupiah(shownPrice) : "Gratis"}
                    {shownPrice > 0 && (
                      <span className="inline-block whitespace-nowrap text-sm font-normal tracking-normal text-muted-foreground"> per {yearly ? "tahun" : "bulan"}</span>
                    )}
                  </p>
                  {yearly && saving > 0 && (
                    <p className="mt-1 text-sm text-muted-foreground">Hemat {formatRupiah(saving)} dibanding bayar bulanan</p>
                  )}
                </div>

                <Button asChild variant={plan.is_popular ? "default" : "outline"} className="mt-4 h-11 w-full rounded-full font-semibold">
                  <Link href={plan.cta_href || `/register?plan=${encodeURIComponent(plan.plan_slug)}`}>
                    {plan.cta_text || (shownPrice > 0 ? `Pilih ${String(plan.name).replace(/^SaCMS (Cloud )?/, "")}` : "Buat akun gratis")}
                  </Link>
                </Button>

                <ul className="mt-6 space-y-2.5 text-sm text-foreground">
                  {features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2 leading-relaxed">
                      <Check className="mt-1 h-3.5 w-3.5 text-primary shrink-0" aria-hidden />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
