import type { Prisma, PrismaClient } from "@/lib/database"
import { db } from "@/lib/database"
import { parseSingleTypeData, readSingleTypeAssignment } from "@/lib/single-type-publication"
import {
  redactPasswordFields,
  loadTenantComponentFieldMap,
  type ComponentFieldMap,
} from "@/lib/content/password-redaction"

interface ContentResolutionOptions {
  client?: PrismaClient
  includeUnpublished?: boolean
  includeSingleTypeDraft?: boolean
}

const MAX_RESOLUTION_DEPTH = 5

/**
 * Resolves a content entry or single type data by resolving its relations and components.
 * This ensures that the dynamic content (like Hero Sections or Related News) is fully
 * populated in the API response.
 */
export async function resolveContentData(
  tenantId: string,
  data: any,
  schemaFields: any[],
  options: ContentResolutionOptions = {},
): Promise<any> {
  const client = options.client ?? db
  const componentMap = await loadTenantComponentFieldMap(client, tenantId)
  return resolveFields(tenantId, data, schemaFields, options, new Set(), componentMap, 0)
}

async function resolveFields(
  tenantId: string,
  data: any,
  schemaFields: any[],
  settings: ContentResolutionOptions,
  ancestors: ReadonlySet<string>,
  componentMap?: ComponentFieldMap,
  depth: number = 0,
): Promise<any> {
  if (!data || typeof data !== "object" || Array.isArray(data) || !schemaFields || schemaFields.length === 0) return data

  const client = settings.client ?? db
  const resolvedData = redactPasswordFields({ ...data }, schemaFields, componentMap)
  if (depth >= MAX_RESOLUTION_DEPTH) return resolvedData

  for (const field of schemaFields) {
    if (field.type === "password") continue
    const value = resolvedData[field.slug]
    if (value === undefined || value === null) continue

    let options = field.options
    if (typeof field.options === "string") {
      try { options = JSON.parse(field.options) } catch { options = {} }
    }

    if (field.type === "relation") {
      const targetModel = options?.targetModel || 'content-type'
      const targetSlug =
        (typeof field.relationSlug === "string" && field.relationSlug) ||
        (typeof options?.targetSlug === "string" && options.targetSlug) ||
        null

      // Resolve relation (single or multiple) scoped to the field's declared targetSlug
      if (Array.isArray(value)) {
        resolvedData[field.slug] = await Promise.all(
          value.map((id) => resolveRelation(tenantId, id, targetModel, targetSlug, settings, ancestors, componentMap, depth + 1))
        )
      } else if (typeof value === 'string' && value.length > 0) {
        resolvedData[field.slug] = await resolveRelation(tenantId, value, targetModel, targetSlug, settings, ancestors, componentMap, depth + 1)
      }
    } else if (field.type === "component") {
      // Resolve component fields
      const componentSlug = options?.componentSlug
      const repeatable = options?.repeatable || false

      if (componentSlug) {
        let componentFields = componentMap?.get(componentSlug)
        if (!componentFields && client.component?.findFirst) {
          const component = await client.component.findFirst({
            where: {
              slug: componentSlug,
              deletedAt: null,
              draftTemplateId: null,
              OR: [
                { tenantId: tenantId },
                { tenantId: null }
              ]
            },
            orderBy: {
              tenantId: { sort: 'desc', nulls: 'last' }
            },
            include: { schemaFields: true },
          })
          componentFields = component?.schemaFields
        }

        if (componentFields) {
          if (repeatable && Array.isArray(value)) {
            resolvedData[field.slug] = await Promise.all(
              value.map((item) => resolveFields(tenantId, item, componentFields!, settings, ancestors, componentMap, depth + 1))
            )
          } else if (!repeatable && value && typeof value === 'object' && !Array.isArray(value)) {
            resolvedData[field.slug] = await resolveFields(tenantId, value, componentFields, settings, ancestors, componentMap, depth + 1)
          }
        }
      }
    } else if ((field.type === "repeater" || field.type === "dynamicZone" || field.type === "dynamic_zone") && Array.isArray(value)) {
      const fallbackSlug = typeof options?.componentSlug === "string" ? options.componentSlug : null
      resolvedData[field.slug] = await Promise.all(
        value.map(async (block) => {
          if (!block || typeof block !== "object" || Array.isArray(block)) return block
          const b = block as Record<string, unknown>
          const compSlug = typeof b.__component === "string" ? b.__component : fallbackSlug
          if (!compSlug) return block
          const compFields = componentMap?.get(compSlug)
          if (!compFields?.length) return block
          return resolveFields(tenantId, b, compFields, settings, ancestors, componentMap, depth + 1)
        })
      )
    }
  }

  return resolvedData
}

/**
 * Resolves a single relation by ID or Slug. 
 * Supports both ContentEntry and SingleType data.
 */
async function resolveRelation(
  tenantId: string,
  idOrSlug: string,
  targetModel: string,
  targetSlug: string | null,
  options: ContentResolutionOptions,
  ancestors: ReadonlySet<string>,
  componentMap?: ComponentFieldMap,
  depth: number = 0,
): Promise<any> {
  if (typeof idOrSlug !== "string") return idOrSlug
  if (depth > MAX_RESOLUTION_DEPTH) return idOrSlug

  const relationKey = `${targetModel}:${targetSlug ?? "*"}:${idOrSlug}`
  if (ancestors.has(relationKey)) return idOrSlug
  const nextAncestors = new Set(ancestors).add(relationKey)
  const client = options.client ?? db

  // If we specifically know it's a single-type (from field config options.targetModel)
  if (targetModel === 'single-type') {
    if (targetSlug && idOrSlug !== targetSlug) return null
    const includeDraft = options.includeSingleTypeDraft === true
    const singleType = await client.singleType.findFirst({
      where: { slug: idOrSlug, draftTemplateId: null, OR: [{ tenantId }, { tenantId: null }] },
      include: { schemaFields: true },
      orderBy: { tenantId: { sort: "desc", nulls: "last" } },
    })
    
    if (singleType) {
      const where: Prisma.TenantSingleTypeAssignmentWhereInput = {
        tenantId, singleTypeId: singleType.id, enabled: true,
        ...(!includeDraft && { publishedAt: { not: null } }),
      }
      const assignment = await client.tenantSingleTypeAssignment.findFirst({ where })

      if (assignment) {
        const { data } = readSingleTypeAssignment(assignment, includeDraft)
        const resolvedData = await resolveFields(tenantId, data, singleType.schemaFields, options, nextAncestors, componentMap, depth)
        return {
          id: idOrSlug, // using slug as ID for single type references
          ...resolvedData,
          _meta: {
            singleType: singleType.slug,
            publishedAt: assignment.publishedAt,
          }
        }
      }
    }
    return null
  }

  if (targetModel === 'member') {
    const member = await client.member.findFirst({
      where: { id: idOrSlug, tenantId },
      // Only expose public profile fields when serving unauthenticated public responses
      select: options.includeUnpublished
        ? { id: true, name: true, email: true, avatar: true, role: true, status: true, createdAt: true }
        : { id: true, name: true, avatar: true },
    })
    return member || null
  }

  // Fail-closed: only include unpublished entries when `includeUnpublished === true` explicitly.
  const entry = await client.contentEntry.findFirst({
    where: {
      id: idOrSlug, tenantId, deletedAt: null,
      contentType: {
        draftTemplateId: null,
        ...(targetSlug ? { slug: targetSlug } : {}),
      },
      ...(options.includeUnpublished !== true && { status: "PUBLISHED" as const }),
    },
    include: { contentType: { include: { schemaFields: true } } },
  })

  if (entry) {
    // Recursively resolve the entry's data
    const resolvedEntryData = await resolveFields(
      tenantId,
      parseSingleTypeData(entry.data),
      entry.contentType.schemaFields,
      options,
      nextAncestors,
      componentMap,
      depth,
    )

    return {
      id: entry.id,
      ...resolvedEntryData,
      _meta: {
        contentType: entry.contentType.slug,
        status: entry.status,
        publishedAt: entry.publishedAt,
      }
    }
  }

  // Fallback if not found or not an ID
  return idOrSlug
}
