import "server-only";
/** site-settings as a plain object; {} when empty or unreadable. Layouts use
 * this: they show nothing made up, and pages show their own error states.
 * getSiteSettings is cached per request, so every layout can call it. */
export declare function readSiteSettings(): Promise<Record<string, unknown>>;
/** site-accessibility labels, with plain Indonesian defaults. */
export declare function siteLabels(settings: Record<string, unknown>): {
    skip: string;
    primaryNav: string;
    footerNav: string;
    themeSwitcher: string;
    /** Screen-reader note after a link that opens a new tab. */
    newTab: string;
};
export interface SiteIdentity {
    name: string;
    tagline: string;
    logo: string | null;
    logoDark: string | null;
    logoAlt: string;
    logoWidth: number | null;
    mobileLogoWidth: number | null;
    favicon: string | null;
    appleTouchIcon: string | null;
    /** Where the logo links to; same-site path only. */
    homeHref: string;
    /** brand → brand_name: the organisation behind the site (JSON-LD
     * Organization). Falls back to the site name. */
    organization: string;
    /** brand → show_brand_name; null when the editor left it empty. */
    showName: boolean | null;
}
export declare function siteIdentity(settings: Record<string, unknown>): SiteIdentity;
/** Public URL: SITE_URL env wins (a deploy setting), else site-settings →
 * site_url, else the deploy's own production host (Vercel), else localhost.
 * Always http(s), no trailing slash; placeholder hosts are skipped. */
export declare function resolveSiteUrl(settings: Record<string, unknown>): string;
/** site-settings → default_locale as a BCP 47 tag ("id", "en-US"), else "id". */
export declare function siteLocale(settings: Record<string, unknown>): string;
/** seo_title_template ("%s | Brand"), used only when it contains %s. */
export declare function titleTemplate(settings: Record<string, unknown>, brand: string): string | undefined;
/** site-settings → seo (seo-settings): the site's default search and social metadata. */
export declare function siteSeo(settings: Record<string, unknown>): {
    title: string;
    description: string;
    image: string | null;
    noIndex: boolean;
    canonical: string;
    socialTitle: string;
    socialDescription: string;
    socialImageAlt: string;
};
/** Site Settings values the starter had to ignore, as editor-facing hints.
 * Shown only in development (components/sacms/layout/settings-hints.tsx). */
export declare function settingsWarnings(settings: Record<string, unknown>): string[];
