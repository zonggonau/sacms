"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSingle = void 0;
exports.isEmptyRecord = isEmptyRecord;
exports.toErrorMessage = toErrorMessage;
exports.getSiteSettings = getSiteSettings;
exports.getHomepage = getHomepage;
exports.listEntries = listEntries;
exports.getEntry = getEntry;
exports.entryPaths = entryPaths;
exports.fieldText = fieldText;
require("server-only");
const react_1 = require("react");
const server_1 = require("next/server");
const client_1 = require("../client");
const server_2 = require("./server");
const cache_1 = require("./cache");
function isBlank(value) {
    if (value === undefined || value === null || value === "")
        return true;
    if (Array.isArray(value))
        return value.every(isBlank);
    if (typeof value === "object")
        return Object.values(value).every(isBlank);
    return false;
}
// Keys SaCMS adds to every record. They say nothing about whether an editor
// filled anything in (an unfilled Single Type still has publishedAt/updatedAt).
const SYSTEM_KEYS = new Set(["id", "documentId", "locale", "status", "createdAt", "updatedAt", "publishedAt"]);
/** True when a record has no filled content field (system keys and null values do not count). */
function isEmptyRecord(data) {
    if (!data)
        return true;
    return Object.entries(data).every(([key, value]) => SYSTEM_KEYS.has(key) || isBlank(value));
}
/** Indonesian message for a failed read, for the page's error state. */
function toErrorMessage(err) {
    if (err instanceof client_1.SaCMSError) {
        // The SDK reports timeouts and network failures as status 0.
        if (err.status === 0)
            return `Tidak bisa terhubung ke SaCMS: ${err.message}`;
        return `SaCMS mengembalikan ${err.status}: ${err.message}`;
    }
    return "Tidak bisa terhubung ke SaCMS.";
}
/** A 404 for a model means "not created in this workspace" (empty). A 404
 * "Tenant not found" is a wrong SACMS_TENANT and stays an error. */
function notCreated(err) {
    return err instanceof client_1.SaCMSError && err.status === 404 && !/tenant/i.test(err.message);
}
function tenantMissing(err) {
    return err instanceof client_1.SaCMSError && err.status === 404 && /tenant/i.test(err.message);
}
function setupError(missing) {
    return { status: "error", message: `Konfigurasi belum lengkap: ${missing.join(", ")} (lihat .env.example).` };
}
const TYPE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const SLUG = /^[\w-]{1,200}$/;
const FIELD = /^[a-z][a-z0-9_-]{0,63}$/i;
/**
 * Reads a Single Type. Pages render on each request (never at build time,
 * when SaCMS may be unreachable). cache() shares one read between
 * generateMetadata, the layout and the page of the same request.
 */
exports.getSingle = (0, react_1.cache)(async (slug) => {
    await (0, server_1.connection)();
    const setup = (0, server_2.getSacms)();
    if (!setup.ok)
        return setupError(setup.missing);
    try {
        const res = await setup.client.single(slug).find((0, cache_1.readOptions)());
        const data = res.data;
        if (isEmptyRecord(data))
            return { status: "empty" };
        return { status: "ok", data: data };
    }
    catch (err) {
        if (tenantMissing(err))
            return { status: "error", message: `Workspace "${setup.env.tenant}" tidak ditemukan. Periksa SACMS_TENANT.` };
        if (notCreated(err))
            return { status: "empty" };
        return { status: "error", message: toErrorMessage(err) };
    }
});
/** site-settings, the default SaCMS Single Type for theme and identity. */
function getSiteSettings() {
    return (0, exports.getSingle)("site-settings");
}
/** homepage, the default SaCMS Single Type for the home page sections. */
function getHomepage() {
    return (0, exports.getSingle)("homepage");
}
const OPERATORS = ["$eq", "$ne", "$in", "$contains", "$gt", "$gte", "$lt", "$lte"];
async function listUncached(type, q) {
    if (!TYPE.test(type))
        return { status: "empty" };
    await (0, server_1.connection)();
    const setup = (0, server_2.getSacms)();
    if (!setup.ok)
        return setupError(setup.missing);
    const filters = {};
    for (const [k, v] of Object.entries(q.where ?? {})) {
        // A path into a component ("jadwal.hari") cannot be filtered by the API. Say so instead of returning every entry.
        if (k.includes("."))
            return { status: "error", message: `Filter pada "${k}" tidak didukung: API hanya menyaring field tingkat atas. Ambil entri lalu saring isi komponennya di kode.` };
        if (!FIELD.test(k) || v === "")
            continue;
        if (typeof v !== "object" || v === null) {
            filters[k] = { $eq: v };
            continue;
        }
        const ops = {};
        for (const op of OPERATORS)
            if (v[op] !== undefined && v[op] !== "")
                ops[op] = v[op];
        if (Object.keys(ops).length)
            filters[k] = ops;
    }
    const page = Math.max(1, Math.min(500, Math.round(q.page ?? 1)));
    const pageSize = Math.max(1, Math.min(100, Math.round(q.pageSize ?? 20)));
    try {
        const res = await setup.client.collection(type).findMany({
            pagination: { page, pageSize },
            ...(q.sort ? { sort: q.sort } : {}),
            ...(Object.keys(filters).length ? { filters } : {}),
            ...(q.search?.trim() ? { search: q.search.trim().slice(0, 200) } : {}),
            ...(q.populate ? { populate: q.populate } : {}),
        }, (0, cache_1.readOptions)());
        const items = (res.data ?? []);
        if (items.length === 0)
            return { status: "empty" };
        const meta = res.meta?.pagination;
        return {
            status: "ok",
            items,
            page: meta?.page ?? page,
            pageSize: meta?.pageSize ?? pageSize,
            totalPages: Math.max(1, meta?.totalPages ?? 1),
            total: meta?.total ?? items.length,
        };
    }
    catch (err) {
        if (tenantMissing(err))
            return { status: "error", message: `Workspace "${setup.env.tenant}" tidak ditemukan. Periksa SACMS_TENANT.` };
        if (notCreated(err))
            return { status: "empty" };
        return { status: "error", message: toErrorMessage(err) };
    }
}
const listCached = (0, react_1.cache)((type, key) => listUncached(type, JSON.parse(key)));
/**
 * Published entries of a Content Type, newest first unless `sort` says
 * otherwise. A Content Type this workspace does not have is "empty".
 * Cached per request for the same arguments.
 */
function listEntries(type, query = {}) {
    return listCached(type, JSON.stringify(query));
}
function nameOf(meta, type) {
    const ct = meta && typeof meta === "object" ? meta.contentType : undefined;
    return typeof ct?.name === "string" && ct.name ? ct.name : type;
}
/**
 * One entry by its `slug` field, else by id. Pass `{ populate: ["category"] }` (or "*") to get related entries inline. "empty" when it does not exist,
 * so the page can call notFound(). Which Content Types get public pages is
 * the template's choice: check that before calling this with a URL segment.
 */
function getEntry(type, slugOrId, options = {}) {
    return getEntryCached(type, slugOrId, JSON.stringify(options.populate ?? null));
}
const getEntryCached = (0, react_1.cache)(async (type, slugOrId, populateKey) => {
    const populate = JSON.parse(populateKey);
    if (!TYPE.test(type) || !SLUG.test(slugOrId))
        return { status: "empty" };
    await (0, server_1.connection)();
    const setup = (0, server_2.getSacms)();
    if (!setup.ok)
        return setupError(setup.missing);
    const client = setup.client.collection(type);
    try {
        const res = await client.findMany({ filters: { slug: { $eq: slugOrId } }, pagination: { page: 1, pageSize: 1 }, ...(populate ? { populate } : {}) }, (0, cache_1.readOptions)());
        const entry = (res.data ?? [])[0];
        if (entry)
            return { status: "ok", entry, typeName: nameOf(res.meta, type) };
    }
    catch (err) {
        if (tenantMissing(err))
            return { status: "error", message: toErrorMessage(err) };
        if (notCreated(err))
            return { status: "empty" };
        // A Content Type without a `slug` field rejects the filter; try the id.
        if (!(err instanceof client_1.SaCMSError && err.status === 400))
            return { status: "error", message: toErrorMessage(err) };
    }
    try {
        const res = await client.findOne(slugOrId, populate ? { populate } : undefined, (0, cache_1.readOptions)());
        return res.data ? { status: "ok", entry: res.data, typeName: type } : { status: "empty" };
    }
    catch (err) {
        if (tenantMissing(err))
            return { status: "error", message: toErrorMessage(err) };
        if (notCreated(err) || (err instanceof client_1.SaCMSError && err.status === 400))
            return { status: "empty" };
        return { status: "error", message: toErrorMessage(err) };
    }
});
/** Paths of a Content Type's newest entries (slug, else id), for sitemap.xml.
 * `base` is the list route, default `/<type>`. Errors give an empty list. */
async function entryPaths(type, options = {}) {
    const res = await listEntries(type, { pageSize: Math.min(options.limit ?? 100, 100) });
    if (res.status !== "ok")
        return [];
    const base = (options.base ?? `/${type}`).replace(/\/+$/, "");
    const out = [];
    for (const e of res.items) {
        const key = typeof e.slug === "string" && SLUG.test(e.slug) ? e.slug : typeof e.id === "string" ? e.id : "";
        const updatedAt = typeof e.updatedAt === "string" ? e.updatedAt : typeof e.publishedAt === "string" ? e.publishedAt : undefined;
        if (key)
            out.push({ path: `${base}/${encodeURIComponent(key)}`, ...(updatedAt ? { updatedAt } : {}) });
    }
    return out;
}
/** A string field, or "". */
function fieldText(item, field) {
    const value = item[field];
    return typeof value === "string" ? value : "";
}
