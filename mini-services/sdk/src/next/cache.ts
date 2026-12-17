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

export const SACMS_TAG = "sacms"

export function cacheEnabled(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.SACMS_CACHE?.trim() === "1"
}

function seconds(source: NodeJS.ProcessEnv): number {
  const n = Number(source.SACMS_CACHE_SECONDS)
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 300
}

/** The fetch options the SDK passes through to fetch(). */
export interface ReadOptions {
  cache?: RequestCache
  next?: { tags?: string[]; revalidate?: number | false }
}

/** fetch options for every public SaCMS read. */
export function readOptions(source: NodeJS.ProcessEnv = process.env): ReadOptions {
  if (!cacheEnabled(source)) return { cache: "no-store" }
  return { next: { tags: [SACMS_TAG], revalidate: seconds(source) } }
}

export function webhookSecret(source: NodeJS.ProcessEnv = process.env): string | undefined {
  return source.SACMS_WEBHOOK_SECRET?.trim() || undefined
}
