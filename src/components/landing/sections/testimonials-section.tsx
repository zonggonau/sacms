import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { TestimonialItem } from "../types"

export function TestimonialsSection({ testimonials = [] }: { testimonials?: readonly TestimonialItem[] }) {
  if (testimonials.length === 0) return null

  return (
    <section id="testimonials" className="border-b border-border scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20 space-y-10">
        <SectionHeading title="Kata pengguna" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-10">
          {testimonials.map((item, i) => (
            <figure key={i} className="space-y-4">
              <blockquote
                className="text-lg text-foreground leading-relaxed [&_p]:mb-0"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.content) }}
              />
              <figcaption className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{item.name}</span>
                {[item.role, item.company].filter(Boolean).map((text) => `, ${text}`).join("")}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}
