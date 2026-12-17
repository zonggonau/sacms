"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readSiteSettings = readSiteSettings;
exports.siteLabels = siteLabels;
exports.siteIdentity = siteIdentity;
exports.resolveSiteUrl = resolveSiteUrl;
exports.siteLocale = siteLocale;
exports.titleTemplate = titleTemplate;
exports.siteSeo = siteSeo;
exports.settingsWarnings = settingsWarnings;
require("server-only");
const content_1 = require("./content");
const links_1 = require("./links");
const sanitize_1 = require("./sanitize");
/** site-settings as a plain object; {} when empty or unreadable. Layouts use
 * this: they show nothing made up, and pages show their own error states.
 * getSiteSettings is cached per request, so every layout can call it. */
async function readSiteSettings() {
    const result = await (0, content_1.getSiteSettings)();
    return result.status === "ok" ? result.data : {};
}
const text = (v) => (typeof v === "string" ? v : "");
/** site-accessibility labels, with plain Indonesian defaults. */
function siteLabels(settings) {
    const a11y = settings.accessibility && typeof settings.accessibility === "object" ? settings.accessibility : {};
    return {
        skip: text(a11y.skip_to_content_label) || "Langsung ke konten",
        primaryNav: text(a11y.primary_navigation_label) || "Utama",
        footerNav: text(a11y.footer_navigation_label) || "Navigasi footer",
        themeSwitcher: text(a11y.theme_switcher_label) || "Tema",
        /** Screen-reader note after a link that opens a new tab. */
        newTab: text(a11y.new_tab_hint) || "(membuka tab baru)",
    };
}
// --- Default SaCMS site-settings model ------------------------------------
// site-settings holds Components: brand (brand-identity), theme, header,
// footer, search (search-box), seo (seo-settings), accessibility,
// language_switcher, plus site_url, default_locale and seo_title_template.
// Older workspaces kept brand-name / tagline / logo / favicon as flat fields;
// those are still read as a fallback.
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
/** A media field (URL string or { url }), http(s) or same-site path only. */
const media = (v) => {
    const s = (0, links_1.mediaUrl)(v)?.trim() ?? "";
    return s && (/^https?:\/\//i.test(s) || s.startsWith("/")) && !s.startsWith("//") ? s : null;
};
const px = (v, min, max) => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : null;
};
function siteIdentity(settings) {
    const b = record(settings.brand);
    const home = text(b.home_href);
    return {
        name: text(b.site_name) || text(b.brand_name) || text(settings["brand-name"]),
        tagline: text(b.tagline) || text(settings.tagline),
        logo: media(b.logo_light) ?? media(settings.logo),
        logoDark: media(b.logo_dark),
        logoAlt: text(b.logo_alt),
        logoWidth: px(b.logo_width, 24, 480),
        mobileLogoWidth: px(b.mobile_logo_width, 24, 320),
        favicon: media(b.favicon) ?? media(settings.favicon),
        appleTouchIcon: media(b.apple_touch_icon),
        homeHref: home.startsWith("/") && !home.startsWith("//") ? home : "/",
        showName: typeof b.show_brand_name === "boolean" ? b.show_brand_name : null,
        organization: text(b.brand_name) || text(b.site_name) || text(settings["brand-name"]),
    };
}
/** Hosts that are never a real site (RFC 2606 / 6761): an editor who left
 * site_url as "https://example.com" must not get canonical URLs there. */
const PLACEHOLDER_HOST = /(^|\.)(example\.(com|net|org)|example|test|invalid|localhost)$/i;
/** Public URL: SITE_URL env wins (a deploy setting), else site-settings →
 * site_url, else the deploy's own production host (Vercel), else localhost.
 * Always http(s), no trailing slash; placeholder hosts are skipped. */
function resolveSiteUrl(settings) {
    const env = process.env.SITE_URL?.trim();
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
    const candidates = [env, text(settings.site_url).trim(), vercel ? `https://${vercel}` : ""];
    for (const [i, candidate] of candidates.entries()) {
        if (!candidate)
            continue;
        try {
            const u = new URL(candidate);
            if (u.protocol !== "http:" && u.protocol !== "https:")
                continue;
            // The SITE_URL env is the developer's own choice (localhost is fine there).
            if (i > 0 && PLACEHOLDER_HOST.test(u.hostname))
                continue;
            return u.origin + u.pathname.replace(/\/+$/, "");
        }
        catch {
            // not a URL: try the next one
        }
    }
    return "http://localhost:3000";
}
/** site-settings → default_locale as a BCP 47 tag ("id", "en-US"), else "id". */
function siteLocale(settings) {
    const v = text(settings.default_locale).trim().replace("_", "-");
    return /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(v) ? v : "id";
}
/** seo_title_template ("%s | Brand"), used only when it contains %s. */
function titleTemplate(settings, brand) {
    const t = text(settings.seo_title_template).trim();
    if (t.includes("%s") && t.length <= 120)
        return t;
    return brand ? `%s · ${brand}` : undefined;
}
/** site-settings → seo (seo-settings): the site's default search and social metadata. */
function siteSeo(settings) {
    const seo = record(settings.seo);
    const meta = record(seo.metadata);
    return {
        title: text(meta.meta_title),
        description: (0, sanitize_1.plainText)(meta.meta_description),
        image: media(meta.og_image),
        noIndex: meta.no_index === true,
        canonical: text(seo.canonical_url),
        socialTitle: text(seo.social_title),
        socialDescription: (0, sanitize_1.plainText)(seo.social_description),
        socialImageAlt: text(seo.social_image_alt),
    };
}
/** Site Settings values the starter had to ignore, as editor-facing hints.
 * Shown only in development (components/sacms/layout/settings-hints.tsx). */
function settingsWarnings(settings) {
    const out = [];
    const siteUrl = text(settings.site_url).trim();
    if (siteUrl) {
        let host = "";
        try {
            const u = new URL(siteUrl);
            host = u.protocol === "http:" || u.protocol === "https:" ? u.hostname : "";
        }
        catch {
            host = "";
        }
        if (!host)
            out.push(`URL Utama Situs (site_url) "${siteUrl}" bukan URL http(s), jadi diabaikan.`);
        else if (PLACEHOLDER_HOST.test(host))
            out.push(`URL Utama Situs (site_url) masih contoh (${host}); isi dengan domain asli situs.`);
    }
    const template = text(settings.seo_title_template).trim();
    if (template && !template.includes("%s"))
        out.push("Pola Judul SEO tidak memuat %s (tempat judul halaman), jadi diabaikan.");
    const home = text(record(settings.brand).home_href).trim();
    if (home && !(home.startsWith("/") && !home.startsWith("//")))
        out.push(`Alamat beranda (home_href) "${home}" harus berupa path seperti "/", jadi logo menuju "/".`);
    const header = record(settings.header);
    const search = record(settings.search);
    const action = text(search.action_path).trim();
    if (header.show_search === true && action && !action.startsWith("/"))
        out.push(`Rute hasil pencarian (action_path) "${action}" harus berupa path; isi "/cari".`);
    const notice = record(settings["cookie-notice"]);
    if (!!text(notice.title).trim() !== !!text(notice.body).trim())
        out.push("Pemberitahuan cookie butuh judul dan isi; tanpa salah satunya banner tidak tampil.");
    return out;
}
