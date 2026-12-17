export interface SacmsEnv {
    baseUrl: string;
    tenant: string;
    /** Read token. Optional for published content. */
    token: string | undefined;
    /** Token that may create entries, for form submissions. Falls back to the
     * read token, which works when that token has write permission. */
    formToken: string | undefined;
    /** Token for the dashboard's create/update/delete. Falls back to the read
     * token, which works when that token has write permission. */
    adminToken: string | undefined;
}
export type EnvResult = {
    ok: true;
    env: SacmsEnv;
} | {
    ok: false;
    missing: string[];
};
export declare function readEnv(source?: NodeJS.ProcessEnv): EnvResult;
/** Public URL of this site, for sitemap.xml, robots.txt and metadata. */
export declare function siteUrl(source?: NodeJS.ProcessEnv): string;
