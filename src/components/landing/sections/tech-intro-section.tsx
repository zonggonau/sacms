import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SectionHeading } from "../section-heading"
import type { FeatureItem, SectionIntroData } from "../types"
import { FeatureCard } from "./feature-card"

/**
 * Homepage summary of the features marked "Fitur Utama" at /admin/cms.
 * The full list lives on /fitur.
 */
export function TechIntroSection({ intro, features = [] }: { intro?: SectionIntroData | null; features?: readonly FeatureItem[] }) {
  const main = features.filter((feature) => feature.is_main)
  const shown = (main.length > 0 ? main : features).slice(0, 4)
  if (shown.length === 0) return null

  return (
    <section className="border-b border-border/60 bg-muted/40">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-28 space-y-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <SectionHeading className="mx-0 text-left" title={intro?.title} description={intro?.description} />
          <Button asChild variant="outline" className="h-11 shrink-0 self-start rounded-full px-6 has-[>svg]:px-6 text-sm font-semibold sm:self-auto">
            <Link href="/fitur">
              {intro?.cta_label || "Lihat semua fitur"}
              <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
            </Link>
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          {shown.map((feature) => (
            <FeatureCard key={feature.title} feature={feature} />
          ))}
        </div>
      </div>
    </section>
  )
}
