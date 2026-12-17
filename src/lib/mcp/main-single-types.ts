// Schema-first order for MCP builds: the main Single Types get their initial data
// before any Content Type is designed.
import { isDeepStrictEqual } from "node:util"
import { DEFAULT_SITE_SETTINGS_DATA } from "@/lib/infrastructure/site-settings"

export const MAIN_SINGLE_TYPES = ["site-settings", "app-settings", "app-setting", "homepage"]

export const SCHEMA_ORDER_RULE =
  "Schema order: (1) analyze the existing Single Types and Components and decide which page uses each field; " +
  "(2) fill `site-settings` and `homepage` with real initial data, plus `app-settings` when the project includes a mobile app; " +
  "(3) only then design Content Types for what is still missing, reusing those Components and never duplicating a default model."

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

function withoutDates(data: unknown, fields: SampleField[]) {
  const dated = new Set(fields.filter((field) => /date|time/i.test(field.type)).map((field) => field.slug))
  return Object.fromEntries(Object.entries((data ?? {}) as Record<string, unknown>).filter(([key]) => !dated.has(key)))
}

type SingleTypeReader = {
  singleType: { findMany: (args: any) => Promise<any[]> }
}

/** Slugs of the main Single Types of this workspace that still have no real data. */
export async function unfilledMainSingleTypes(
  client: SingleTypeReader,
  tenantId: string,
  sampleData?: (fields: SampleField[]) => Record<string, unknown>,
): Promise<string[]> {
  const rows = await client.singleType.findMany({
    where: {
      slug: { in: MAIN_SINGLE_TYPES },
      draftTemplateId: null,
      OR: [{ tenantId }, { tenantId: null, tenants: { some: { tenantId, enabled: true } } }],
    },
    select: {
      slug: true,
      tenants: { where: { tenantId }, select: { data: true, draftData: true } },
      ...(sampleData ? { schemaFields: { orderBy: { order: "asc" } } } : {}),
    },
  })
  return rows
    .filter((row) => {
      const sample = sampleData?.(row.schemaFields ?? []) ?? {}
      return (row.tenants ?? []).every((entry: { data: unknown; draftData?: unknown }) =>
        [entry.data, entry.draftData].every((data) =>
          isUnfilled(row.slug, withoutDates(data, row.schemaFields ?? []), sample),
        ),
      )
    })
    .map((row) => row.slug)
}

export function singleTypesFirstResponse(message: string, unfilled: string[] = []) {
  return {
    content: [{ type: "text" as const, text: `❌ ${message}` }],
    structuredContent: { ok: false, code: "SINGLE_TYPES_FIRST", unfilled, message },
    isError: true,
  }
}
