/** A markdown field (raw Markdown source). Raw HTML inside it is not rendered. */
export declare function Markdown({ source, className }: {
    source: unknown;
    className?: string;
}): import("react").JSX.Element | null;
/**
 * A short CMS field (textarea, or a text field that holds HTML or Markdown),
 * safe inside any parent including <p>. The SaCMS editor can store a
 * textarea as HTML ("<p>Konten&nbsp;Beranda</p>"):
 * - HTML is sanitized; each paragraph becomes <span class="cms-line">.
 * - Markdown renders with the same inline-safe elements.
 * - Plain text keeps its line breaks (style .cms-text-plain with white-space: pre-line).
 */
export declare function CmsText({ value, className }: {
    value: unknown;
    className?: string;
}): import("react").JSX.Element | null;
