"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RichText = RichText;
exports.JsonLd = JsonLd;
exports.hasText = hasText;
const jsx_runtime_1 = require("react/jsx-runtime");
const sanitize_1 = require("./sanitize");
const links_1 = require("./links");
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
/** True when a field has visible text (an HTML value like "<p></p>" does not). */
function hasText(value) {
    return (0, sanitize_1.plainText)(value) !== "";
}
