import { cn } from "@/lib/utils"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { CARD, SectionHeading } from "../section-heading"
import type { WorkflowStep } from "../types"

export function WorkflowSection({ workflow = [] }: { workflow?: readonly WorkflowStep[] }) {
  if (workflow.length === 0) return null

  return (
    <section id="workflow" className="border-b border-border/60 bg-muted/40 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24 space-y-12">
        <SectionHeading title="Dari workspace kosong sampai website terbit" />
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
          {workflow.map((step, i) => (
            <li key={step.title} className={cn(CARD, "p-6")}>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-lg font-bold text-primary-foreground tabular-nums">
                {step.step || i + 1}
              </span>
              <h3 className="mt-5 text-lg font-bold tracking-tight text-foreground">{step.title}</h3>
              <div
                className="mt-2 text-[15px] text-muted-foreground leading-relaxed [&_p]:mb-0"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(step.description) }}
              />
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
