import { cn } from "@/lib/utils"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { getIcon } from "../icon-map"
import { CARD, CARD_HOVER } from "../section-heading"
import type { FeatureItem } from "../types"

export function FeatureCard({ feature }: { feature: FeatureItem }) {
  const Icon = getIcon(feature.icon)
  return (
    <div className={cn(CARD, CARD_HOVER, "p-6 sm:p-7")}>
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <h3 className="mt-5 text-lg font-bold tracking-tight text-foreground">{feature.title}</h3>
      <div
        className="mt-2 text-[15px] text-muted-foreground leading-relaxed [&_p]:mb-0"
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(feature.description) }}
      />
    </div>
  )
}
