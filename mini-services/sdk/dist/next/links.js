"use strict";
// Link and value guards for CMS data. No Node or React imports: safe in
// client components too.
Object.defineProperty(exports, "__esModule", { value: true });
exports.HEX_COLOR = void 0;
exports.safeHref = safeHref;
exports.safeUrl = safeUrl;
exports.mediaUrl = mediaUrl;
exports.jsonLdString = jsonLdString;
/** Strict CSS hex color (#rgb, #rrggbb, #rrggbbaa). */
exports.HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const str = (v) => (typeof v === "string" ? v : "");
/** Only same-site paths, anchors, http(s), mailto and tel: never javascript:. */
function safeHref(v) {
    const href = str(v).trim();
    if (!href)
        return null;
    if ((href.startsWith("/") && !href.startsWith("//")) || href.startsWith("#"))
        return href;
    return /^(https?:|mailto:|tel:)/i.test(href) ? href : null;
}
/** http(s) or same-site path only, for media and embeds. */
function safeUrl(v) {
    const href = safeHref(v);
    return href && (/^https?:/i.test(href) || href.startsWith("/")) ? href : null;
}
/** Media fields come back as a plain URL or as an object with `url`. */
function mediaUrl(value) {
    if (typeof value === "string" && value.length > 0)
        return value;
    if (value && typeof value === "object" && "url" in value) {
        const url = value.url;
        if (typeof url === "string" && url.length > 0)
            return url;
    }
    return null;
}
/** JSON for a <script type="application/ld+json">: "<" is escaped so CMS
 * text cannot close the script tag. */
function jsonLdString(data) {
    return JSON.stringify(data).replace(/</g, "\\u003c");
}
