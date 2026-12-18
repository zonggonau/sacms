/** richText (HTML from the SaCMS editor), sanitized before it reaches the page. */
export declare function RichText({ html, className }: {
    html: unknown;
    className?: string;
}): import("react").JSX.Element | null;
/** <script type="application/ld+json">, with "<" escaped so CMS text cannot close it. */
export declare function JsonLd({ data }: {
    data: unknown;
}): import("react").JSX.Element | null;
/**
 * Brand colors and theme from site-settings as one <style> tag (`brandCss`,
 * then `themeCss`, so an explicit theme palette wins). Both validate every
 * value, so this is the one place a template needs raw style injection and it
 * does not have to write dangerouslySetInnerHTML itself. Load `themeCss(...).fonts`
 * separately if you want custom Google Fonts.
 */
export declare function ThemeStyle({ settings }: {
    settings: Record<string, unknown> | null | undefined;
}): import("react").JSX.Element | null;
/** True when a field has visible text (an HTML value like "<p></p>" does not). */
export declare function hasText(value: unknown): boolean;
