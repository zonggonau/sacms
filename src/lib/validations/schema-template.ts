import { z } from "zod/v4"
import { VALID_FIELD_TYPES } from "@/lib/field-types"

/**
 * Shared shape for a Schema Template's `schema` JSON blob (prisma/schema.prisma
 * SchemaTemplate.schema) — a bundle of Content Type / Single Type / Component
 * model definitions, the same field shape get_full_schema returns for a real
 * workspace. Used by both the dashboard REST route
 * (src/app/api/tenant/[tenant]/schema-templates/route.ts) and the SaCMS
 * Global "Schema Template" MCP server (src/app/api/mcp/global-schema), so
 * the validation rules only live in one place.
 *
 * Fourth external audit, ERR-4: `type`/model `slug` were briefly tightened
 * here directly (z.enum of the 36 types, a kebab-case regex) — confirmed
 * live this was wrong for the MCP server specifically: this shape is
 * embedded in every affected tool's OWN `inputSchema`, and the MCP SDK's
 * validateToolInput parses the FULL inputSchema (including this nested
 * shape) BEFORE the handler ever runs, rejecting with its own generic,
 * stop-at-first-issue McpError — our handler's nicer validateBundleReferences
 * pass (itemized issues, a real structuredContent.code, a list_field_types
 * pointer) never even got a chance to run. Kept loose here on purpose —
 * see schema-template-validation.ts's own VALID_FIELD_TYPES/
 * FIELD_SLUG_FORMAT_RE checks for where this is actually enforced, past
 * the SDK's own pre-handler gate.
 */

export const schemaTemplateFieldSchema = z.object({
  name: z.string().describe("Field label shown in the CMS editor, e.g. 'Cover Image'"),
  slug: z.string().describe("Field key used in the Content API's JSON, e.g. 'cover-image'. Kebab-case is the convention (not hard-enforced — document_template fields that mirror a .docx's own placeholder keys verbatim are a known, deliberate exception)."),
  // The valid values are listed in the description as a hint for clients,
  // not enforced as a z.enum — see this file's header comment for why.
  type: z.string().describe(`One of: ${VALID_FIELD_TYPES.join(", ")}. Call list_field_types for each type's options/relationSlug/entryValue shape. A typo'd/fictional type is rejected by validateBundleReferences with a list_field_types pointer, not at this schema layer (see this file's own header comment for why).`),
  required: z.boolean().optional().describe("Default false."),
  unique: z.boolean().optional().describe("Default false."),
  relationSlug: z.string().optional().describe("Required when type is 'relation' — the target Content Type/Single Type's slug (must match one elsewhere in this same bundle, or be 'member' for the tenant's own end-user table)."),
  componentSlug: z.string().optional().describe("Used by a 'component'-type field's options.componentSlug instead (kept here only for a looser/legacy shape some callers use) — prefer options: { componentSlug: '...' }."),
  // Generic per-type extras — the field this whole module was missing:
  // `select`/`multiselect` need { choices: [{label, value}, ...] } to be
  // anything but a plain text input once materialized into a real
  // ContentType/SingleType/Component (see schema-template-sync.ts). Also
  // carries other field-specific extras (e.g. currency's currencyCode),
  // same generic bag SchemaField.options already uses everywhere else.
  options: z.record(z.string(), z.any()).optional().describe("Per-type extras — call list_field_types first, its `supportedOptions`/`exampleOptions` per type is the authoritative shape. No `default` value concept exists anywhere in SaCMS's schema model yet (SchemaField has no such column) — don't invent one."),
})

export const schemaTemplateModelSchema = z.object({
  name: z.string(),
  slug: z.string(),
  description: z.string().optional(),
  fields: z.array(schemaTemplateFieldSchema),
  dummyData: z.array(z.record(z.string(), z.any())).optional(),
  publicAccess: z.enum(["public", "private"]).optional().describe("Content Types only. \"private\": visitors cannot read its entries through the public API; a signed-in member can read only the entries they created (server-side API tokens read all) (a form inbox such as registrations or complaints; the site submits with process.env.SACMS_FORM_TOKEN from a Server Action and reads entries back with SACMS_API_KEY and status DRAFT). Omitted: public, except slugs that look like a form inbox, which default to private."),
  // Content Types only — Single Types have no grouping concept anywhere in
  // SaCMS (ContentTypeGroup has no relation to SingleType), so this is
  // simply ignored by materialize/serialize for a singleType/component
  // model. References `groups[].slug` below, NOT a real database id —
  // templates are plain JSON with no group rows of their own yet.
  group: z.string().optional(),
})

// A template has no real ContentTypeGroup rows (those only exist once
// materialized into a real tenant) — `slug` is a synthetic, template-local
// key each contentTypes[] entry's `group` field references, and
// `parentSlug` nests groups the same way `parentId` does on the real
// model (3 levels max, enforced at materialize time by the same
// content-type-group-service.ts the dashboard dialog and the per-workspace
// MCP server's group tools use). List parents before their children.
export const schemaTemplateGroupSchema = z.object({
  slug: z.string(),
  name: z.string(),
  parentSlug: z.string().optional(),
})

export const schemaTemplateBundleSchema = z.object({
  groups: z.array(schemaTemplateGroupSchema).default([]),
  contentTypes: z.array(schemaTemplateModelSchema).default([]),
  singleTypes: z.array(schemaTemplateModelSchema).default([]),
  components: z.array(schemaTemplateModelSchema).default([]),
})

export const createSchemaTemplateSchema = z.object({
  name: z.string().trim().min(1, "Nama template wajib diisi").max(150),
  category: z.string().trim().min(1, "Kategori wajib diisi").max(100),
  icon: z.string().trim().max(10).optional(),
  description: z.string().trim().max(500).optional(),
  schema: schemaTemplateBundleSchema,
})
