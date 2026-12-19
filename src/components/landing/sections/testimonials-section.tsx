import { Quote } from "lucide-react"
import { cn } from "@/lib/utils"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { CARD, SectionHeading } from "../section-heading"
import type { TestimonialItem } from "../types"

export function TestimonialsSection({ testimonials = [] }: { testimonials?: readonly TestimonialItem[] }) {
  if (testimonials.length === 0) return null

  return (
    <section id="testimonials" className="border-b border-border/60 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24 space-y-12">
        <SectionHeading title="Kata pengguna" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {testimonials.map((item, i) => (
            <figure key={i} className={cn(CARD, "flex flex-col justify-between gap-6 p-7")}>
              <div>
                <Quote className="h-7 w-7 text-primary/30" aria-hidden />
                <blockquote
                  className="mt-4 text-base text-foreground leading-relaxed [&_p]:mb-0"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.content) }}
                />
              </div>
              <figcaption className="border-t border-border/60 pt-4 text-sm text-muted-foreground">
                <span className="block font-semibold text-foreground">{item.name}</span>
                {[item.role, item.company].filter(Boolean).join(", ")}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}
