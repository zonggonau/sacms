import type { Metadata } from "next"
import { PageHeader } from "@/components/landing/section-heading"
import { CtaBanner } from "@/components/landing/sections/cta-banner"
import { getLandingData } from "@/lib/public-api"
import { getSiteUrl } from "@/lib/seo"
import { FeaturesBento } from "@/components/landing/sections/features-bento"
import { SectorsSection } from "@/components/landing/sections/sectors-section"
import { WorkflowSection } from "@/components/landing/sections/workflow-section"

export const revalidate = 60

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = getSiteUrl()
  const title = "Fitur SaCMS: workspace, API, MCP, dan alur persetujuan"
  const description =
    "Daftar fitur SaCMS: workspace terpisah per klien, REST dan GraphQL, server MCP untuk AI agent, persetujuan konten, domain sendiri, dan pembayaran lokal."

  return {
    title: { absolute: title },
    description,
    keywords: [
      "Fitur SaCMS",
      "Headless CMS Multi-Tenant",
      "Dedicated Database Hosting",
      "AI Schema Generator",
      "Dynamic GraphQL API",
      "Custom Domain CMS",
    ],
    alternates: {
      canonical: `${siteUrl}/fitur`,
    },
    openGraph: {
      title,
      description,
      url: `${siteUrl}/fitur`,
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

export default async function FiturPage() {
  const { fiturHeader, features, sectors, workflow, cta } = await getLandingData()

  return (
    <main className="flex-1">
      <PageHeader title={fiturHeader.title} description={fiturHeader.description} />
      <FeaturesBento features={features} />
      <WorkflowSection workflow={workflow} />
      <SectorsSection sectors={sectors} />
      <CtaBanner cta={cta} />
    </main>
  )
}
