import type { FeatureItem } from "../types"
import { FeatureCard } from "./feature-card"

/** Full feature list, main features first. */
export function FeaturesBento({ features = [] }: { features?: readonly FeatureItem[] }) {
  if (features.length === 0) return null
  const sorted = [...features].sort((a, b) => Number(!!b.is_main) - Number(!!a.is_main))

  return (
    <section id="fitur" className="scroll-mt-20 border-b border-border/60">
      <h2 className="sr-only">Daftar fitur</h2>
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
        {sorted.map((feature) => (
          <FeatureCard key={feature.title} feature={feature} />
        ))}
      </div>
    </section>
  )
}
