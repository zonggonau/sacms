import { cn } from "@/lib/utils"
import { CARD, CARD_HOVER, SectionHeading } from "../section-heading"
import type { SectorItem } from "../types"

export function SectorsSection({ sectors = [] }: { sectors?: readonly SectorItem[] }) {
  if (sectors.length === 0) return null

  return (
    <section id="sektor" className="border-b border-border/60 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24 space-y-12">
        <SectionHeading title="Cocok untuk" />
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {sectors.map((item) => (
            <div key={item.label} className={cn(CARD, CARD_HOVER, "p-6")}>
              <dt className="text-lg font-bold tracking-tight text-foreground">{item.label}</dt>
              <dd className="mt-2 text-[15px] text-muted-foreground leading-relaxed">{item.desc}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
