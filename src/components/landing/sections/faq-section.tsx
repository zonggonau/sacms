"use client"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { FaqItem } from "../types"

export function FaqSection({ faq = [] }: { faq?: readonly FaqItem[] }) {
  if (faq.length === 0) return null

  return (
    <section id="faq" className="border-b border-border scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <SectionHeading className="lg:col-span-4" title="Pertanyaan yang sering muncul" />
        <Accordion type="single" collapsible className="lg:col-span-8 border-t border-border">
          {faq.map((item, i) => (
            <AccordionItem key={i} value={`faq-${i}`} className="border-b border-border last:border-b">
              <AccordionTrigger className="min-h-14 py-4 text-left text-base sm:text-lg font-medium text-foreground hover:no-underline hover:text-primary">
                {item.question}
              </AccordionTrigger>
              <AccordionContent>
                <div
                  className="max-w-2xl pb-2 text-base text-muted-foreground leading-relaxed [&_p]:mb-0"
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
