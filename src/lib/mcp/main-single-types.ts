// Schema-first order for MCP builds: the main Single Types get their initial data
// before any Content Type is designed.
import { isDeepStrictEqual } from "node:util"
import { DEFAULT_SITE_SETTINGS_DATA } from "@/lib/infrastructure/site-settings"

export const MAIN_SINGLE_TYPES = ["site-settings", "app-settings", "app-setting", "homepage"]

export const SCHEMA_ORDER_RULE =
  "Schema order: (1) analyze the existing Single Types and Components and decide which page uses each field; " +
  "(2) fill `site-settings` and `homepage` with real initial data, plus `app-settings` when the project includes a mobile app; " +
  "(3) only then design Content Types, or a new Single Type, for what the analysis shows is still missing, reusing those Components and never duplicating a default model."

const APP_SINGLE_TYPES = ["app-settings", "app-setting"]
const APP_PROJECT = /\b(android|ios|apk|flutter|react native|mobile app|aplikasi (android|ios|mobile|seluler|hp|ponsel))\b/i

/** App settings only matter for a project that ships a mobile app, judged from its brief. */
export function requiredSingleTypes(unfilled: string[], brief: string | null | undefined): string[] {
  return APP_PROJECT.test(brief ?? "") ? unfilled : unfilled.filter((slug) => !APP_SINGLE_TYPES.includes(slug))
}

// `brand-name` is filled with the workspace name automatically, so it says nothing about the agent's work.
const AUTOMATIC: Record<string, unknown> = { ...DEFAULT_SITE_SETTINGS_DATA, "brand-name": undefined }

function isBlank(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return true
  if (Array.isArray(value)) return value.every(isBlank)
  return typeof value === "object" && Object.values(value as object).every(isBlank)
}

/**
 * True when the entry holds nothing beyond what SaCMS filled in by itself.
 * `sample` is the placeholder content a demo workspace is seeded with.
 */
export function isUnfilled(slug: string, data: unknown, sample: Record<string, unknown> = {}): boolean {
  return Object.entries((data ?? {}) as Record<string, unknown>).every(([key, value]) =>
    isBlank(value) ||
    (key in sample && isDeepStrictEqual(value, sample[key])) ||
    (slug === "site-settings" && (key === "brand-name" || AUTOMATIC[key] === value)),
  )
}

type SampleField = { slug: string; name: string; type: string; required: boolean; options?: any }

function withoutDates(data: unknown, fields: { slug: string; type: string }[]) {
  const dated = new Set(fields.filter((field) => /date|time/i.test(field.type)).map((field) => field.slug))
  return Object.fromEntries(Object.entries((data ?? {}) as Record<string, unknown>).filter(([key]) => !dated.has(key)))
}

type ReportField = { slug: string; type: string; required?: boolean }

/**
 * Judges one main Single Type from everything saved for it (published and draft, any locale).
 * The homepage counts as filled only when its required fields hold real data: an SEO title alone
 * still renders an empty page.
 */
export function singleTypeFillState(
  slug: string,
  fields: ReportField[],
  saved: unknown[],
  sample: Record<string, unknown> = {},
): { unfilled: boolean; emptyFields: string[] } {
  const isFilled = (key: string) =>
    saved.some((data) => !isUnfilled(slug, { [key]: (data as Record<string, unknown> | null | undefined)?.[key] }, sample))
  if (slug !== "homepage") {
    return { unfilled: saved.every((data) => isUnfilled(slug, withoutDates(data, fields), sample)), emptyFields: [] }
  }
  const content = fields.filter((field) => field.type !== "seo" && !/date|time/i.test(field.type))
  const keys = content.length ? content.map((field) => field.slug) : [...new Set(saved.flatMap((data) => Object.keys((data ?? {}) as object)))]
  const emptyFields = keys.filter((key) => !isFilled(key))
  const missing = new Set(emptyFields)
  // A relation can only be filled once its Content Type has entries, so it never holds the order back.
  const requiredEmpty = content.some((field) => field.required && field.type !== "relation" && missing.has(field.slug))
  return { unfilled: requiredEmpty || emptyFields.length === keys.length, emptyFields }
}

const DEFAULT_TWINS: Record<string, string[]> = {
  homepage: ["home", "home-page", "beranda", "halaman-beranda", "halaman-utama", "landing", "landing-page"],
  "site-settings": ["site-setting", "global-settings", "settings", "site-config", "pengaturan", "pengaturan-situs"],
}

/** The default Single Type that a proposed one would duplicate, when that default already exists. */
export function duplicatedSingleType(slug: string, existing: Iterable<string>): string | null {
  const present = new Set(existing)
  return Object.keys(DEFAULT_TWINS).find((main) => present.has(main) && DEFAULT_TWINS[main].includes(slug)) ?? null
}

type SingleTypeReader = {
  singleType: { findMany: (args: any) => Promise<any[]> }
}

export interface MainSingleTypeReport {
  /** Main Single Types that exist in this workspace. */
  present: string[]
  unfilled: string[]
  emptyHomepageFields: string[]
}

/**
 * Main Single Types of this workspace without real data, plus the homepage fields still empty.
 * `publishedOnly` ignores drafts: visitors, previews and demos only ever see published values.
 */
export async function mainSingleTypeReport(
  client: SingleTypeReader,
  tenantId: string,
  sampleData?: (fields: SampleField[]) => Record<string, unknown>,
  publishedOnly = false,
): Promise<MainSingleTypeReport> {
  const rows = await client.singleType.findMany({
    where: {
      slug: { in: MAIN_SINGLE_TYPES },
      draftTemplateId: null,
      OR: [{ tenantId }, { tenantId: null, tenants: { some: { tenantId, enabled: true } } }],
    },
    select: {
      slug: true,
      tenants: { where: { tenantId }, select: { data: true, draftData: true, publishedAt: true } },
      schemaFields: { orderBy: { order: "asc" } },
    },
  })
  const report: MainSingleTypeReport = { present: rows.map((row) => row.slug), unfilled: [], emptyHomepageFields: [] }
  for (const row of rows) {
    const fields = row.schemaFields ?? []
    const saved = (row.tenants ?? []).flatMap((entry: { data: unknown; draftData?: unknown; publishedAt?: Date | null }) =>
      publishedOnly ? (entry.publishedAt ? [entry.data] : []) : [entry.data, entry.draftData],
    )
    const state = singleTypeFillState(row.slug, fields, saved, sampleData?.(fields))
    if (state.unfilled) report.unfilled.push(row.slug)
    report.emptyHomepageFields.push(...state.emptyFields)
  }
  return report
}

/** Slugs of the main Single Types of this workspace that still have no real data. */
export async function unfilledMainSingleTypes(
  client: SingleTypeReader,
  tenantId: string,
  sampleData?: (fields: SampleField[]) => Record<string, unknown>,
): Promise<string[]> {
  return (await mainSingleTypeReport(client, tenantId, sampleData)).unfilled
}

/** The published state of a Schema Template's demo, with seeded placeholders counted as empty. */
export async function demoSingleTypeReport(client: SingleTypeReader, demoTenantId: string): Promise<MainSingleTypeReport> {
  const { sampleSingleTypeData } = await import("@/lib/infrastructure/demo-tenant")
  return mainSingleTypeReport(client, demoTenantId, sampleSingleTypeData, true)
}

/** What the quality audit needs. `homepage` is undefined when this workspace has no homepage Single Type. */
export function singleTypeAuditInput(report: MainSingleTypeReport) {
  return {
    siteSettingsPopulated: report.present.includes("site-settings") && !report.unfilled.includes("site-settings"),
    homepage: report.present.includes("homepage")
      ? { unfilled: report.unfilled.includes("homepage"), emptyFields: report.emptyHomepageFields }
      : undefined,
  }
}

export const EMPTY_HOMEPAGE_NOTE =
  "Beranda masih kosong: isi Single Type 'homepage' dengan data asli dan terbitkan, karena preview hanya memakai konten yang sudah terbit."

export function singleTypesFirstResponse(message: string, unfilled: string[] = []) {
  return {
    content: [{ type: "text" as const, text: `❌ ${message}` }],
    structuredContent: { ok: false, code: "SINGLE_TYPES_FIRST", unfilled, message },
    isError: true,
  }
}
