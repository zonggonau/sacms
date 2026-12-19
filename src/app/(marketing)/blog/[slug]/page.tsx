import { notFound } from "next/navigation"
import Link from "next/link"
import type { Metadata } from "next"
import { getLandingData } from "@/lib/public-api"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { type BlogPost } from "@/components/blog/blog-explorer"
import { getSiteUrl, SEO_CONFIG, generateBlogPostJsonLd } from "@/lib/seo"

// ISR: Individual blog articles rebuild every 1 hour.
export const revalidate = 3600

// Pre-generate known article slugs at build time for instant first load.
export async function generateStaticParams() {
  try {
    const data = await getLandingData()
    const blogs: BlogPost[] = data.blogs || []
    return blogs.map((b) => ({
      slug: b.slug || b.id || b.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
    }))
  } catch {
    return []
  }
}

interface BlogDetailPageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: BlogDetailPageProps): Promise<Metadata> {
  const { slug } = await params
  const data = await getLandingData()
  const blogs: BlogPost[] = data.blogs || []
  const siteUrl = getSiteUrl()
  const articleUrl = `${siteUrl}/blog/${slug}`
  
  const post = blogs.find(
    (b) => (b.slug || b.id || b.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")) === slug
  )

  if (!post) {
    return {
      title: { absolute: "Artikel Tidak Ditemukan | SaCMS" },
      description: "Artikel yang Anda cari tidak ditemukan atau sudah dipindahkan.",
      robots: { index: false, follow: true },
    }
  }

  const cleanDescription = post.excerpt || (post.content ? post.content.replace(/<[^>]*>/g, "").slice(0, 160) + "..." : "Baca artikel lengkap di SaCMS Blog.")
  const ogImages = post.cover_image 
    ? [{ url: post.cover_image, width: 1200, height: 630, alt: post.title }] 
    : [{ url: `${siteUrl}/og-image.png`, width: 1200, height: 630, alt: post.title }]

  return {
    title: { absolute: `${post.title} | SaCMS Blog` },
    description: cleanDescription,
    keywords: [
      post.category || "Headless CMS",
      "SaCMS Blog",
      "Smart Content Management System",
      "Headless CMS"
    ],
    alternates: {
      canonical: articleUrl,
    },
    openGraph: {
      title: post.title,
      description: cleanDescription,
      url: articleUrl,
      siteName: "SaCMS: Smart Content Management System",
      type: "article",
      locale: "id_ID",
      publishedTime: post.date,
      authors: [post.author || "Tim SaCMS"],
      section: post.category || "Technology",
      images: ogImages,
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: cleanDescription,
      images: post.cover_image ? [post.cover_image] : [`${siteUrl}/og-image.png`],
      creator: SEO_CONFIG.social.twitter,
    },
  }
}

export default async function BlogDetailPage({ params }: BlogDetailPageProps) {
  const { slug } = await params
  const data = await getLandingData()
  const blogs: BlogPost[] = data.blogs || []
  const siteUrl = getSiteUrl()

  const post = blogs.find(
    (b) => (b.slug || b.id || b.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")) === slug
  )

  if (!post) {
    notFound()
  }

  const articleJsonLd = generateBlogPostJsonLd({
    title: post.title,
    slug,
    excerpt: post.excerpt,
    content: post.content,
    date: post.date,
    author: post.author,
    authorAvatar: post.author_avatar,
    coverImage: post.cover_image,
    category: post.category,
  })

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Beranda",
        "item": siteUrl
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "Blog",
        "item": `${siteUrl}/blog`
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": post.title,
        "item": `${siteUrl}/blog/${slug}`
      }
    ]
  }

  const relatedPosts = blogs.filter((b) => b !== post).slice(0, 3)

  return (
    <>
      {/* Schema.org Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd).replace(/</g, "\\u003c") }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, "\\u003c") }}
      />

      <main className="flex-1">
        <article className="max-w-3xl mx-auto px-5 sm:px-6 py-10 sm:py-16">
          <Link href="/blog" className="inline-flex min-h-11 items-center text-base text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Semua artikel
          </Link>

          <h1 className="mt-4 text-3xl sm:text-5xl font-bold tracking-tight leading-tight text-foreground text-balance">{post.title}</h1>
          <p className="mt-4 text-base text-muted-foreground">
            {[post.author || "Tim SaCMS", post.date, post.read_time, post.category].filter(Boolean).join(", ")}
          </p>

          {post.cover_image && (
            <img src={post.cover_image} alt="" className="mt-8 w-full max-h-[460px] rounded-2xl border border-border/70 shadow-sm object-cover" />
          )}

          {post.content ? (
            <div
              className="mt-10 prose prose-lg prose-neutral dark:prose-invert max-w-none prose-headings:font-bold prose-headings:tracking-tight prose-a:text-primary prose-pre:overflow-x-auto"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(post.content) }}
            />
          ) : (
            <p className="mt-10 text-lg leading-relaxed">{post.excerpt}</p>
          )}
        </article>

        {relatedPosts.length > 0 && (
          <section className="border-t border-border">
            <div className="max-w-3xl mx-auto px-5 sm:px-6 py-12">
              <h2 className="text-xl font-semibold tracking-tight text-foreground">Artikel lain</h2>
              <ul className="mt-4 divide-y divide-border border-y border-border">
                {relatedPosts.map((other) => {
                  const otherSlug = other.slug || other.id || other.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
                  return (
                    <li key={otherSlug}>
                      <Link href={`/blog/${otherSlug}`} className="block py-4 text-base font-medium text-foreground hover:underline underline-offset-4">
                        {other.title}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          </section>
        )}
      </main>
    </>
  )
}
