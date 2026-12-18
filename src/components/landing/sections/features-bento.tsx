import { sanitizeHtml } from "@/lib/sanitize-html"
import { getIcon } from "../icon-map"
import type { FeatureItem } from "../types"

/** Full feature list: main features large, the rest as a compact list. */
export function FeaturesBento({ features = [] }: { features?: readonly FeatureItem[] }) {
  const main = features.filter((feature) => feature.is_main)
  const rest = features.filter((feature) => !feature.is_main)

  return (
    <section id="fitur" className="scroll-mt-20 border-b border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20 space-y-16">
        {main.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-16 gap-y-12">
            {main.map((feature) => {
              const Icon = getIcon(feature.icon)
              return (
                <div key={feature.title}>
                  <Icon className="h-6 w-6 text-primary" aria-hidden />
                  <h2 className="mt-4 text-xl sm:text-2xl font-semibold tracking-tight text-foreground">{feature.title}</h2>
                  <div
                    className="mt-2 text-base text-muted-foreground leading-relaxed [&_p]:mb-0"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(feature.description) }}
                  />
                </div>
              )
            })}
          </div>
        )}
        {rest.length > 0 && (
          <dl className="divide-y divide-border border-y border-border">
            {rest.map((feature) => (
              <div key={feature.title} className="py-5 grid grid-cols-1 md:grid-cols-12 gap-x-6 gap-y-1">
                <dt className="md:col-span-4 text-base font-semibold text-foreground">{feature.title}</dt>
                <dd
                  className="md:col-span-8 text-base text-muted-foreground leading-relaxed [&_p]:mb-0"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(feature.description) }}
                />
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  )
}
