export type ColorMode = "system" | "light" | "dark";
/** Cookie that holds the visitor's own choice. Read on the server so the first
 * paint already has the right theme (no flash, no hydration mismatch). */
export declare const THEME_COOKIE = "theme";
export declare function parseColorMode(value: unknown): ColorMode | null;
/** The site's default: site-settings → default-color-mode, else
 * theme → default_mode, else follow the device. */
export declare function colorMode(settings: Record<string, unknown>): ColorMode;
/**
 * CSS for the brand colors. Light values apply by default; dark values apply
 * when the visitor's device is dark (mode "system") or always (mode "dark").
 * Selectors match globals.css, which switches tokens the same way.
 */
export declare function brandCss(settings: Record<string, unknown>): string;
/**
 * The light-mode brand colors as plain hex values, for places that cannot use
 * CSS variables: the generated Open Graph image and the web app manifest.
 * Flat site-settings fields win over theme → light_palette, like in the CSS.
 * null means "not set": callers use their own neutral default.
 */
export declare function brandColors(settings: Record<string, unknown>): {
    primary: string | null;
    primaryForeground: string | null;
    background: string | null;
    foreground: string | null;
};
