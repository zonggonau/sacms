import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { WorkflowStep } from "../types"

export function WorkflowSection({ workflow = [] }: { workflow?: readonly WorkflowStep[] }) {
  if (workflow.length === 0) return null

  return (
    <section id="workflow" className="border-b border-border bg-muted/40 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <SectionHeading className="lg:col-span-4" title="Dari workspace kosong sampai website terbit" />
        <ol className="lg:col-span-7 lg:col-start-6 space-y-8">
          {workflow.map((step, i) => (
            <li key={step.title} className="grid grid-cols-[2rem_1fr] gap-x-3">
              <span className="text-lg font-semibold text-primary tabular-nums">{step.step || i + 1}</span>
              <div>
                <h3 className="text-lg font-semibold text-foreground">{step.title}</h3>
                <div
                  className="mt-1 text-base text-muted-foreground leading-relaxed [&_p]:mb-0"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(step.description) }}
                />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
