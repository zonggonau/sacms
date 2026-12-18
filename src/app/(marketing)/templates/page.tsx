import type { Metadata } from "next"
import Link from "next/link"
import { PageHeader } from "@/components/landing/section-heading"
import { db } from "@/lib/database"
import { getLandingData } from "@/lib/public-api"
import { getSiteUrl, SEO_CONFIG } from "@/lib/seo"
import { TemplatesInfinite } from "./templates-infinite"

const PAGE_SIZE = 21 // 3 columns x 7 rows

export const dynamic = "force-dynamic" // Query DB at request time, skip prerendering

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = getSiteUrl()
  const title = "Template website SaCMS"
  const description =
    "Website yang bisa langsung dipakai. Buka demonya, lalu terapkan ke workspace SaCMS Anda lengkap dengan tipe kontennya."

  return {
    title: { absolute: title },
    description,
    keywords: [...SEO_CONFIG.keywords, "Template Website CMS", "Galeri Template SaCMS"],
    alternates: { canonical: `${siteUrl}/templates` },
    openGraph: {
      title,
      description,
      url: `${siteUrl}/templates`,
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

export default async function TemplatesPage() {
  const [rows, landingData] = await Promise.all([
    db.websiteTemplate.findMany({
      where: { published: true, deletedAt: null, isStarter: false },
      select: { id: true, name: true, slug: true, icon: true, description: true, demoUrl: true },
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE + 1,
    }),
    getLandingData(),
  ])
  const intro = landingData.templatesIntro
  const hasMore = rows.length > PAGE_SIZE
  const templates = rows.slice(0, PAGE_SIZE).map((t) => ({
    id: t.id,
    name: t.name,
    slug: t.slug,
    icon: t.icon,
    description: t.description || "",
    demoUrl: t.demoUrl || null,
  }))

  return (
    <main className="flex-1">
      <PageHeader title={intro.title} description={intro.description} />

      <section className="max-w-6xl mx-auto px-5 sm:px-6 py-12 sm:py-16">
        {templates.length === 0 ? (
          <p className="text-base text-muted-foreground">
            Belum ada template yang terbit.{" "}
            <Link href="/register" className="font-medium text-primary underline underline-offset-4">
              Buat workspace kosong
            </Link>
          </p>
        ) : (
          <TemplatesInfinite initialTemplates={templates} initialHasMore={hasMore} />
        )}
      </section>
    </main>
  )
}
