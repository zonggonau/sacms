import "server-only";
import { SaCMS } from "../client";
import type { MemberUser } from "../auth";
type Result<T> = ({
    ok: true;
} & T) | {
    ok: false;
    message: string;
};
/** Log a member in and store the session cookies. */
export declare function signIn(email: string, password: string): Promise<Result<{
    user: MemberUser;
}>>;
/** Create a member account. Signs in when the workspace does not require email verification. */
export declare function signUp(params: {
    email: string;
    password: string;
    name?: string;
    metadata?: Record<string, unknown>;
}): Promise<Result<{
    verifyEmail: boolean;
}>>;
/** End the session and clear both cookies. */
export declare function signOut(): Promise<void>;
/**
 * A client that acts as the signed-in member, or null when nobody is signed in.
 * Entries it creates belong to that member, and in a private Content Type it
 * reads only the member's own entries. New submissions are DRAFT, so pass
 * `status: "DRAFT"` to list them.
 */
export declare function getMemberClient(): Promise<SaCMS | null>;
/** The signed-in member, or null. An expired access token is refreshed once. */
export declare function getMember(): Promise<MemberUser | null>;
export {};
