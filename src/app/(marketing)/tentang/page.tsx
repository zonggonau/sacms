import type { Metadata } from "next"
import { PageHeader } from "@/components/landing/section-heading"
import { CtaBanner } from "@/components/landing/sections/cta-banner"
import { getLandingData } from "@/lib/public-api"
import { getSiteUrl } from "@/lib/seo"
import { AboutSection } from "@/components/landing/sections/about-section"
import { TeamSection } from "@/components/landing/sections/team-section"
import { TestimonialsSection } from "@/components/landing/sections/testimonials-section"

export const revalidate = 60

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = getSiteUrl()
  const title = "Tentang SaCMS, dibuat di Nabire, Papua Tengah"
  const description =
    "Siapa yang membuat SaCMS, kenapa dibuat, dan di mana timnya bekerja: Nabire, Papua Tengah."

  return {
    title: { absolute: title },
    description,
    keywords: [
      "Tentang SaCMS",
      "Headless CMS Indonesia",
      "Tim Pengembang SaCMS",
      "Visi Misi SaCMS",
      "Headless CMS Multi-Tenant",
      "Startup Digital Papua Tengah",
    ],
    alternates: {
      canonical: `${siteUrl}/tentang`,
    },
    openGraph: {
      title,
      description,
      url: `${siteUrl}/tentang`,
      siteName: "SaCMS: Smart Content Management System",
      locale: "id_ID",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  }
}

export default async function TentangPage() {
  const { tentangHeader, about, owners, testimonials, cta } = await getLandingData()

  return (
    <main className="flex-1">
      <PageHeader title={tentangHeader.title} description={tentangHeader.description} />
      <AboutSection about={about} />
      <TeamSection owners={owners} />
      <TestimonialsSection testimonials={testimonials} />
      <CtaBanner cta={cta} />
    </main>
  )
}
