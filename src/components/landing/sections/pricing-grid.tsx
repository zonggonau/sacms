"use client"

import { useState } from "react"
import Link from "next/link"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { resolveYearlyPrice } from "@/lib/billing/plan-price"
import { cn, formatRupiah } from "@/lib/utils"
import { SectionHeading } from "../section-heading"

interface PricingGridProps {
  plans?: any[]
  title: string
  description?: string
}

const COLUMNS: Record<number, string> = {
  1: "max-w-md",
  2: "md:grid-cols-2 max-w-4xl",
  3: "md:grid-cols-3",
}

export function PricingGrid({ plans = [], title, description }: PricingGridProps) {
  const [cycle, setCycle] = useState<"monthly" | "yearly">("yearly")
  if (plans.length === 0) return null

  return (
    <section className="border-b border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-14 sm:py-20 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <SectionHeading title={title} description={description} />
          <div role="group" aria-label="Periode tagihan" className="inline-flex self-start rounded-md border border-border p-1 shrink-0">
            {(["monthly", "yearly"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={cycle === value}
                onClick={() => setCycle(value)}
                className={cn(
                  "h-11 px-4 rounded-sm text-sm font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  cycle === value ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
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
                className={cn("flex flex-col rounded-md border p-6", plan.is_popular ? "border-primary" : "border-border")}
              >
                <h3 className="text-lg font-semibold text-foreground">{plan.name}</h3>
                {plan.description && (
                  <div
                    className="mt-1 text-sm text-muted-foreground leading-relaxed lg:min-h-[5.75rem] [&_p]:mb-0"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(plan.description) }}
                  />
                )}

                <div className="mt-5 sm:min-h-[4.75rem]">
                  <p className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                    {shownPrice > 0 ? formatRupiah(shownPrice) : "Gratis"}
                    {shownPrice > 0 && (
                      <span className="text-sm font-normal tracking-normal text-muted-foreground"> per {yearly ? "tahun" : "bulan"}</span>
                    )}
                  </p>
                  {yearly && saving > 0 && (
                    <p className="mt-1 text-sm text-muted-foreground">Hemat {formatRupiah(saving)} dibanding bayar bulanan</p>
                  )}
                </div>

                <Button asChild variant={plan.is_popular ? "default" : "outline"} className="mt-4 h-11 w-full">
                  <Link href={plan.cta_href || `/register?plan=${encodeURIComponent(plan.plan_slug)}`}>
                    {plan.cta_text || (shownPrice > 0 ? `Pilih ${String(plan.name).replace(/^SaCMS (Cloud )?/, "")}` : "Buat akun gratis")}
                  </Link>
                </Button>

                <ul className="mt-6 space-y-2.5 text-sm text-foreground">
                  {features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2 leading-relaxed">
                      <Check className="mt-1 h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden />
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
