"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSacms = getSacms;
exports.getSacmsWriter = getSacmsWriter;
exports.getSacmsAdmin = getSacmsAdmin;
exports.resetSacmsClients = resetSacmsClients;
require("server-only");
const client_1 = require("../client");
const env_1 = require("./env");
function build(env, token) {
    return new client_1.SaCMS({ baseUrl: env.baseUrl, tenant: env.tenant, token, timeoutMs: 10000 });
}
let reader;
let writer;
let admin;
/** Read client for public pages. Uses SACMS_API_TOKEN (or SACMS_API_KEY) when set. */
function getSacms() {
    if (reader)
        return reader;
    const result = (0, env_1.readEnv)();
    if (!result.ok)
        return (reader = { ok: false, missing: result.missing });
    return (reader = { ok: true, client: build(result.env, result.env.token), env: result.env });
}
/** Client for form submissions (DRAFT entries). SACMS_FORM_TOKEN, else the read token. */
function getSacmsWriter() {
    if (writer)
        return writer;
    const result = (0, env_1.readEnv)();
    if (!result.ok)
        return (writer = { ok: false, missing: result.missing });
    if (!result.env.formToken)
        return (writer = { ok: false, missing: ["SACMS_FORM_TOKEN"] });
    return (writer = { ok: true, client: build(result.env, result.env.formToken), env: result.env });
}
/** Client for create/update/delete by site managers. SACMS_ADMIN_TOKEN, else the read token. */
function getSacmsAdmin() {
    if (admin)
        return admin;
    const result = (0, env_1.readEnv)();
    if (!result.ok)
        return (admin = { ok: false, missing: result.missing });
    if (!result.env.adminToken)
        return (admin = { ok: false, missing: ["SACMS_ADMIN_TOKEN"] });
    return (admin = { ok: true, client: build(result.env, result.env.adminToken), env: result.env });
}
/** Forget the cached clients (tests, or after env changes in dev). */
function resetSacmsClients() {
    reader = writer = admin = undefined;
}
