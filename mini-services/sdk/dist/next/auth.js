"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.signIn = signIn;
exports.signUp = signUp;
exports.signOut = signOut;
exports.getMemberClient = getMemberClient;
exports.getMember = getMember;
require("server-only");
const headers_1 = require("next/headers");
const client_1 = require("../client");
const server_1 = require("./server");
// Member (visitor) sessions for a Next.js site: httpOnly cookies, automatic
// refresh, and no hand-written login plumbing. Call these from Server Actions
// and Server Components only (they read and write cookies).
const ACCESS = "sacms_member";
const REFRESH = "sacms_member_refresh";
const cookieOptions = (maxAge) => ({
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
});
function failure(error) {
    return { ok: false, message: error instanceof Error ? error.message : "Gagal masuk." };
}
/** Log a member in and store the session cookies. */
async function signIn(email, password) {
    const setup = (0, server_1.getSacms)();
    if (!setup.ok)
        return { ok: false, message: `Env belum lengkap: ${setup.missing.join(", ")}` };
    try {
        const session = await setup.client.auth.login(email, password);
        const jar = await (0, headers_1.cookies)();
        jar.set(ACCESS, session.accessToken, cookieOptions(session.expiresIn));
        jar.set(REFRESH, session.refreshToken, cookieOptions(60 * 60 * 24 * 30));
        return { ok: true, user: session.user };
    }
    catch (error) {
        return failure(error);
    }
}
/** Create a member account. Signs in when the workspace does not require email verification. */
async function signUp(params) {
    const setup = (0, server_1.getSacms)();
    if (!setup.ok)
        return { ok: false, message: `Env belum lengkap: ${setup.missing.join(", ")}` };
    try {
        const result = await setup.client.auth.register(params);
        if ("accessToken" in result) {
            const jar = await (0, headers_1.cookies)();
            jar.set(ACCESS, result.accessToken, cookieOptions(result.expiresIn));
            jar.set(REFRESH, result.refreshToken, cookieOptions(60 * 60 * 24 * 30));
            return { ok: true, verifyEmail: false };
        }
        return { ok: true, verifyEmail: true };
    }
    catch (error) {
        return failure(error);
    }
}
/** End the session and clear both cookies. */
async function signOut() {
    const jar = await (0, headers_1.cookies)();
    const refresh = jar.get(REFRESH)?.value;
    const setup = (0, server_1.getSacms)();
    if (setup.ok && refresh)
        await setup.client.auth.logout(refresh).catch(() => { });
    jar.delete(ACCESS);
    jar.delete(REFRESH);
}
/**
 * A new access token from the refresh cookie, or null. A refresh token is
 * single-use, and using it twice signs the member out everywhere. A Server
 * Component cannot save a new one, so there the token is not rotated.
 */
async function refreshAccess() {
    const setup = (0, server_1.getSacms)();
    const jar = await (0, headers_1.cookies)();
    const refresh = jar.get(REFRESH)?.value;
    if (!setup.ok || !refresh)
        return null;
    let writable = true;
    try {
        jar.set(REFRESH, refresh, cookieOptions(60 * 60 * 24 * 30));
    }
    catch {
        writable = false;
    }
    try {
        const next = await setup.client.auth.refresh(refresh, writable ? {} : { rotate: false });
        if (writable) {
            jar.set(ACCESS, next.accessToken, cookieOptions(next.expiresIn));
            jar.set(REFRESH, next.refreshToken, cookieOptions(60 * 60 * 24 * 30));
        }
        return next.accessToken;
    }
    catch {
        return null;
    }
}
/**
 * A client that acts as the signed-in member, or null when nobody is signed in.
 * Entries it creates belong to that member, and in a private Content Type it
 * reads only the member's own entries. New submissions are DRAFT, so pass
 * `status: "DRAFT"` to list them.
 */
async function getMemberClient() {
    const setup = (0, server_1.getSacms)();
    if (!setup.ok)
        return null;
    const token = (await (0, headers_1.cookies)()).get(ACCESS)?.value ?? (await refreshAccess());
    if (!token)
        return null;
    return new client_1.SaCMS({ baseUrl: setup.env.baseUrl, tenant: setup.env.tenant, token, timeoutMs: 10000 });
}
/** The signed-in member, or null. An expired access token is refreshed once. */
async function getMember() {
    const setup = (0, server_1.getSacms)();
    if (!setup.ok)
        return null;
    const jar = await (0, headers_1.cookies)();
    const access = jar.get(ACCESS)?.value;
    if (access) {
        try {
            return (await setup.client.auth.me(access)).user;
        }
        catch {
            // expired or revoked: try the refresh token below
        }
    }
    const renewed = await refreshAccess();
    if (!renewed)
        return null;
    try {
        return (await setup.client.auth.me(renewed)).user;
    }
    catch {
        return null;
    }
}
