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
    <section id="about" className="border-b border-border/60 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24 grid items-center grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-7 space-y-5">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight text-foreground text-balance">{about.title}</h2>
          <div
            className="space-y-4 text-lg text-muted-foreground leading-relaxed"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(about.description) }}
          />
          {about.mission && (
            <p className="rounded-2xl border border-border/70 bg-card shadow-sm p-6 text-lg font-medium text-foreground leading-relaxed">{about.mission}</p>
          )}
        </div>
        <div className="lg:col-span-5 space-y-5">
          {about.image && (
            <Image src={about.image} alt="Tim SaCMS" width={640} height={420} className="w-full h-auto rounded-2xl border border-border/70 shadow-sm" />
          )}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {facts.map((fact) => (
              <div key={fact.label} className="rounded-2xl border border-border/70 bg-card shadow-sm flex flex-col-reverse justify-end gap-1 p-6">
                <dt className="text-sm text-muted-foreground">{fact.label}</dt>
                <dd className="text-xl font-bold tracking-tight text-foreground">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}
