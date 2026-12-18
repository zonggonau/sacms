import type { Metadata } from "next"
import { getLandingData } from "@/lib/public-api"
import { BlogExplorer, type BlogPost } from "@/components/blog/blog-explorer"
import { PageHeader } from "@/components/landing/section-heading"
import { getSiteUrl, SEO_CONFIG } from "@/lib/seo"

// ISR: Blog list rebuilds every 30 minutes. getLandingData() queries DB directly.
export const revalidate = 1800

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = getSiteUrl()
  const blogUrl = `${siteUrl}/blog`
  const title = "Blog SaCMS"
  const description =
    "Panduan memakai SaCMS dan catatan teknis dari tim yang membuatnya."

  return {
    title: { absolute: title },
    description,
    keywords: ["SaCMS", "Blog SaCMS", "Headless CMS", "REST API", "GraphQL", "Model Context Protocol"],
    alternates: {
      canonical: blogUrl,
    },
    openGraph: {
      title,
      description,
      url: blogUrl,
      siteName: "SaCMS: Smart Content Management System",
      locale: "id_ID",
      type: "website",
      images: [
        {
          url: `${siteUrl}/og-image.png`,
          width: 1200,
          height: 630,
          alt: "Blog SaCMS",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`${siteUrl}/og-image.png`],
      creator: SEO_CONFIG.social.twitter,
    },
  }
}

export default async function BlogPage() {
  const data = await getLandingData()
  const blogs: BlogPost[] = data.blogs || []
  const siteUrl = getSiteUrl()

  const blogCollectionJsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${siteUrl}/blog`,
    "name": "Blog SaCMS",
    "description": "Panduan memakai SaCMS dan catatan teknis dari tim yang membuatnya.",
    "url": `${siteUrl}/blog`,
    "publisher": {
      "@type": "Organization",
      "name": "SaCMS: Smart Content Management System",
      "logo": {
        "@type": "ImageObject",
        "url": `${siteUrl}/favicon-512.png`
      }
    },
    "hasPart": blogs.map((b) => {
      const slug = b.slug || b.id || b.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
      return {
        "@type": "BlogPosting",
        "headline": b.title,
        "url": `${siteUrl}/blog/${slug}`,
        "description": b.excerpt,
        "datePublished": b.date
      }
    })
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(blogCollectionJsonLd).replace(/</g, "\\u003c") }}
      />

      <main className="flex-1">
        <PageHeader title="Blog" description="Catatan dan panduan dari tim SaCMS." />
        <div className="max-w-6xl mx-auto px-5 sm:px-6 py-12 sm:py-16">
          <BlogExplorer initialPosts={blogs} />
        </div>
      </main>
    </>
  )
}
