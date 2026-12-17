export declare function sanitizeRichText(html: string): string;
/** True when a value contains HTML tags or entities. */
export declare function looksHtml(s: string): boolean;
/** True when a plain string uses Markdown syntax (headings, lists, emphasis, links, code). */
export declare function looksMarkdown(s: string): boolean;
/** Plain text of a field: tags removed, entities decoded, whitespace collapsed.
 * For <meta>, alt/title attributes, search summaries and "is it empty" checks. */
export declare function plainText(v: unknown): string;
/** HTML for a short field, safe inside any inline parent (<p>, <span>,
 * <figcaption>…): block tags become <span class="cms-line">, so paragraphs
 * keep their breaks without nesting a <p> in a <p>. Lists, tables, images
 * and scripts are flattened or dropped. */
export declare function inlineHtml(html: string): string;
