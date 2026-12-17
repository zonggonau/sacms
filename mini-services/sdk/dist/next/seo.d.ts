import "server-only";
import type { Metadata, MetadataRoute } from "next";
type Data = Record<string, unknown>;
/** "id" → "id_ID", "en-US" → "en_US" for OpenGraph. */
export declare function ogLocale(locale: string): string;
export interface SiteMetadataOptions {
    /** Fallback social image when seo → og_image is empty, e.g. "/og". */
    fallbackImage?: {
        url: string;
        width?: number;
        height?: number;
    };
}
/** Default metadata for app/layout.tsx → generateMetadata(). */
export declare function siteMetadata(settings: Data, options?: SiteMetadataOptions): Metadata;
/** schema.org WebSite + Organization from site-settings, for <JsonLd>. null when the site has no name. */
export declare function siteJsonLd(settings: Data): Data | null;
export interface RobotsOptions {
    /** Paths kept out of search engines. Default: member and auth pages. */
    disallow?: string[];
}
/** app/robots.ts: `export default createRobots()`. Read per request, so SITE_URL and site_url apply at runtime. */
export declare function createRobots(options?: RobotsOptions): () => Promise<MetadataRoute.Robots>;
export interface SitemapCollection {
    /** Content Type slug. */
    type: string;
    /** List route, default `/<type>`. Entries are `<base>/<slug>`. */
    base?: string;
    /** Leave the list page itself out of the sitemap. */
    noListPage?: boolean;
}
export interface SitemapOptions {
    /** Fixed routes besides "/", e.g. ["/cari", "/kontak"]. */
    paths?: string[];
    /** Content Types whose entries get a URL. */
    collections?: (string | SitemapCollection)[];
}
/** app/sitemap.ts: `export default createSitemap({ collections: ["destinasi"] })`. */
export declare function createSitemap(options?: SitemapOptions): () => Promise<MetadataRoute.Sitemap>;
export {};
