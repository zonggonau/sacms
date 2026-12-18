import { SectionHeading } from "../section-heading"
import type { SectorItem } from "../types"

export function SectorsSection({ sectors = [] }: { sectors?: readonly SectorItem[] }) {
  if (sectors.length === 0) return null

  return (
    <section id="sektor" className="border-b border-border scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20 space-y-10">
        <SectionHeading title="Cocok untuk" />
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8">
          {sectors.map((item) => (
            <div key={item.label}>
              <dt className="text-base font-semibold text-foreground">{item.label}</dt>
              <dd className="mt-1 text-base text-muted-foreground leading-relaxed">{item.desc}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
