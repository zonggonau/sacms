import { SectionHeading } from "../section-heading"
import { TemplateGallery } from "../template-gallery"
import type { SectionIntroData, WebsiteTemplateItem } from "../types"

export function TemplatesSection({ templates = [], intro }: { templates?: WebsiteTemplateItem[]; intro?: SectionIntroData | null }) {
  if (templates.length === 0) return null

  return (
    <section id="template" className="border-b border-border scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-10">
        <SectionHeading title={intro?.title} description={intro?.description} />
        <TemplateGallery templates={templates} viewAllHref="/templates" />
      </div>
    </section>
  )
}
