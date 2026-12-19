"use client"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { FaqItem } from "../types"

export function FaqSection({ faq = [] }: { faq?: readonly FaqItem[] }) {
  if (faq.length === 0) return null

  return (
    <section id="faq" className="border-b border-border/60 scroll-mt-20">
      <div className="max-w-3xl mx-auto px-5 sm:px-6 py-20 sm:py-28 space-y-12">
        <SectionHeading title="Pertanyaan yang sering muncul" />
        <Accordion type="single" collapsible defaultValue="faq-0" className="space-y-3">
          {faq.map((item, i) => (
            <AccordionItem
              key={i}
              value={`faq-${i}`}
              className="rounded-2xl border border-border/70 bg-card px-5 sm:px-6 shadow-sm last:border-b data-[state=open]:border-primary/40"
            >
              <AccordionTrigger className="min-h-14 items-center py-5 text-left text-base sm:text-lg font-semibold text-foreground hover:no-underline data-[state=open]:text-primary">
                {item.question}
              </AccordionTrigger>
              <AccordionContent>
                <div
                  className="pb-2 text-base text-muted-foreground leading-relaxed [&_p]:mb-0"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.answer) }}
                />
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  )
}
