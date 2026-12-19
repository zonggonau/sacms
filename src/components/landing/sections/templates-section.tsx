import { SectionHeading } from "../section-heading"
import { TemplateGallery } from "../template-gallery"
import type { SectionIntroData, WebsiteTemplateItem } from "../types"

export function TemplatesSection({ templates = [], intro }: { templates?: WebsiteTemplateItem[]; intro?: SectionIntroData | null }) {
  if (templates.length === 0) return null

  return (
    <section id="template" className="border-b border-border/60 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-28 space-y-12">
        <SectionHeading title={intro?.title} description={intro?.description} />
        <TemplateGallery templates={templates} viewAllHref="/templates" />
      </div>
    </section>
  )
}
