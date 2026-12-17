"use strict";
// Optional Data Cache for SaCMS reads.
//
// Off by default: every read is no-store, so an edit in SaCMS shows on the
// next request. SACMS_CACHE=1 tags reads with "sacms" for SACMS_CACHE_SECONDS
// (default 300); point a SaCMS webhook at a route made with
// createRevalidateHandler() (from "@sacms/sdk/next/revalidate") so an edit
// still shows at once.
//
// Why the Data Cache and not "use cache": "use cache" needs cacheComponents,
// a build-time switch for the whole app. A fetch tag can be turned on per
// request by an env var, which is what an opt-in module needs.
Object.defineProperty(exports, "__esModule", { value: true });
exports.SACMS_TAG = void 0;
exports.cacheEnabled = cacheEnabled;
exports.readOptions = readOptions;
exports.webhookSecret = webhookSecret;
exports.SACMS_TAG = "sacms";
function cacheEnabled(source = process.env) {
    return source.SACMS_CACHE?.trim() === "1";
}
function seconds(source) {
    const n = Number(source.SACMS_CACHE_SECONDS);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : 300;
}
/** fetch options for every public SaCMS read. */
function readOptions(source = process.env) {
    if (!cacheEnabled(source))
        return { cache: "no-store" };
    return { next: { tags: [exports.SACMS_TAG], revalidate: seconds(source) } };
}
function webhookSecret(source = process.env) {
    return source.SACMS_WEBHOOK_SECRET?.trim() || undefined;
}
