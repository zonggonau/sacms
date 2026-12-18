import Image from "next/image"
import { sanitizeHtml } from "@/lib/sanitize-html"
import type { AboutData } from "../types"

export function AboutSection({ about }: { about: AboutData | null }) {
  if (!about) return null
  const facts = [
    { label: "Didirikan", value: about.founded },
    { label: about.metric2_label, value: about.metric2_value },
    { label: about.metric3_label, value: about.metric3_value },
    { label: about.metric4_label, value: about.metric4_value },
  ].filter((fact) => fact.label && fact.value)

  return (
    <section id="about" className="border-b border-border scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-7 space-y-5">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground text-balance">{about.title}</h2>
          <div
            className="space-y-4 text-lg text-muted-foreground leading-relaxed"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(about.description) }}
          />
          {about.mission && <p className="text-lg text-foreground leading-relaxed">{about.mission}</p>}
        </div>
        <div className="lg:col-span-4 lg:col-start-9 space-y-8">
          {about.image && (
            <Image src={about.image} alt="Tim SaCMS" width={640} height={420} className="w-full h-auto rounded-md border border-border" />
          )}
          <dl className="divide-y divide-border border-y border-border">
            {facts.map((fact) => (
              <div key={fact.label} className="py-4">
                <dt className="text-sm text-muted-foreground">{fact.label}</dt>
                <dd className="text-lg font-medium text-foreground">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}
