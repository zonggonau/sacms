/**
 * SaCMS — SEO, Metadata & JSON-LD Structured Data Utilities
 * Brand: SaCMS (Smart Content Management System)
 * Motto: Build smarter. Manage easier. Scale faster.
 */

export function getSiteUrl(): string {
  const configured = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_URL
  // CI builds with NEXTAUTH_URL=http://localhost:3000, and prerendered pages
  // would carry that address into production.
  const isLocal = /\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)([:/]|$)/.test(configured ?? "")
  const envUrl = process.env.NODE_ENV === "production" && isLocal ? undefined : configured
  if (!envUrl) return "https://sacms.cloud"
  if (envUrl.startsWith("http://") || envUrl.startsWith("https://")) return envUrl.replace(/\/$/, "")
  return `https://${envUrl.replace(/\/$/, "")}`
}

export const SEO_CONFIG = {
  brandName: "SaCMS",
  brandDetail: "Smart Content Management System",
  slogan: "Build smarter. Manage easier. Scale faster.",
  defaultTitle: "SaCMS: headless CMS untuk banyak website klien",
  defaultDescription: "SaCMS (Smart Content Management System) adalah headless CMS untuk mengelola banyak website dari satu akun: workspace terpisah per klien, REST dan GraphQL, server MCP untuk AI agent, dan domain sendiri. Dibuat di Nabire, Papua Tengah.",
  keywords: [
    "SaCMS",
    "Smart Content Management System",
    "Headless CMS",
    "Multi-Tenant Headless CMS",
    "Dynamic GraphQL",
    "Model Context Protocol",
    "MCP Server",
    "Strapi Alternative",
    "Custom Domain CMS",
    "Automated Billing CMS",
    "Multi-Locale Headless CMS",
    "SaaS Headless CMS",
    "Startup Digital Papua",
    "CMS Buatan Papua Tengah",
    "Startup Teknologi Nabire"
  ],
  social: {
    twitter: "@sacms_cloud",
  }
}

/**
 * Generate JSON-LD for Organization & SoftwareApplication
 */
export function generatePlatformJsonLd() {
  const baseUrl = getSiteUrl()

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${baseUrl}/#organization`,
        "name": "SaCMS: Smart Content Management System",
        "url": baseUrl,
        "logo": {
          "@type": "ImageObject",
          "@id": `${baseUrl}/#logo`,
          "url": `${baseUrl}/favicon-512.png`,
          "caption": "SaCMS Logo"
        },
        "description": SEO_CONFIG.defaultDescription,
        "slogan": SEO_CONFIG.slogan,
        "contactPoint": {
          "@type": "ContactPoint",
          "telephone": "+62-821-9922-0551",
          "contactType": "customer service",
          "areaServed": "ID",
          "availableLanguage": ["Indonesian", "English"]
        }
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${baseUrl}/#software`,
        "name": "SaCMS",
        "alternateName": "Smart Content Management System",
        "applicationCategory": "BusinessApplication, DeveloperApplication",
        "operatingSystem": "Cloud",
        "url": baseUrl,
        "description": SEO_CONFIG.defaultDescription,
        "offers": {
          "@type": "Offer",
          "price": "0",
          "priceCurrency": "IDR",
          "description": "Free plan, with paid workspace plans"
        },
        "featureList": [
          "Separate workspace for each website: content, media, team members and API keys",
          "REST and GraphQL content API generated from the workspace schema",
          "Model Context Protocol (MCP) server for AI agents, with OAuth",
          "Content in Indonesian, English and one regional language",
          "Content approval workflow with roles, permissions and an audit log",
          "Custom domains with automatic HTTPS",
          "Member registration and login for the published website",
          "Payment by QRIS, virtual account, e-wallet or card through Midtrans"
        ],
        "author": {
          "@id": `${baseUrl}/#organization`
        }
      }
    ]
  }
}

/**
 * Generate JSON-LD for FAQs
 */
export function generateFaqJsonLd(faqs: Array<{ question?: string | null; answer?: string | null }>) {
  if (!faqs || faqs.length === 0) return null

  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": faqs.map((faq) => ({
      "@type": "Question",
      "name": faq.question ?? "",
      "acceptedAnswer": {
        "@type": "Answer",
        "text": (faq.answer ?? "").replace(/<[^>]*>/g, "")
      }
    }))
  }
}

/**
 * Generate JSON-LD for BlogPosting
 */
export function generateBlogPostJsonLd(post: {
  title: string
  slug: string
  excerpt?: string
  content?: string
  date?: string
  author?: string
  authorAvatar?: string
  coverImage?: string
  category?: string
}) {
  const baseUrl = getSiteUrl()
  const postUrl = `${baseUrl}/blog/${post.slug}`

  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": postUrl,
    "mainEntityOfPage": {
      "@type": "WebPage",
      "@id": postUrl
    },
    "headline": post.title,
    "description": post.excerpt || post.title,
    "image": post.coverImage ? [post.coverImage] : [`${baseUrl}/og-image.png`],
    "datePublished": post.date || new Date().toISOString(),
    "dateModified": post.date || new Date().toISOString(),
    "articleSection": post.category || "Technology",
    "author": {
      "@type": "Person",
      "name": post.author || "Tim SaCMS"
    },
    "publisher": {
      "@type": "Organization",
      "name": "SaCMS: Smart Content Management System",
      "logo": {
        "@type": "ImageObject",
        "url": `${baseUrl}/favicon-512.png`
      }
    }
  }
}

/**
 * Generate JSON-LD for Documentation / TechArticle
 */
export function generateDocsJsonLd() {
  const baseUrl = getSiteUrl()
  const docsUrl = `${baseUrl}/docs`

  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    "@id": docsUrl,
    "headline": "SaCMS API & Model Context Protocol (MCP) Documentation",
    "description": "Documentation for SaCMS REST API, Dynamic GraphQL, TypeScript SDK, and MCP Server for AI Coding Assistants.",
    "url": docsUrl,
    "author": {
      "@type": "Organization",
      "name": "SaCMS Engineering Team"
    },
    "publisher": {
      "@type": "Organization",
      "name": "SaCMS: Smart Content Management System",
      "logo": {
        "@type": "ImageObject",
        "url": `${baseUrl}/favicon-512.png`
      }
    }
  }
}
