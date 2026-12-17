"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeRichText = sanitizeRichText;
exports.looksHtml = looksHtml;
exports.looksMarkdown = looksMarkdown;
exports.plainText = plainText;
exports.inlineHtml = inlineHtml;
const sanitize_html_1 = __importDefault(require("sanitize-html"));
// Sanitizer for richText (HTML from the SaCMS editor). sanitize-html needs no
// DOM (no jsdom), so it runs on every Node version Next.js supports.
const OPTIONS = {
    allowedTags: [
        ...sanitize_html_1.default.defaults.allowedTags,
        "img", "figure", "figcaption", "picture", "source", "span", "u", "s", "del", "ins", "mark", "sub", "sup", "small",
    ],
    allowedAttributes: {
        "*": ["class", "lang", "dir", "title", "style"],
        // ids only on headings (in-page anchors), to keep DOM clobbering out.
        ...Object.fromEntries(["h1", "h2", "h3", "h4", "h5", "h6"].map((h) => [h, ["id"]])),
        a: ["href", "target", "rel"],
        img: ["src", "srcset", "sizes", "alt", "width", "height", "loading", "decoding"],
        source: ["srcset", "sizes", "type", "media"],
        th: ["colspan", "rowspan", "scope"],
        td: ["colspan", "rowspan"],
        ol: ["start", "reversed", "type"],
    },
    // Only alignment and simple text styling survive inside style="".
    allowedStyles: {
        "*": {
            "text-align": [/^(left|right|center|justify|start|end)$/],
            "font-weight": [/^(normal|bold|[1-9]00)$/],
            "font-style": [/^(normal|italic)$/],
            "text-decoration": [/^(none|underline|line-through)$/],
        },
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["http", "https", "data"] },
    allowProtocolRelative: false,
    transformTags: {
        // A link that opens a new tab must not get window.opener.
        a: (tagName, attribs) => attribs.target === "_blank" ? { tagName, attribs: { ...attribs, rel: "noopener noreferrer" } } : { tagName, attribs },
        // data: URLs only for real image types (no data:text/html, no SVG).
        img: (tagName, attribs) => {
            const src = attribs.src ?? "";
            if (/^\s*data:/i.test(src) && !/^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(src.trim())) {
                const { src: _drop, ...rest } = attribs;
                return { tagName, attribs: rest };
            }
            return { tagName, attribs };
        },
    },
};
function sanitizeRichText(html) {
    return (0, sanitize_html_1.default)(html, OPTIONS);
}
// ---------------------------------------------------------------------------
// Short text fields (textarea, and text fields an editor filled with HTML).
// The SaCMS editor can store a textarea as HTML ("<p>Konten&nbsp;Beranda</p>").
// These helpers render it without showing raw tags.
/** True when a value contains HTML tags or entities. */
function looksHtml(s) {
    return /<\/?[a-z][a-z0-9]*(\s[^<>]*)?\/?>/i.test(s) || /&(nbsp|amp|lt|gt|quot|#\d+|#x[0-9a-f]+);/i.test(s);
}
/** True when a plain string uses Markdown syntax (headings, lists, emphasis, links, code). */
function looksMarkdown(s) {
    return /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s+\S|\d+\.\s+\S|>\s)|\*\*[^*\n]+\*\*|__[^_\n]+__|\[[^\]\n]+\]\([^)\s]+\)|`[^`\n]+`/.test(s);
}
const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (m, e) => {
        const k = e.toLowerCase();
        if (k in ENTITIES)
            return ENTITIES[k];
        const code = k.startsWith("#x") ? parseInt(k.slice(2), 16) : k.startsWith("#") ? parseInt(k.slice(1), 10) : NaN;
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    });
}
/** Plain text of a field: tags removed, entities decoded, whitespace collapsed.
 * For <meta>, alt/title attributes, search summaries and "is it empty" checks. */
function plainText(v) {
    if (typeof v !== "string" || !v)
        return "";
    if (!looksHtml(v))
        return v.replace(/\s+/g, " ").trim();
    const spaced = v.replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>|<br\s*\/?>/gi, " ");
    const text = (0, sanitize_html_1.default)(spaced, { allowedTags: [], allowedAttributes: {} });
    return decodeEntities(text).replace(/\s+/g, " ").trim();
}
const LINE = ["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "li", "figcaption", "tr"];
/** HTML for a short field, safe inside any inline parent (<p>, <span>,
 * <figcaption>…): block tags become <span class="cms-line">, so paragraphs
 * keep their breaks without nesting a <p> in a <p>. Lists, tables, images
 * and scripts are flattened or dropped. */
function inlineHtml(html) {
    const line = (cls) => () => ({ tagName: "span", attribs: { class: cls } });
    const out = (0, sanitize_html_1.default)(html, {
        allowedTags: ["span", "b", "strong", "i", "em", "u", "s", "del", "ins", "mark", "sub", "sup", "small", "code", "a", "br"],
        allowedAttributes: { a: ["href", "target", "rel"], span: ["class"] },
        allowedClasses: { span: ["cms-line", "cms-li", "cms-strong"] },
        allowedSchemes: ["http", "https", "mailto", "tel"],
        allowProtocolRelative: false,
        nonTextTags: ["style", "script", "textarea", "option", "noscript", "img", "svg", "iframe"],
        transformTags: {
            ...Object.fromEntries(LINE.map((t) => [t, line(t === "li" ? "cms-line cms-li" : /^h\d$/.test(t) ? "cms-line cms-strong" : "cms-line")])),
            a: (tagName, attribs) => attribs.target === "_blank" ? { tagName, attribs: { ...attribs, rel: "noopener noreferrer" } } : { tagName, attribs },
        },
    });
    // Drop empty lines ("<p></p>", "<p>&nbsp;</p>") and leading/trailing breaks.
    return out
        .replace(/<span class="cms-line[^"]*">(\s|&nbsp;|<br \/>)*<\/span>/g, "")
        .replace(/^(\s|<br \/>)+|(\s|<br \/>)+$/g, "");
}
