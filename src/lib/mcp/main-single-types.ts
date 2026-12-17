// Schema-first order for MCP builds: the main Single Types get their initial data
// before any Content Type is designed.
import { DEFAULT_SITE_SETTINGS_DATA } from "@/lib/infrastructure/site-settings"

export const MAIN_SINGLE_TYPES = ["site-settings", "app-settings", "app-setting", "homepage"]

export const SCHEMA_ORDER_RULE =
  "Schema order: (1) analyze the existing Single Types and Components and decide which page uses each field; " +
  "(2) fill `site-settings`, app settings and `homepage` with real initial data; " +
  "(3) only then design Content Types for what is still missing, reusing those Components and never duplicating a default model."

// `brand-name` is filled with the workspace name automatically, so it says nothing about the agent's work.
const AUTOMATIC: Record<string, unknown> = { ...DEFAULT_SITE_SETTINGS_DATA, "brand-name": undefined }

function isBlank(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return true
  if (Array.isArray(value)) return value.every(isBlank)
  return typeof value === "object" && Object.values(value as object).every(isBlank)
}

/** True when the entry holds nothing beyond what SaCMS filled in by itself. */
export function isUnfilled(slug: string, data: unknown): boolean {
  return Object.entries((data ?? {}) as Record<string, unknown>).every(([key, value]) =>
    isBlank(value) || (slug === "site-settings" && (key === "brand-name" || AUTOMATIC[key] === value)),
  )
}

type SingleTypeReader = {
  singleType: { findMany: (args: any) => Promise<any[]> }
}

/** Slugs of the main Single Types of this workspace that still have no real data. */
export async function unfilledMainSingleTypes(client: SingleTypeReader, tenantId: string): Promise<string[]> {
  const rows = await client.singleType.findMany({
    where: {
      slug: { in: MAIN_SINGLE_TYPES },
      draftTemplateId: null,
      OR: [{ tenantId }, { tenantId: null, tenants: { some: { tenantId, enabled: true } } }],
    },
    select: { slug: true, tenants: { where: { tenantId }, select: { data: true } } },
  })
  return rows
    .filter((row) => (row.tenants ?? []).every((entry: { data: unknown }) => isUnfilled(row.slug, entry.data)))
    .map((row) => row.slug)
}

export function singleTypesFirstResponse(message: string, unfilled: string[] = []) {
  return {
    content: [{ type: "text" as const, text: `❌ ${message}` }],
    structuredContent: { ok: false, code: "SINGLE_TYPES_FIRST", unfilled, message },
    isError: true,
  }
}
