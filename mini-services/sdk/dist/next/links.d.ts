/** Strict CSS hex color (#rgb, #rrggbb, #rrggbbaa). */
export declare const HEX_COLOR: RegExp;
/** Only same-site paths, anchors, http(s), mailto and tel: never javascript:. */
export declare function safeHref(v: unknown): string | null;
/** http(s) or same-site path only, for media and embeds. */
export declare function safeUrl(v: unknown): string | null;
/** Media fields come back as a plain URL or as an object with `url`. */
export declare function mediaUrl(value: unknown): string | null;
/** JSON for a <script type="application/ld+json">: "<" is escaped so CMS
 * text cannot close the script tag. */
export declare function jsonLdString(data: unknown): string;
