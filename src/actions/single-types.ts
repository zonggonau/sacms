"use server"
// Trigger Next.js rebuild for SingleType showInCms patch v4

import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { getTenantDb } from "@/lib/database"
import { TenantDatabaseUnavailableError } from "@/lib/tenant-database-error"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { createSingleTypeSchema, updateSingleTypeSchema, saveSingleTypeDataSchema } from "@/lib/validations"
import { processAutoSlugs } from "@/lib/slug"
import { revalidatePath } from "next/cache"
import { parseSchemaFieldOptions } from "./content-pipeline"
import { validateContentEntry } from "@/lib/content-validations"
import { assertSchemaEditable } from "@/lib/schema-lock"
import { logAudit } from "@/lib/audit-log"
import { hashPasswordFieldsRecursive, redactPasswordFields } from "@/lib/content/password-redaction"
import {
  invalidateSingleTypePublication,
  readSingleTypeAssignment,
  singleTypeContentWrite,
} from "@/lib/single-type-publication"
import { DEFAULT_LOCALE } from "@/lib/content-locales"

function resolveSingleTypeLocale(locale?: string | null): string {
  const clean = typeof locale === "string" ? locale.trim().toLowerCase() : ""
  return clean && /^[a-z0-9_-]{2,20}$/.test(clean) ? clean : DEFAULT_LOCALE
}

// Halaman Statis (Single Types) content is meant to be entered by the
// workspace owner/admin, not regular members — unlike normal Content Types,
// there's no per-role RBAC permission for this, so it's gated directly on
// the tenant role.
function isStaticPageManager(role: string): boolean {
  return role === "owner" || role === "admin"
}

export async function getSingleTypesAction(tenantSlug: string, scope?: "studio", locale?: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }
    if (!isStaticPageManager(access.role)) return { error: "Forbidden" }

    const rbacContentType = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_TYPE_READ)
    const rbacContent = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
    if (!rbacContentType.allowed && !rbacContent.allowed) return { error: "Forbidden" }

    const tenantId = access.tenantId
    const activeLocale = resolveSingleTypeLocale(locale)
    const tenantDb = await getTenantDb(tenantSlug)

    const singleTypes = await tenantDb.singleType.findMany({
      where: {
        // See ContentType's getContentTypesAction — same draft-template
        // tagging convention, kept out of the normal list.
        draftTemplateId: null,
        ...(scope === "studio" ? { showInCms: true } : {}),
        OR: [
          { tenantId: tenantId },
          {
            tenantId: null,
            tenants: { some: { tenantId: tenantId, enabled: true } }
          },
        ]
      },
      include: {
        schemaFields: { orderBy: { order: 'asc' } }
      },
      orderBy: { name: 'asc' }
    })

    const assignments = await tenantDb.tenantSingleTypeAssignment.findMany({
      where: { tenantId, locale: activeLocale }
    })
    const assignmentsByType = new Map(assignments.map((assignment) => [assignment.singleTypeId, assignment]))

    const singleTypesMap = new Map()

    for (const st of singleTypes) {
      const assignment = assignmentsByType.get(st.id)

      const formattedFields = parseSchemaFieldOptions(st.schemaFields)

      const mappedSt = {
        ...st,
        fields: formattedFields,
        data: assignment
          ? redactPasswordFields(readSingleTypeAssignment(assignment, true).data, formattedFields)
          : {},
        publishedAt: assignment?.publishedAt || null,
        hasPendingDraft: assignment?.draftData != null,
        ...(scope === "studio" ? { updatedAt: assignment?.updatedAt ?? null } : {}),
        isGlobal: st.tenantId === null,
      }

      if (!singleTypesMap.has(st.slug) || st.tenantId !== null) {
        singleTypesMap.set(st.slug, mappedSt)
      }
    }

    return { singleTypes: Array.from(singleTypesMap.values()) }
  } catch (error) {
    if (error instanceof TenantDatabaseUnavailableError) return { error: error.message }
    console.error("Error fetching single types:", error)
    return { error: "Internal server error" }
  }
}

export async function getSingleTypeBySlugAction(tenantSlug: string, slug: string, scope?: "studio", locale?: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }
    if (!isStaticPageManager(access.role)) return { error: "Forbidden" }

    const rbacContentType = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_TYPE_READ)
    const rbacContent = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
    if (!rbacContentType.allowed && !rbacContent.allowed) return { error: "Forbidden" }

    const tenantId = access.tenantId
    const activeLocale = resolveSingleTypeLocale(locale)
    const tenantDb = await getTenantDb(tenantSlug)
    // No draftTemplateId:null filter — single-item lookup by slug is also
    // how the edit page reaches a template's materialized draft rows.
    const singleType = await tenantDb.singleType.findFirst({
      where: {
        slug,
        ...(scope === "studio" ? { draftTemplateId: null, showInCms: true } : {}),
        OR: [
          { tenantId: tenantId },
          {
            tenantId: null,
            tenants: { some: { tenantId: tenantId, enabled: true } }
          },
        ]
      },
      include: {
        schemaFields: { orderBy: { order: 'asc' } }
      },
      ...(scope === "studio" ? { orderBy: { tenantId: { sort: "desc", nulls: "last" } } } : {}),
    })

    if (!singleType) return { error: "Single type not found" }

    const [allAssignments, tenantLocales] = await Promise.all([
      tenantDb.tenantSingleTypeAssignment.findMany({
        where: { tenantId, singleTypeId: singleType.id },
        orderBy: { locale: "asc" },
      }),
      tenantDb.tenantLocale
        .findMany({
          where: { tenantId, isEnabled: true },
          orderBy: [{ isDefault: "desc" }, { code: "asc" }],
        })
        .catch(() => []),
    ])

    const assignment = allAssignments.find((a) => a.locale === activeLocale) || null
    const formattedFields = parseSchemaFieldOptions(singleType.schemaFields)

    const localeStatuses = allAssignments.map((a) => {
      const snap = readSingleTypeAssignment(a, true).data
      return {
        locale: a.locale,
        publishedAt: a.publishedAt || null,
        hasPendingDraft: a.draftData != null,
        hasData: Object.keys(snap || {}).length > 0,
      }
    })

    return {
      singleType: {
        ...singleType,
        fields: formattedFields,
        locale: activeLocale,
        data: assignment
          ? redactPasswordFields(readSingleTypeAssignment(assignment, true).data, formattedFields)
          : {},
        hasPendingDraft: assignment?.draftData != null,
        publishedAt: assignment?.publishedAt || null,
        isGlobal: singleType.tenantId === null,
        localeStatuses,
        workspaceLocales: tenantLocales.map((l) => ({
          code: l.code,
          name: l.name,
          isDefault: l.isDefault,
        })),
      }
    }
  } catch (error) {
    console.error("Error fetching single type:", error)
    return { error: "Internal server error" }
  }
}

export async function createSingleTypeAction(tenantSlug: string, data: any) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_TYPE_CREATE)
    if (!rbac.allowed) return { error: "Forbidden" }

    const lockError = await assertSchemaEditable(access.tenantId)
    if (lockError) return lockError

    const tenantId = access.tenantId
    const tenantDb = await getTenantDb(tenantSlug)

    const result = createSingleTypeSchema.safeParse(data)
    if (!result.success) return { error: result.error.issues[0]?.message ?? "Validation failed" }
    const { name, slug, description, showInCms, fields } = result.data

    const { enforcePlanLimit } = await import("@/lib/plan-enforcement")
    const enforcement = await enforcePlanLimit(tenantId, "content_types", session.user.id)
    if (!enforcement.allowed) return { error: enforcement.message }

    const existing = await tenantDb.singleType.findFirst({
      where: { tenantId: tenantId, slug }
    })

    if (existing) return { error: "Slug already exists in this workspace" }

    const singleType = await tenantDb.singleType.create({
      data: {
        tenantId: tenantId,
        name,
        slug,
        description,
        showInCms: showInCms ?? true,
        isPublished: true,
        schemaFields: {
          create: fields?.map((field: any, index: number) => ({
            name: field.name,
            slug: field.slug,
            type: field.type,
            required: !!field.required,
            unique: !!field.unique,
            options: field.options || {},
            jsonPath: field.jsonPath || null,
            relationSlug: field.relationSlug || null,
            order: index,
          })) || [],
        },
        tenants: {
          create: {
            tenantId: tenantId,
            enabled: true,
            data: {},
            publishedAt: new Date(),
          }
        }
      },
      include: { schemaFields: true }
    })

    logAudit({
      userId: session.user.id,
      tenantId,
      action: "single_type.create",
      entity: "SingleType",
      entityId: singleType.id,
      data: { slug: singleType.slug, name: singleType.name },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/single-types`)
    revalidatePath(`/dashboard/${tenantSlug}/cms`)
    return { singleType }
  } catch (error) {
    console.error("Error creating single type:", error)
    return { error: "Internal server error" }
  }
}

export async function updateSingleTypeAction(tenantSlug: string, id: string, data: any) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_TYPE_UPDATE)
    if (!rbac.allowed) return { error: "Forbidden" }

    const lockError = await assertSchemaEditable(access.tenantId)
    if (lockError) return lockError

    const tenantDb = await getTenantDb(tenantSlug)

    const result = updateSingleTypeSchema.safeParse(data)
    if (!result.success) return { error: result.error.issues[0]?.message ?? "Validation failed" }
    const { name, slug, description, showInCms, fields } = result.data

    // No draftTemplateId:null filter — this is how a template's materialized
    // draft rows get edited via the normal builder UI during authoring.
    const existingSingleType = await tenantDb.singleType.findFirst({
      where: { id },
    })

    if (!existingSingleType) return { error: "Single type not found" }

    const isGlobal = existingSingleType.tenantId === null
    const isOwnedByOther = existingSingleType.tenantId !== null && existingSingleType.tenantId !== access.tenantId

    if (isGlobal || isOwnedByOther) {
      return { error: "Global or cross-tenant single types cannot be modified by tenant admins" }
    }

    if (slug && slug !== existingSingleType.slug) {
      const slugConflict = await tenantDb.singleType.findFirst({
        where: { slug, tenantId: access.tenantId },
      })
      if (slugConflict) return { error: "A single type with this slug already exists" }
    }

    const updatedSingleType = await tenantDb.$transaction(async (tx) => {
      if (fields !== undefined) {
        await tx.schemaField.deleteMany({
          where: { singleTypeId: id },
        })
      }

      return await tx.singleType.update({
        where: { id },
        data: {
          name,
          slug,
          description,
          showInCms: showInCms !== undefined ? showInCms : (existingSingleType as any).showInCms ?? true,
          schemaFields:
            fields !== undefined
              ? {
                  create: fields.map((field: any, index: number) => ({
                    name: field.name,
                    slug: field.slug,
                    type: field.type,
                    required: field.required || false,
                    unique: field.unique || false,
                    options: field.options || {},
                    jsonPath: field.jsonPath || null,
                    relationSlug:
                      field.type === "relation"
                        ? (field.relationSlug || field.targetSlug || (typeof field.options === "object" ? field.options?.targetSlug : null) || null)
                        : null,
                    order: index,
                  })),
                }
              : undefined,
        },
        include: {
          schemaFields: { orderBy: { order: 'asc' } },
        },
      })
    })

    const formattedFields = parseSchemaFieldOptions(updatedSingleType.schemaFields)

    logAudit({
      userId: session.user.id,
      tenantId: access.tenantId,
      action: "single_type.update",
      entity: "SingleType",
      entityId: updatedSingleType.id,
      data: { slug: updatedSingleType.slug, name: updatedSingleType.name },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/single-types`)
    revalidatePath(`/dashboard/${tenantSlug}/developer/single-types/${updatedSingleType.slug}/edit`)
    revalidatePath(`/dashboard/${tenantSlug}/cms/single-types/${updatedSingleType.slug}`)
    revalidatePath(`/dashboard/${tenantSlug}/cms`)
    
    return { singleType: { ...updatedSingleType, schemaFields: formattedFields } }
  } catch (error) {
    console.error("Error updating single type:", error)
    return { error: "Internal server error" }
  }
}

export async function deleteSingleTypeAction(tenantSlug: string, id: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_TYPE_DELETE)
    if (!rbac.allowed) return { error: "Forbidden" }

    const lockError = await assertSchemaEditable(access.tenantId)
    if (lockError) return lockError

    const tenantDb = await getTenantDb(tenantSlug)

    const existingSingleType = await tenantDb.singleType.findFirst({
      where: { id },
      include: { tenants: true }
    })

    if (!existingSingleType) return { error: "Single type not found" }

    const isGlobal = existingSingleType.tenantId === null
    const isOwnedByOther = !isGlobal && existingSingleType.tenantId !== access.tenantId

    if (isGlobal || isOwnedByOther) {
      return { error: "Global single types cannot be deleted by tenant admins" }
    }

    // Relational Dependency Guard: check if any schema field references this single type
    const referencingFields = await tenantDb.schemaField.findMany({
      where: {
        relationSlug: existingSingleType.slug,
        NOT: { singleTypeId: id },
        OR: [
          { contentType: { tenantId: access.tenantId, draftTemplateId: null } },
          { singleType: { tenantId: access.tenantId, draftTemplateId: null } },
          { component: { tenantId: access.tenantId, draftTemplateId: null } },
          { contentType: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } } },
          { singleType: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } } },
          { component: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } } },
        ],
      },
      include: {
        contentType: true,
        singleType: true,
        component: true
      }
    })

    if (referencingFields.length > 0) {
      const parentName = referencingFields[0].contentType?.name || referencingFields[0].singleType?.name || referencingFields[0].component?.name || "skema lain"
      return { 
        error: `Tidak dapat menghapus single type "${existingSingleType.name}" karena sedang direferensikan oleh field "${referencingFields[0].name}" pada ${parentName}. Hapus field relasi tersebut terlebih dahulu.` 
      }
    }

    await tenantDb.singleType.delete({ where: { id } })

    logAudit({
      userId: session.user.id,
      tenantId: access.tenantId,
      action: "single_type.delete",
      entity: "SingleType",
      entityId: id,
      data: { slug: existingSingleType.slug, name: existingSingleType.name },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/single-types`)
    revalidatePath(`/dashboard/${tenantSlug}/cms`)
    return { success: true }
  } catch (error) {
    console.error("Error deleting single type:", error)
    return { error: "Internal server error" }
  }
}

/**
 * Takes a Single Type offline: clears publishedAt so the
 * public API stops serving it. saveSingleTypeDataAction(..., publish:
 * false) can't do this — it only writes a draft and leaves the published
 * version live. The current published values move into the draft (unless
 * a newer draft already exists), so nothing is lost and republishing puts
 * the same content back.
 */
export async function unpublishSingleTypeAction(tenantSlug: string, singleTypeId: string, locale?: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }
    if (!isStaticPageManager(access.role)) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_PUBLISH)
    if (!rbac.allowed) return { error: "Forbidden" }

    const tenantId = access.tenantId
    const activeLocale = resolveSingleTypeLocale(locale)
    const tenantDb = await getTenantDb(tenantSlug)
    const singleType = await tenantDb.singleType.findFirst({
      where: {
        id: singleTypeId,
        draftTemplateId: null,
        OR: [
          { tenantId },
          { tenantId: null, tenants: { some: { tenantId, enabled: true } } },
        ],
      },
      select: { id: true, slug: true },
    })
    if (!singleType) return { error: "Single type not found" }

    const assignment = await tenantDb.tenantSingleTypeAssignment.findUnique({
      where: { tenantId_singleTypeId_locale: { tenantId, singleTypeId, locale: activeLocale } },
    })
    if (!assignment?.publishedAt) return { error: "Single type ini belum terbit." }

    await tenantDb.tenantSingleTypeAssignment.update({
      where: { id: assignment.id },
      data: {
        publishedAt: null,
        ...(assignment.draftData == null ? { draftData: assignment.data ?? {} } : {}),
      },
    })
    await invalidateSingleTypePublication(tenantId, singleType.slug)

    logAudit({
      userId: session.user.id,
      tenantId,
      action: "single_type.unpublish",
      entity: "SingleType",
      entityId: singleType.id,
      data: { slug: singleType.slug },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/single-types`)
    revalidatePath(`/dashboard/${tenantSlug}/cms/single-types/${singleType.slug}`)
    revalidatePath(`/dashboard/${tenantSlug}/cms/single-types`)
    revalidatePath(`/dashboard/${tenantSlug}/cms`)
    return { success: true }
  } catch (error) {
    console.error("Error unpublishing tenant single type:", error)
    return { error: "Internal server error" }
  }
}

export async function discardSingleTypeDraftAction(tenantSlug: string, singleTypeId: string, locale?: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }
    if (!isStaticPageManager(access.role)) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_UPDATE)
    if (!rbac.allowed) return { error: "Forbidden" }

    const tenantId = access.tenantId
    const activeLocale = resolveSingleTypeLocale(locale)
    const tenantDb = await getTenantDb(tenantSlug)
    const singleType = await tenantDb.singleType.findFirst({
      where: {
        id: singleTypeId,
        draftTemplateId: null,
        OR: [
          { tenantId },
          { tenantId: null, tenants: { some: { tenantId, enabled: true } } },
        ],
      },
      include: { schemaFields: true },
    })
    if (!singleType) return { error: "Single type not found" }

    const assignment = await tenantDb.tenantSingleTypeAssignment.findUnique({
      where: { tenantId_singleTypeId_locale: { tenantId, singleTypeId, locale: activeLocale } },
    })
    if (!assignment || assignment.draftData == null) {
      return { error: "Tidak ada draft perubahan untuk dibuang." }
    }

    const updated = await tenantDb.tenantSingleTypeAssignment.update({
      where: { id: assignment.id },
      data: { draftData: null as any },
    })

    logAudit({
      userId: session.user.id,
      tenantId,
      action: "single_type.discard_draft",
      entity: "SingleType",
      entityId: singleType.id,
      data: { slug: singleType.slug },
    })

    revalidatePath(`/dashboard/${tenantSlug}/cms/single-types/${singleType.slug}`)
    revalidatePath(`/dashboard/${tenantSlug}/cms/single-types`)

    const schemaFields = parseSchemaFieldOptions(singleType.schemaFields)
    return {
      success: true,
      data: redactPasswordFields(readSingleTypeAssignment(updated, true).data, schemaFields),
      publishedAt: updated.publishedAt,
      hasPendingDraft: false,
    }
  } catch (error) {
    console.error("Error discarding single type draft:", error)
    return { error: "Internal server error" }
  }
}

export async function saveSingleTypeDataAction(
  tenantSlug: string,
  singleTypeId: string,
  data: unknown,
  publish?: boolean,
  scope?: "studio",
  locale?: string,
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }
    if (!isStaticPageManager(access.role)) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_UPDATE)
    if (!rbac.allowed) return { error: "Forbidden" }

    // saveSingleTypeDataSchema wraps {singleTypeId, data, publish}, but this
    // action receives the inner field-value record directly as `data` — so
    // we validate against its `data` sub-schema, not the whole object.
    const result = saveSingleTypeDataSchema.shape.data.safeParse(data)
    if (!result.success) return { error: result.error.issues[0]?.message ?? "Validation failed" }
    if (!result.data) return { error: "Data konten wajib diisi" }
    const shouldPublish = publish === true

    if (shouldPublish) {
      const pubRbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_PUBLISH)
      if (!pubRbac.allowed) return { error: "Forbidden" }
    }

    const tenantId = access.tenantId
    const activeLocale = resolveSingleTypeLocale(locale)
    const tenantDb = await getTenantDb(tenantSlug)
    const singleType = await tenantDb.singleType.findFirst({
      where: {
        id: singleTypeId,
        draftTemplateId: null,
        ...(scope === "studio" ? { showInCms: true } : {}),
        OR: [
          { tenantId: tenantId },
          { tenantId: null, tenants: { some: { tenantId: tenantId, enabled: true } } }
        ]
      },
      include: { schemaFields: true }
    })

    if (!singleType) return { error: "Single type not found" }

    const schemaFields = parseSchemaFieldOptions(singleType.schemaFields)
    const existingAssignment = await tenantDb.tenantSingleTypeAssignment.findUnique({
      where: { tenantId_singleTypeId_locale: { tenantId, singleTypeId, locale: activeLocale } },
    })
    const existingData = existingAssignment ? readSingleTypeAssignment(existingAssignment, true).data : {}

    // In studio scope, preserve hidden fields (`showInCms === false`) so studio
    // edits can't accidentally wipe technical fields managed by developers.
    const mergedIncoming: Record<string, unknown> = { ...(result.data as Record<string, unknown>) }
    if (scope === "studio") {
      for (const f of schemaFields) {
        if (!f.showInCms && f.slug in existingData) {
          mergedIncoming[f.slug] = existingData[f.slug]
        }
      }
    }

    const fieldsForValidation = scope === "studio"
      ? schemaFields.map((field) => field.showInCms ? field : { ...field, required: false })
      : schemaFields
    const schemaValidation = await validateContentEntry(fieldsForValidation, mergedIncoming, {
      enforceRequired: shouldPublish,
    })
    if (!schemaValidation.success) {
      return { error: "Validasi gagal", details: schemaValidation.errors }
    }

    const slugProcessed = await processAutoSlugs(
      tenantId,
      singleTypeId,
      schemaFields,
      mergedIncoming,
      undefined,
      "single",
      tenantDb,
    )
    const processedData = await hashPasswordFieldsRecursive(slugProcessed, existingData, schemaFields)
    const content = singleTypeContentWrite(processedData, shouldPublish)
    const assignment = await tenantDb.tenantSingleTypeAssignment.upsert({
      where: { tenantId_singleTypeId_locale: { tenantId, singleTypeId, locale: activeLocale } },
      create: { tenantId, singleTypeId, locale: activeLocale, ...content },
      update: content,
    })

    if (shouldPublish) await invalidateSingleTypePublication(tenantId, singleType.slug)

    logAudit({
      userId: session.user.id,
      tenantId,
      action: shouldPublish ? "single_type.publish" : "single_type.save_draft",
      entity: "SingleType",
      entityId: singleType.id,
      data: { slug: singleType.slug, published: shouldPublish },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/single-types`)
    revalidatePath(`/dashboard/${tenantSlug}/cms/single-types/${singleType.slug}`)
    revalidatePath(`/dashboard/${tenantSlug}/cms/single-types`)
    revalidatePath(`/dashboard/${tenantSlug}/cms`)
    
    return {
      singleType: {
        ...singleType,
        data: redactPasswordFields(readSingleTypeAssignment(assignment, true).data, schemaFields),
        publishedAt: assignment.publishedAt,
        hasPendingDraft: assignment.draftData != null,
      }
    }
  } catch (error) {
    console.error("Error updating tenant single type data:", error)
    return { error: "Internal server error" }
  }
}
