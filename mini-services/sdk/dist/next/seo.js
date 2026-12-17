"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ogLocale = ogLocale;
exports.siteMetadata = siteMetadata;
exports.siteJsonLd = siteJsonLd;
exports.createRobots = createRobots;
exports.createSitemap = createSitemap;
require("server-only");
const server_1 = require("next/server");
const content_1 = require("./content");
const site_1 = require("./site");
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const str = (v) => (typeof v === "string" ? v : "");
/** "id" → "id_ID", "en-US" → "en_US" for OpenGraph. */
function ogLocale(locale) {
    const [lang, region] = locale.split("-");
    return `${lang}_${(region ?? (lang === "id" ? "ID" : lang)).toUpperCase()}`;
}
/** Default metadata for app/layout.tsx → generateMetadata(). */
function siteMetadata(settings, options = {}) {
    const id = (0, site_1.siteIdentity)(settings);
    const seo = (0, site_1.siteSeo)(settings);
    const defaultTitle = seo.title || (id.name ? (id.tagline ? `${id.name}: ${id.tagline}` : id.name) : "");
    const description = seo.description || id.tagline || undefined;
    const template = (0, site_1.titleTemplate)(settings, id.name);
    const image = seo.image
        ? { url: seo.image, alt: seo.socialImageAlt || undefined }
        : options.fallbackImage
            ? { ...options.fallbackImage, alt: id.name || undefined }
            : undefined;
    return {
        metadataBase: new URL((0, site_1.resolveSiteUrl)(settings)),
        title: defaultTitle ? (template ? { default: defaultTitle, template } : defaultTitle) : undefined,
        description,
        robots: seo.noIndex ? { index: false } : undefined,
        icons: id.favicon || id.appleTouchIcon
            ? { ...(id.favicon ? { icon: id.favicon } : {}), ...(id.appleTouchIcon ? { apple: id.appleTouchIcon } : {}) }
            : undefined,
        openGraph: {
            siteName: id.name || undefined,
            type: "website",
            locale: ogLocale((0, site_1.siteLocale)(settings)),
            title: seo.socialTitle || undefined,
            description: seo.socialDescription || description,
            ...(image ? { images: [image] } : {}),
        },
        twitter: { card: "summary_large_image" },
    };
}
/** schema.org WebSite + Organization from site-settings, for <JsonLd>. null when the site has no name. */
function siteJsonLd(settings) {
    const id = (0, site_1.siteIdentity)(settings);
    if (!id.name)
        return null;
    const url = (0, site_1.resolveSiteUrl)(settings);
    const footer = obj(settings.footer);
    const contact = obj(footer.contact);
    const sameAs = (Array.isArray(footer.social_links) ? footer.social_links : [])
        .map((s) => str(obj(s).profile_url))
        .filter((u) => /^https:\/\//.test(u));
    const email = str(contact.email);
    return {
        "@context": "https://schema.org",
        "@graph": [
            { "@type": "WebSite", name: id.name, url, inLanguage: (0, site_1.siteLocale)(settings), ...(id.tagline ? { description: id.tagline } : {}) },
            {
                "@type": "Organization",
                name: id.organization || id.name,
                url,
                ...(id.logo ? { logo: id.logo } : {}),
                ...(sameAs.length ? { sameAs } : {}),
                ...(/^[^\s@<>]+@[^\s@<>]+$/.test(email) ? { email } : {}),
            },
        ],
    };
}
/** app/robots.ts: `export default createRobots()`. Read per request, so SITE_URL and site_url apply at runtime. */
function createRobots(options = {}) {
    const disallow = options.disallow ?? ["/dashboard", "/account", "/login", "/register"];
    return async function robots() {
        await (0, server_1.connection)();
        return {
            rules: { userAgent: "*", allow: "/", ...(disallow.length ? { disallow } : {}) },
            sitemap: `${(0, site_1.resolveSiteUrl)(await (0, site_1.readSiteSettings)())}/sitemap.xml`,
        };
    };
}
/** app/sitemap.ts: `export default createSitemap({ collections: ["destinasi"] })`. */
function createSitemap(options = {}) {
    return async function sitemap() {
        await (0, server_1.connection)();
        const base = (0, site_1.resolveSiteUrl)(await (0, site_1.readSiteSettings)());
        const out = [{ url: `${base}/`, changeFrequency: "daily", priority: 1 }];
        for (const p of options.paths ?? []) {
            if (p.startsWith("/") && !p.startsWith("//") && p !== "/")
                out.push({ url: `${base}${p}`, priority: 0.7 });
        }
        const collections = (options.collections ?? []).map((c) => (typeof c === "string" ? { type: c } : c));
        const entries = await Promise.all(collections.map((c) => (0, content_1.entryPaths)(c.type, { base: c.base })));
        collections.forEach((c, i) => {
            if (!c.noListPage)
                out.push({ url: `${base}${(c.base ?? `/${c.type}`).replace(/\/+$/, "")}`, changeFrequency: "daily", priority: 0.8 });
            for (const e of entries[i]) {
                out.push({ url: `${base}${e.path}`, ...(e.updatedAt ? { lastModified: e.updatedAt } : {}), priority: 0.6 });
            }
        });
        return out;
    };
}
