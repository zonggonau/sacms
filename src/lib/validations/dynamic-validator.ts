import { z } from "zod/v4"
import { db } from "@/lib/database"
import { isFieldVisible, isStudioFieldEnabled } from "@/lib/field-visibility"
import type { PrismaClient } from "../../../prisma/generated-client"

/**
 * Dynamic Content Validator
 * Validates JSON content data against SchemaField definitions from the DB.
 */

export interface FieldDefinition {
  name: string
  slug: string
  type: string
  required: boolean
  unique?: boolean
  relationSlug?: string | null
  options?: any
}

export async function validateDynamicContent(
  contentTypeId: string,
  tenantId: string,
  data: Record<string, any>,
  entryId?: string, // Pass entryId for updates to skip self-uniqueness check
  options: { enforceRequired?: boolean; client?: PrismaClient; studio?: boolean } = {}
): Promise<{ success: boolean; errors?: Record<string, string> }> {
  const enforceRequired = options.enforceRequired ?? true
  const client = options.client ?? db
  // 1. Get field definitions for this content type
  const fields = await client.schemaField.findMany({
    where: { contentTypeId },
  })

  const errors: Record<string, string> = {}

  for (const field of fields) {
    const value = data[field.slug]

    // Check Required (skip fields hidden by conditional visibility `options.showIf`)
    if (
      enforceRequired &&
      field.required &&
      isFieldVisible(field, data) &&
      (!options.studio || isStudioFieldEnabled(field))
    ) {
      if (value === undefined || value === null || value === "") {
        errors[field.slug] = `${field.name} is required`
        continue
      }
      if (typeof value === "object" && !Array.isArray(value)) {
        if (field.type === "phone" && (!value.number || String(value.number).trim() === "")) {
          errors[field.slug] = `${field.name} is required`
          continue
        }
      }
    }

    // Skip further checks if empty and not required
    if (value === undefined || value === null || value === "") continue

    // Type Validation
    switch (field.type) {
      case "number":
      case "integer":
      case "currency":
      case "rating":
      case "percent":
        if (typeof value !== "number" && (typeof value !== "string" || isNaN(Number(value)) || value.trim() === "")) {
          errors[field.slug] = `${field.name} must be a number`
        }
        break
      case "boolean":
        if (typeof value !== "boolean" && value !== "true" && value !== "false" && value !== 1 && value !== 0) {
          errors[field.slug] = `${field.name} must be a boolean`
        }
        break
      case "email":
        const emailSchema = z.string().email()
        if (typeof value !== "string" || !emailSchema.safeParse(value).success) {
          errors[field.slug] = `Invalid email format`
        }
        break
      case "date":
      case "datetime":
        if (typeof value === "string" && isNaN(Date.parse(value))) {
          errors[field.slug] = `Invalid date format`
        }
        break
      case "relation": {
        // Stored as a plain string id (single) or array of string ids
        // (multi) — see relation-labels.ts's batchFetchRelationLabels for
        // the same shape assumption elsewhere in the codebase.
        const targetIds = Array.isArray(value) ? value : [value]
        if (!targetIds.every((v) => typeof v === "string" && v.length > 0)) {
          errors[field.slug] = `${field.name} has an invalid relation value`
          break
        }

        let opts: any = field.options
        if (typeof opts === "string") {
          try { opts = JSON.parse(opts) } catch { opts = {} }
        }

        if (opts?.targetModel === "member") {
          const foundCount = await client.member.count({
            where: { id: { in: targetIds as string[] }, tenantId },
          })
          if (foundCount !== targetIds.length) {
            errors[field.slug] = `${field.name} references one or more members that don't exist`
          }
          break
        }

        const relTargetSlug =
          field.relationSlug ||
          (typeof opts?.targetSlug === "string" ? opts.targetSlug : "") ||
          (typeof opts?.targetContentType === "string" ? opts.targetContentType : "")

        if (opts?.targetModel === "single-type") {
          if (!relTargetSlug) break
          const targetSingleType = await (client as any).singleType?.findFirst?.({
            where: {
              slug: relTargetSlug,
              draftTemplateId: null,
              OR: [
                { tenantId },
                { tenantId: null, tenants: { some: { tenantId, enabled: true } } },
              ],
            },
            select: { id: true, slug: true },
          })
          if (!targetSingleType) {
            errors[field.slug] = `${field.name} points at an unknown single type`
            break
          }
          const validValues = new Set([targetSingleType.id, targetSingleType.slug])
          if (!(targetIds as string[]).every((v) => validValues.has(v))) {
            errors[field.slug] = `${field.name} references a single type that doesn't exist`
          }
          break
        }

        if (!relTargetSlug) break
        // Deterministic lookup: prefer tenant-owned model first, otherwise require an assigned/enabled global model.
        let targetContentType = await client.contentType.findFirst({
          where: {
            slug: relTargetSlug,
            tenantId,
            draftTemplateId: null,
          },
          select: { id: true, tenantId: true },
        })
        if (!targetContentType) {
          targetContentType = await client.contentType.findFirst({
            where: {
              slug: relTargetSlug,
              tenantId: null,
              draftTemplateId: null,
              tenants: { some: { tenantId, enabled: true } },
            },
            select: { id: true, tenantId: true },
          })
        }
        if (!targetContentType) {
          errors[field.slug] = `${field.name} points at an unknown content type`
          break
        }
        const uniqueTargetIds = Array.from(new Set(targetIds as string[]))
        const foundCount = await client.contentEntry.count({
          where: {
            id: { in: uniqueTargetIds },
            contentTypeId: targetContentType.id,
            deletedAt: null,
            ...(targetContentType.tenantId === null
              ? { OR: [{ tenantId }, { tenantId: null }] }
              : { tenantId }),
          },
        })
        if (foundCount !== uniqueTargetIds.length) {
          errors[field.slug] = `${field.name} references one or more entries that don't exist`
        }
        break
      }
      // Add more specific type checks as needed
    }

    // Uniqueness Check (if enabled)
    if (field.unique && typeof value !== "object") {
      const existing = await client.contentEntry.findFirst({
        where: {
          contentTypeId,
          tenantId,
          deletedAt: null,
          id: entryId ? { not: entryId } : undefined,
          data: {
            path: [field.slug],
            equals: value,
          },
        },
      })

      if (existing) {
        errors[field.slug] = `${field.name} must be unique`
      }
    }
  }

  return {
    success: Object.keys(errors).length === 0,
    errors,
  }
}
