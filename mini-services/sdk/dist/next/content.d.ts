import "server-only";
export type Item = Record<string, unknown>;
export type ContentResult<T> = {
    status: "ok";
    data: T;
} | {
    status: "empty";
} | {
    status: "error";
    message: string;
};
export type ListResult<T = Item> = {
    status: "ok";
    items: T[];
    page: number;
    pageSize: number;
    totalPages: number;
    total: number;
} | {
    status: "empty";
} | {
    status: "error";
    message: string;
};
export type EntryResult<T = Item> = {
    status: "ok";
    entry: T;
    typeName: string;
} | {
    status: "empty";
} | {
    status: "error";
    message: string;
};
/** True when a record has no filled content field (system keys and null values do not count). */
export declare function isEmptyRecord(data: Item | null | undefined): boolean;
/** Indonesian message for a failed read, for the page's error state. */
export declare function toErrorMessage(err: unknown): string;
/**
 * Reads a Single Type. Pages render on each request (never at build time,
 * when SaCMS may be unreachable). cache() shares one read between
 * generateMetadata, the layout and the page of the same request.
 */
export declare const getSingle: (slug: string) => Promise<ContentResult<Item>>;
/** site-settings, the default SaCMS Single Type for theme and identity. */
export declare function getSiteSettings(): Promise<ContentResult<Item>>;
/** homepage, the default SaCMS Single Type for the home page sections. */
export declare function getHomepage(): Promise<ContentResult<Item>>;
/** Operators for `where`: { category: { $in: ["a", "b"] } }, { title: { $contains: "x" } }. */
export interface WhereOperators {
    $eq?: string | number | boolean;
    $ne?: string | number | boolean;
    $in?: (string | number)[];
    $contains?: string;
    $gt?: string | number;
    $gte?: string | number;
    $lt?: string | number;
    $lte?: string | number;
}
export interface ListQuery {
    /** 1-based page, clamped to 1..500. */
    page?: number;
    /** Entries per page, clamped to 1..100. Default 20. */
    pageSize?: number;
    /** e.g. "published_date:desc". */
    sort?: string;
    /** field → exact value. Fields with unsafe names and empty values are skipped. */
    where?: Record<string, string | number | boolean | WhereOperators>;
    /** Full-text search, when the Content Type supports it. */
    search?: string;
    populate?: string[] | "*";
}
/**
 * Published entries of a Content Type, newest first unless `sort` says
 * otherwise. A Content Type this workspace does not have is "empty".
 * Cached per request for the same arguments.
 */
export declare function listEntries(type: string, query?: ListQuery): Promise<ListResult>;
/**
 * One entry by its `slug` field, else by id. Pass `{ populate: ["category"] }` (or "*") to get related entries inline. "empty" when it does not exist,
 * so the page can call notFound(). Which Content Types get public pages is
 * the template's choice: check that before calling this with a URL segment.
 */
export declare function getEntry(type: string, slugOrId: string, options?: {
    populate?: string[] | "*";
}): Promise<EntryResult>;
export interface EntryPath {
    /** Path without the site URL, e.g. "/destinasi/danau-paniai". */
    path: string;
    updatedAt?: string;
}
/** Paths of a Content Type's newest entries (slug, else id), for sitemap.xml.
 * `base` is the list route, default `/<type>`. Errors give an empty list. */
export declare function entryPaths(type: string, options?: {
    base?: string;
    limit?: number;
}): Promise<EntryPath[]>;
/** A string field, or "". */
export declare function fieldText(item: Item, field: string): string;
