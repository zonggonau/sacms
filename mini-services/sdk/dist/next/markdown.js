"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.Markdown = Markdown;
exports.CmsText = CmsText;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_markdown_1 = __importDefault(require("react-markdown"));
const sanitize_1 = require("./sanitize");
// Needs the optional peer dependency react-markdown.
/** A markdown field (raw Markdown source). Raw HTML inside it is not rendered. */
function Markdown({ source, className }) {
    if (typeof source !== "string" || !source.trim())
        return null;
    return ((0, jsx_runtime_1.jsx)("div", { className: className ?? "cms-markdown", children: (0, jsx_runtime_1.jsx)(react_markdown_1.default, { children: source }) }));
}
const line = ({ children }) => (0, jsx_runtime_1.jsx)("span", { className: "cms-line", children: children });
const MD = {
    p: line, h1: line, h2: line, h3: line, h4: line, h5: line, h6: line, blockquote: line, pre: line,
    li: ({ children }) => (0, jsx_runtime_1.jsx)("span", { className: "cms-line cms-li", children: children }),
    ul: ({ children }) => (0, jsx_runtime_1.jsx)(jsx_runtime_1.Fragment, { children: children }),
    ol: ({ children }) => (0, jsx_runtime_1.jsx)(jsx_runtime_1.Fragment, { children: children }),
    img: () => null,
    hr: () => null,
};
/**
 * A short CMS field (textarea, or a text field that holds HTML or Markdown),
 * safe inside any parent including <p>. The SaCMS editor can store a
 * textarea as HTML ("<p>Konten&nbsp;Beranda</p>"):
 * - HTML is sanitized; each paragraph becomes <span class="cms-line">.
 * - Markdown renders with the same inline-safe elements.
 * - Plain text keeps its line breaks (style .cms-text-plain with white-space: pre-line).
 */
function CmsText({ value, className }) {
    const s = typeof value === "string" ? value.trim() : "";
    if (!s)
        return null;
    const cls = className ? `cms-text ${className}` : "cms-text";
    if ((0, sanitize_1.looksHtml)(s)) {
        const html = (0, sanitize_1.inlineHtml)(s);
        return html ? (0, jsx_runtime_1.jsx)("span", { className: cls, dangerouslySetInnerHTML: { __html: html } }) : null;
    }
    if ((0, sanitize_1.looksMarkdown)(s)) {
        return ((0, jsx_runtime_1.jsx)("span", { className: cls, children: (0, jsx_runtime_1.jsx)(react_markdown_1.default, { components: MD, children: s }) }));
    }
    return (0, jsx_runtime_1.jsx)("span", { className: `${cls} cms-text-plain`, style: { whiteSpace: "pre-line" }, children: s });
}
