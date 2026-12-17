import "server-only";
import { SaCMS } from "../client";
import { type SacmsEnv } from "./env";
export type SacmsSetup = {
    ok: true;
    client: SaCMS;
    env: SacmsEnv;
} | {
    ok: false;
    missing: string[];
};
/** Read client for public pages. Uses SACMS_API_TOKEN (or SACMS_API_KEY) when set. */
export declare function getSacms(): SacmsSetup;
/** Client for form submissions (DRAFT entries). SACMS_FORM_TOKEN, else the read token. */
export declare function getSacmsWriter(): SacmsSetup;
/** Client for create/update/delete by site managers. SACMS_ADMIN_TOKEN, else the read token. */
export declare function getSacmsAdmin(): SacmsSetup;
/** Forget the cached clients (tests, or after env changes in dev). */
export declare function resetSacmsClients(): void;
