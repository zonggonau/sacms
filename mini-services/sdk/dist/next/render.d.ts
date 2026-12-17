/** richText (HTML from the SaCMS editor), sanitized before it reaches the page. */
export declare function RichText({ html, className }: {
    html: unknown;
    className?: string;
}): import("react").JSX.Element | null;
/** <script type="application/ld+json">, with "<" escaped so CMS text cannot close it. */
export declare function JsonLd({ data }: {
    data: unknown;
}): import("react").JSX.Element | null;
/** True when a field has visible text (an HTML value like "<p></p>" does not). */
export declare function hasText(value: unknown): boolean;
