export declare const SACMS_TAG = "sacms";
export declare function cacheEnabled(source?: NodeJS.ProcessEnv): boolean;
/** The fetch options the SDK passes through to fetch(). */
export interface ReadOptions {
    cache?: RequestCache;
    next?: {
        tags?: string[];
        revalidate?: number | false;
    };
}
/** fetch options for every public SaCMS read. */
export declare function readOptions(source?: NodeJS.ProcessEnv): ReadOptions;
export declare function webhookSecret(source?: NodeJS.ProcessEnv): string | undefined;
