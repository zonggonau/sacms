/**
 * Fills every empty field of a form with a placeholder value that matches its
 * field type, without calling AI (no credits, works offline, same result every
 * time). Reuses the sample-content generator so the shapes match what the CMS
 * field renderers read and write.
 *
 * Only empty fields are filled. A value the user already typed is never
 * replaced. Fields that need a real choice (relation, media, component,
 * repeater) are reported in `skipped` instead of being invented.
 */
import { sampleFieldValue, type ValueContext } from "@/lib/sample-content/values"
import type { SampleField, SampleSchema } from "@/lib/sample-content/plan"
import { isAiFieldEmpty } from "@/lib/content/field-ai"

export interface PlaceholderResult {
  /** Values to merge into the form. Only contains fields that were filled. */
  values: Record<string, unknown>
  /** Slugs filled with placeholder values. */
  filled: string[]
  /** Slugs that already had a value and were left alone. */
  kept: string[]
  /** Slugs that need a manual choice (relation, media, component, ...). */
  skipped: string[]
}

// No components, relation targets or uploaded media are known on a single
// page, so those field types have no placeholder and land in `skipped`.
const EMPTY_SCHEMA: SampleSchema = { contentTypes: [], singleTypes: [], components: [] }

export function slugifyPlaceholder(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export function buildPlaceholderValues(
  fields: readonly SampleField[],
  current: Record<string, unknown>,
  modelName: string,
): PlaceholderResult {
  const ctx: ValueContext = {
    index: 0,
    contentTypeName: modelName,
    relationIds: () => [],
    mediaIds: [],
    schema: EMPTY_SCHEMA,
  }
  const result: PlaceholderResult = { values: {}, filled: [], kept: [], skipped: [] }

  for (const field of fields) {
    if (!isAiFieldEmpty(current[field.slug], field)) {
      result.kept.push(field.slug)
      continue
    }
    const value =
      field.type === "slug"
        ? slugifyPlaceholder(`contoh ${modelName}`) || undefined
        : sampleFieldValue(field, ctx)

    if (value === undefined) {
      result.skipped.push(field.slug)
      continue
    }
    result.values[field.slug] = value
    result.filled.push(field.slug)
  }

  return result
}
