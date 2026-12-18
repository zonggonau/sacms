import "server-only"
import { cache } from "react"
import { connection } from "next/server"
import { SaCMSError } from "../client"
import { getSacms } from "./server"
import { readOptions } from "./cache"

// Reads for public pages. Every read returns one of three outcomes, and a
// page must render each one differently: "empty" is a real answer (nothing
// saved yet, or a Content Type this workspace does not have), "error" means
// the request did not work. Never render an error as empty: it hides outages.

export type Item = Record<string, unknown>

export type ContentResult<T> =
  | { status: "ok"; data: T }
  | { status: "empty" }
  | { status: "error"; message: string }

export type ListResult<T = Item> =
  | { status: "ok"; items: T[]; page: number; pageSize: number; totalPages: number; total: number }
  | { status: "empty" }
  | { status: "error"; message: string }

export type EntryResult<T = Item> =
  | { status: "ok"; entry: T; typeName: string }
  | { status: "empty" }
  | { status: "error"; message: string }


function isBlank(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true
  if (Array.isArray(value)) return value.every(isBlank)
  if (typeof value === "object") return Object.values(value).every(isBlank)
  return false
}

// Keys SaCMS adds to every record. They say nothing about whether an editor
// filled anything in (an unfilled Single Type still has publishedAt/updatedAt).
const SYSTEM_KEYS = new Set(["id", "documentId", "locale", "status", "createdAt", "updatedAt", "publishedAt"])

/** True when a record has no filled content field (system keys and null values do not count). */
export function isEmptyRecord(data: Item | null | undefined): boolean {
  if (!data) return true
  return Object.entries(data).every(([key, value]) => SYSTEM_KEYS.has(key) || isBlank(value))
}

/** Indonesian message for a failed read, for the page's error state. */
export function toErrorMessage(err: unknown): string {
  if (err instanceof SaCMSError) {
    // The SDK reports timeouts and network failures as status 0.
    if (err.status === 0) return `Tidak bisa terhubung ke SaCMS: ${err.message}`
    return `SaCMS mengembalikan ${err.status}: ${err.message}`
  }
  return "Tidak bisa terhubung ke SaCMS."
}

/** A 404 for a model means "not created in this workspace" (empty). A 404
 * "Tenant not found" is a wrong SACMS_TENANT and stays an error. */
function notCreated(err: unknown): boolean {
  return err instanceof SaCMSError && err.status === 404 && !/tenant/i.test(err.message)
}

function tenantMissing(err: unknown): boolean {
  return err instanceof SaCMSError && err.status === 404 && /tenant/i.test(err.message)
}

function setupError(missing: string[]): { status: "error"; message: string } {
  return { status: "error", message: `Konfigurasi belum lengkap: ${missing.join(", ")} (lihat .env.example).` }
}

const TYPE = /^[a-z0-9][a-z0-9_-]{0,63}$/i
const SLUG = /^[\w-]{1,200}$/
const FIELD = /^[a-z][a-z0-9_-]{0,63}$/i

/**
 * Reads a Single Type. Pages render on each request (never at build time,
 * when SaCMS may be unreachable). cache() shares one read between
 * generateMetadata, the layout and the page of the same request.
 */
export const getSingle = cache(async (slug: string): Promise<ContentResult<Item>> => {
  await connection()
  const setup = getSacms()
  if (!setup.ok) return setupError(setup.missing)
  try {
    const res = await setup.client.single(slug).find(readOptions())
    const data = res.data as Item | null | undefined
    if (isEmptyRecord(data)) return { status: "empty" }
    return { status: "ok", data: data as Item }
  } catch (err) {
    if (tenantMissing(err)) return { status: "error", message: `Workspace "${setup.env.tenant}" tidak ditemukan. Periksa SACMS_TENANT.` }
    if (notCreated(err)) return { status: "empty" }
    return { status: "error", message: toErrorMessage(err) }
  }
})

/** site-settings, the default SaCMS Single Type for theme and identity. */
export function getSiteSettings() {
  return getSingle("site-settings")
}

/** homepage, the default SaCMS Single Type for the home page sections. */
export function getHomepage() {
  return getSingle("homepage")
}

/** Operators for `where`: { category: { $in: ["a", "b"] } }, { title: { $contains: "x" } }. */
export interface WhereOperators {
  $eq?: string | number | boolean
  $ne?: string | number | boolean
  $in?: (string | number)[]
  $contains?: string
  $gt?: string | number
  $gte?: string | number
  $lt?: string | number
  $lte?: string | number
}

const OPERATORS = ["$eq", "$ne", "$in", "$contains", "$gt", "$gte", "$lt", "$lte"] as const

export interface ListQuery {
  /** 1-based page, clamped to 1..500. */
  page?: number
  /** Entries per page, clamped to 1..100. Default 20. */
  pageSize?: number
  /** e.g. "published_date:desc". */
  sort?: string
  /** field → exact value. Fields with unsafe names and empty values are skipped. */
  where?: Record<string, string | number | boolean | WhereOperators>
  /** Full-text search, when the Content Type supports it. */
  search?: string
  populate?: string[] | "*"
}

async function listUncached(type: string, q: ListQuery): Promise<ListResult> {
  if (!TYPE.test(type)) return { status: "empty" }
  await connection()
  const setup = getSacms()
  if (!setup.ok) return setupError(setup.missing)
  const filters: Record<string, WhereOperators> = {}
  for (const [k, v] of Object.entries(q.where ?? {})) {
    // A path into a component ("jadwal.hari") cannot be filtered by the API. Say so instead of returning every entry.
    if (k.includes(".")) return { status: "error", message: `Filter pada "${k}" tidak didukung: API hanya menyaring field tingkat atas. Ambil entri lalu saring isi komponennya di kode.` }
    if (!FIELD.test(k) || v === "") continue
    if (typeof v !== "object" || v === null) { filters[k] = { $eq: v }; continue }
    const ops: Record<string, unknown> = {}
    for (const op of OPERATORS) if (v[op] !== undefined && v[op] !== "") ops[op] = v[op]
    if (Object.keys(ops).length) filters[k] = ops as WhereOperators
  }
  const page = Math.max(1, Math.min(500, Math.round(q.page ?? 1)))
  const pageSize = Math.max(1, Math.min(100, Math.round(q.pageSize ?? 20)))
  try {
    const res = await setup.client.collection(type).findMany(
      {
        pagination: { page, pageSize },
        ...(q.sort ? { sort: q.sort } : {}),
        ...(Object.keys(filters).length ? { filters } : {}),
        ...(q.search?.trim() ? { search: q.search.trim().slice(0, 200) } : {}),
        ...(q.populate ? { populate: q.populate } : {}),
      },
      readOptions(),
    )
    const items = (res.data ?? []) as Item[]
    if (items.length === 0) return { status: "empty" }
    const meta = res.meta?.pagination
    return {
      status: "ok",
      items,
      page: meta?.page ?? page,
      pageSize: meta?.pageSize ?? pageSize,
      totalPages: Math.max(1, meta?.totalPages ?? 1),
      total: meta?.total ?? items.length,
    }
  } catch (err) {
    if (tenantMissing(err)) return { status: "error", message: `Workspace "${setup.env.tenant}" tidak ditemukan. Periksa SACMS_TENANT.` }
    if (notCreated(err)) return { status: "empty" }
    return { status: "error", message: toErrorMessage(err) }
  }
}

const listCached = cache((type: string, key: string) => listUncached(type, JSON.parse(key) as ListQuery))

/**
 * Published entries of a Content Type, newest first unless `sort` says
 * otherwise. A Content Type this workspace does not have is "empty".
 * Cached per request for the same arguments.
 */
export function listEntries(type: string, query: ListQuery = {}): Promise<ListResult> {
  return listCached(type, JSON.stringify(query))
}

function nameOf(meta: unknown, type: string): string {
  const ct = meta && typeof meta === "object" ? (meta as { contentType?: { name?: unknown } }).contentType : undefined
  return typeof ct?.name === "string" && ct.name ? ct.name : type
}

/**
 * One entry by its `slug` field, else by id. Pass `{ populate: ["category"] }` (or "*") to get related entries inline. "empty" when it does not exist,
 * so the page can call notFound(). Which Content Types get public pages is
 * the template's choice: check that before calling this with a URL segment.
 */
export function getEntry(type: string, slugOrId: string, options: { populate?: string[] | "*" } = {}): Promise<EntryResult> {
  return getEntryCached(type, slugOrId, JSON.stringify(options.populate ?? null))
}

const getEntryCached = cache(async (type: string, slugOrId: string, populateKey: string): Promise<EntryResult> => {
  const populate = JSON.parse(populateKey) as string[] | "*" | null
  if (!TYPE.test(type) || !SLUG.test(slugOrId)) return { status: "empty" }
  await connection()
  const setup = getSacms()
  if (!setup.ok) return setupError(setup.missing)
  const client = setup.client.collection(type)
  try {
    const res = await client.findMany({ filters: { slug: { $eq: slugOrId } }, pagination: { page: 1, pageSize: 1 }, ...(populate ? { populate } : {}) }, readOptions())
    const entry = (res.data ?? [])[0] as Item | undefined
    if (entry) return { status: "ok", entry, typeName: nameOf(res.meta, type) }
  } catch (err) {
    if (tenantMissing(err)) return { status: "error", message: toErrorMessage(err) }
    if (notCreated(err)) return { status: "empty" }
    // A Content Type without a `slug` field rejects the filter; try the id.
    if (!(err instanceof SaCMSError && err.status === 400)) return { status: "error", message: toErrorMessage(err) }
  }
  try {
    const res = await client.findOne(slugOrId, populate ? { populate } : undefined, readOptions())
    return res.data ? { status: "ok", entry: res.data as Item, typeName: type } : { status: "empty" }
  } catch (err) {
    if (tenantMissing(err)) return { status: "error", message: toErrorMessage(err) }
    if (notCreated(err) || (err instanceof SaCMSError && err.status === 400)) return { status: "empty" }
    return { status: "error", message: toErrorMessage(err) }
  }
})

export interface EntryPath {
  /** Path without the site URL, e.g. "/destinasi/danau-paniai". */
  path: string
  updatedAt?: string
}

/** Paths of a Content Type's newest entries (slug, else id), for sitemap.xml.
 * `base` is the list route, default `/<type>`. Errors give an empty list. */
export async function entryPaths(type: string, options: { base?: string; limit?: number } = {}): Promise<EntryPath[]> {
  const res = await listEntries(type, { pageSize: Math.min(options.limit ?? 100, 100) })
  if (res.status !== "ok") return []
  const base = (options.base ?? `/${type}`).replace(/\/+$/, "")
  const out: EntryPath[] = []
  for (const e of res.items) {
    const key = typeof e.slug === "string" && SLUG.test(e.slug) ? e.slug : typeof e.id === "string" ? e.id : ""
    const updatedAt = typeof e.updatedAt === "string" ? e.updatedAt : typeof e.publishedAt === "string" ? e.publishedAt : undefined
    if (key) out.push({ path: `${base}/${encodeURIComponent(key)}`, ...(updatedAt ? { updatedAt } : {}) })
  }
  return out
}

/** A string field, or "". */
export function fieldText(item: Item, field: string): string {
  const value = item[field]
  return typeof value === "string" ? value : ""
}
