"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.THEME_COOKIE = void 0;
exports.parseColorMode = parseColorMode;
exports.colorMode = colorMode;
exports.brandCss = brandCss;
exports.brandColors = brandColors;
const links_1 = require("../links");
function hex(value) {
    return typeof value === "string" && links_1.HEX_COLOR.test(value.trim()) ? value.trim() : null;
}
/** Black or white, whichever reads better on `color` (WCAG relative luminance). */
function readableOn(color) {
    let h = color.slice(1);
    if (h.length === 3 || h.length === 4)
        h = [...h.slice(0, 3)].map((c) => c + c).join("");
    const [r, g, b] = [0, 2, 4].map((i) => {
        const c = Number.parseInt(h.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return luminance > 0.179 ? "#0a0a0a" : "#ffffff";
}
function block(settings, mode) {
    const primary = hex(settings[`primary-color-${mode}`]);
    const secondary = hex(settings[`secondary-color-${mode}`]);
    const text = hex(settings[`text-color-${mode}`]);
    const vars = [];
    if (primary)
        vars.push(`--primary:${primary}`, `--primary-foreground:${readableOn(primary)}`, `--ring:${primary}`);
    if (secondary)
        vars.push(`--muted-foreground:${secondary}`);
    if (text)
        vars.push(`--foreground:${text}`, `--card-foreground:${text}`);
    return vars.join(";");
}
/** Cookie that holds the visitor's own choice. Read on the server so the first
 * paint already has the right theme (no flash, no hydration mismatch). */
exports.THEME_COOKIE = "theme";
function parseColorMode(value) {
    return value === "light" || value === "dark" || value === "system" ? value : null;
}
/** The site's default: site-settings → default-color-mode, else
 * theme → default_mode, else follow the device. */
function colorMode(settings) {
    const theme = settings.theme && typeof settings.theme === "object" ? settings.theme : {};
    return parseColorMode(settings["default-color-mode"]) ?? parseColorMode(theme.default_mode) ?? "system";
}
/**
 * CSS for the brand colors. Light values apply by default; dark values apply
 * when the visitor's device is dark (mode "system") or always (mode "dark").
 * Selectors match globals.css, which switches tokens the same way.
 */
function brandCss(settings) {
    const light = block(settings, "light");
    const dark = block(settings, "dark");
    // The extra `html` makes each rule one step more specific than its
    // counterpart in globals.css, so the brand wins whatever the stylesheet
    // order, and a dark rule still beats the light one.
    let css = "";
    if (light)
        css += `html:root{${light}}`;
    if (dark) {
        css += `html:root[data-theme="dark"]{${dark}}`;
        css += `@media (prefers-color-scheme: dark){html:root:not([data-theme="light"]){${dark}}}`;
    }
    return css;
}
/**
 * The light-mode brand colors as plain hex values, for places that cannot use
 * CSS variables: the generated Open Graph image and the web app manifest.
 * Flat site-settings fields win over theme → light_palette, like in the CSS.
 * null means "not set": callers use their own neutral default.
 */
function brandColors(settings) {
    const theme = settings.theme && typeof settings.theme === "object" ? settings.theme : {};
    const palette = theme.light_palette && typeof theme.light_palette === "object" ? theme.light_palette : {};
    const primary = hex(settings["primary-color-light"]) ?? hex(palette.primary);
    return {
        primary,
        primaryForeground: hex(palette.primary_foreground) ?? (primary ? readableOn(primary) : null),
        background: hex(palette.background),
        foreground: hex(settings["text-color-light"]) ?? hex(palette.foreground),
    };
}
