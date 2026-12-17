import "server-only"
import type { Metadata, MetadataRoute } from "next"
import { connection } from "next/server"
import { entryPaths } from "./content"
import { readSiteSettings, resolveSiteUrl, siteIdentity, siteLocale, siteSeo, titleTemplate } from "./site"

// Site-wide SEO from site-settings in the default SaCMS model: metadata,
// JSON-LD, robots.txt and sitemap.xml. Pages override metadata as usual.

type Data = Record<string, unknown>
const obj = (v: unknown): Data => (v && typeof v === "object" && !Array.isArray(v) ? (v as Data) : {})
const str = (v: unknown) => (typeof v === "string" ? v : "")

/** "id" → "id_ID", "en-US" → "en_US" for OpenGraph. */
export function ogLocale(locale: string): string {
  const [lang, region] = locale.split("-")
  return `${lang}_${(region ?? (lang === "id" ? "ID" : lang)).toUpperCase()}`
}

export interface SiteMetadataOptions {
  /** Fallback social image when seo → og_image is empty, e.g. "/og". */
  fallbackImage?: { url: string; width?: number; height?: number }
}

/** Default metadata for app/layout.tsx → generateMetadata(). */
export function siteMetadata(settings: Data, options: SiteMetadataOptions = {}): Metadata {
  const id = siteIdentity(settings)
  const seo = siteSeo(settings)
  const defaultTitle = seo.title || (id.name ? (id.tagline ? `${id.name}: ${id.tagline}` : id.name) : "")
  const description = seo.description || id.tagline || undefined
  const template = titleTemplate(settings, id.name)
  const image = seo.image
    ? { url: seo.image, alt: seo.socialImageAlt || undefined }
    : options.fallbackImage
      ? { ...options.fallbackImage, alt: id.name || undefined }
      : undefined
  return {
    metadataBase: new URL(resolveSiteUrl(settings)),
    title: defaultTitle ? (template ? { default: defaultTitle, template } : defaultTitle) : undefined,
    description,
    robots: seo.noIndex ? { index: false } : undefined,
    icons:
      id.favicon || id.appleTouchIcon
        ? { ...(id.favicon ? { icon: id.favicon } : {}), ...(id.appleTouchIcon ? { apple: id.appleTouchIcon } : {}) }
        : undefined,
    openGraph: {
      siteName: id.name || undefined,
      type: "website",
      locale: ogLocale(siteLocale(settings)),
      title: seo.socialTitle || undefined,
      description: seo.socialDescription || description,
      ...(image ? { images: [image] } : {}),
    },
    twitter: { card: "summary_large_image" },
  }
}

/** schema.org WebSite + Organization from site-settings, for <JsonLd>. null when the site has no name. */
export function siteJsonLd(settings: Data): Data | null {
  const id = siteIdentity(settings)
  if (!id.name) return null
  const url = resolveSiteUrl(settings)
  const footer = obj(settings.footer)
  const contact = obj(footer.contact)
  const sameAs = (Array.isArray(footer.social_links) ? footer.social_links : [])
    .map((s) => str(obj(s).profile_url))
    .filter((u) => /^https:\/\//.test(u))
  const email = str(contact.email)
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: id.name, url, inLanguage: siteLocale(settings), ...(id.tagline ? { description: id.tagline } : {}) },
      {
        "@type": "Organization",
        name: id.organization || id.name,
        url,
        ...(id.logo ? { logo: id.logo } : {}),
        ...(sameAs.length ? { sameAs } : {}),
        ...(/^[^\s@<>]+@[^\s@<>]+$/.test(email) ? { email } : {}),
      },
    ],
  }
}

export interface RobotsOptions {
  /** Paths kept out of search engines. Default: member and auth pages. */
  disallow?: string[]
}

/** app/robots.ts: `export default createRobots()`. Read per request, so SITE_URL and site_url apply at runtime. */
export function createRobots(options: RobotsOptions = {}): () => Promise<MetadataRoute.Robots> {
  const disallow = options.disallow ?? ["/dashboard", "/account", "/login", "/register"]
  return async function robots() {
    await connection()
    return {
      rules: { userAgent: "*", allow: "/", ...(disallow.length ? { disallow } : {}) },
      sitemap: `${resolveSiteUrl(await readSiteSettings())}/sitemap.xml`,
    }
  }
}

export interface SitemapCollection {
  /** Content Type slug. */
  type: string
  /** List route, default `/<type>`. Entries are `<base>/<slug>`. */
  base?: string
  /** Leave the list page itself out of the sitemap. */
  noListPage?: boolean
}

export interface SitemapOptions {
  /** Fixed routes besides "/", e.g. ["/cari", "/kontak"]. */
  paths?: string[]
  /** Content Types whose entries get a URL. */
  collections?: (string | SitemapCollection)[]
}

/** app/sitemap.ts: `export default createSitemap({ collections: ["destinasi"] })`. */
export function createSitemap(options: SitemapOptions = {}): () => Promise<MetadataRoute.Sitemap> {
  return async function sitemap() {
    await connection()
    const base = resolveSiteUrl(await readSiteSettings())
    const out: MetadataRoute.Sitemap = [{ url: `${base}/`, changeFrequency: "daily", priority: 1 }]
    for (const p of options.paths ?? []) {
      if (p.startsWith("/") && !p.startsWith("//") && p !== "/") out.push({ url: `${base}${p}`, priority: 0.7 })
    }
    const collections = (options.collections ?? []).map((c) => (typeof c === "string" ? { type: c } : c))
    const entries = await Promise.all(collections.map((c) => entryPaths(c.type, { base: c.base })))
    collections.forEach((c, i) => {
      if (!c.noListPage) out.push({ url: `${base}${(c.base ?? `/${c.type}`).replace(/\/+$/, "")}`, changeFrequency: "daily", priority: 0.8 })
      for (const e of entries[i]) {
        out.push({ url: `${base}${e.path}`, ...(e.updatedAt ? { lastModified: e.updatedAt } : {}), priority: 0.6 })
      }
    })
    return out
  }
}
