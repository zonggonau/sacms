type Data = Record<string, unknown>;
export interface ThemeOutput {
    /** Rules for the <style> tag. Empty when nothing is set. */
    css: string;
    /** Google Fonts families to load (validated names). */
    fonts: string[];
    /** Default look for CMS buttons, from button_style.variant / .size
     * (passed to <Button> as props, so sizes stay those of the design system). */
    button: {
        variant: "default" | "outline" | "ghost" | null;
        size: "sm" | "default" | "lg" | null;
    };
}
export declare function readTheme(settings: Data): Data;
export declare function themeCss(settings: Data): ThemeOutput;
/** Google Fonts stylesheet URL for the validated family names. */
export declare function googleFontsHref(fonts: string[]): string | null;
export {};
