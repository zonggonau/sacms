import Link from "next/link"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { FeatureItem, SectionIntroData } from "../types"

/**
 * Homepage summary of the features marked "Fitur Utama" at /admin/cms, as a
 * plain list beside its title. The full list lives on /fitur.
 */
export function TechIntroSection({ intro, features = [] }: { intro?: SectionIntroData | null; features?: readonly FeatureItem[] }) {
  const main = features.filter((feature) => feature.is_main)
  const shown = (main.length > 0 ? main : features).slice(0, 4)
  if (shown.length === 0) return null

  return (
    <section className="border-b border-border bg-muted/40">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-4">
          <SectionHeading className="lg:sticky lg:top-28" title={intro?.title} description={intro?.description}>
            <Link href="/fitur" className="inline-flex min-h-11 items-center text-base font-medium text-primary underline underline-offset-4">
              {intro?.cta_label || "Lihat semua fitur"}
            </Link>
          </SectionHeading>
        </div>
        <dl className="lg:col-span-7 lg:col-start-6 divide-y divide-border border-y border-border">
          {shown.map((feature) => (
            <div key={feature.title} className="py-6">
              <dt className="text-lg font-semibold text-foreground">{feature.title}</dt>
              <dd
                className="mt-1.5 text-base text-muted-foreground leading-relaxed [&_p]:mb-0"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(feature.description) }}
              />
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
