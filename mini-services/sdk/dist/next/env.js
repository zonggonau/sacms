"use strict";
// Reads SaCMS settings from the environment. Nothing throws here: a missing
// value is reported back so the page can show a clear message instead of a
// blank screen or a crash during build.
//
// No "server-only" import on purpose: proxy.ts reads this too. Tokens and
// secrets must never be prefixed NEXT_PUBLIC_, so they never reach the
// browser bundle.
Object.defineProperty(exports, "__esModule", { value: true });
exports.readEnv = readEnv;
exports.siteUrl = siteUrl;
function first(source, keys) {
    for (const key of keys) {
        const value = source[key]?.trim();
        if (value)
            return value;
    }
    return "";
}
// The SDK wants the host only. Accept a full API URL too
// (https://host/api/public/<tenant>) and cut it back to the host.
function toBaseUrl(raw) {
    return raw.replace(/\/api\/public(\/.*)?$/, "").replace(/\/+$/, "");
}
function readEnv(source = process.env) {
    // Each setting has a starter name and the name SaCMS injects on deploy
    // (deploy_to_sacms sets NEXT_PUBLIC_SACMS_API_URL, NEXT_PUBLIC_SACMS_TENANT
    // and SACMS_API_KEY). The starter name wins when both are set. Those two
    // NEXT_PUBLIC_ values are not secret, and this code only reads them on the
    // server.
    const baseUrl = toBaseUrl(first(source, ["SACMS_BASE_URL", "NEXT_PUBLIC_SACMS_API_URL"]));
    const tenant = first(source, ["SACMS_TENANT", "NEXT_PUBLIC_SACMS_TENANT"]);
    const missing = [];
    if (!baseUrl)
        missing.push("SACMS_BASE_URL");
    if (!tenant)
        missing.push("SACMS_TENANT");
    if (missing.length > 0)
        return { ok: false, missing };
    return {
        ok: true,
        env: {
            baseUrl,
            tenant,
            token: first(source, ["SACMS_API_TOKEN", "SACMS_API_KEY"]) || undefined,
            formToken: first(source, ["SACMS_FORM_TOKEN", "SACMS_API_TOKEN", "SACMS_API_KEY"]) || undefined,
            adminToken: first(source, ["SACMS_ADMIN_TOKEN", "SACMS_API_TOKEN", "SACMS_API_KEY"]) || undefined,
        },
    };
}
/** Public URL of this site, for sitemap.xml, robots.txt and metadata. */
function siteUrl(source = process.env) {
    const raw = source.SITE_URL?.trim() || "http://localhost:3000";
    return raw.replace(/\/+$/, "");
}
