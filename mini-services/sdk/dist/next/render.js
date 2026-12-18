"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RichText = RichText;
exports.JsonLd = JsonLd;
exports.ThemeStyle = ThemeStyle;
exports.hasText = hasText;
const jsx_runtime_1 = require("react/jsx-runtime");
const sanitize_1 = require("./sanitize");
const links_1 = require("./links");
const settings_1 = require("./theme/settings");
const brand_1 = require("./theme/brand");
// Unstyled render helpers for CMS values. Styling is the template's job:
// pass className. These are the only places a template needs
// dangerouslySetInnerHTML for CMS data.
/** richText (HTML from the SaCMS editor), sanitized before it reaches the page. */
function RichText({ html, className }) {
    const clean = typeof html === "string" && html ? (0, sanitize_1.sanitizeRichText)(html) : "";
    if (!clean)
        return null;
    return (0, jsx_runtime_1.jsx)("div", { className: className ?? "cms-rich-text", dangerouslySetInnerHTML: { __html: clean } });
}
/** <script type="application/ld+json">, with "<" escaped so CMS text cannot close it. */
function JsonLd({ data }) {
    if (!data)
        return null;
    return (0, jsx_runtime_1.jsx)("script", { type: "application/ld+json", dangerouslySetInnerHTML: { __html: (0, links_1.jsonLdString)(data) } });
}
/**
 * Brand colors and theme from site-settings as one <style> tag (`brandCss`,
 * then `themeCss`, so an explicit theme palette wins). Both validate every
 * value, so this is the one place a template needs raw style injection and it
 * does not have to write dangerouslySetInnerHTML itself. Load `themeCss(...).fonts`
 * separately if you want custom Google Fonts.
 */
function ThemeStyle({ settings }) {
    const data = settings ?? {};
    const css = (0, brand_1.brandCss)(data) + (0, settings_1.themeCss)(data).css;
    if (!css)
        return null;
    return (0, jsx_runtime_1.jsx)("style", { dangerouslySetInnerHTML: { __html: css } });
}
/** True when a field has visible text (an HTML value like "<p></p>" does not). */
function hasText(value) {
    return (0, sanitize_1.plainText)(value) !== "";
}
