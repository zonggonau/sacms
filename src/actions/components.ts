"use server"

import { getServerSession } from "next-auth/next"
import { authOptions } from "@/lib/auth"
import { getTenantAccess } from "@/lib/tenant-access"
import { getTenantDb } from "@/lib/database"
import { TenantDatabaseUnavailableError } from "@/lib/tenant-database-error"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { createComponentSchema, updateComponentSchema } from "@/lib/validations"
import { revalidatePath } from "next/cache"
import { parseSchemaFieldOptions } from "./content-pipeline"
import { assertSchemaEditable } from "@/lib/schema-lock"

export async function getComponentsAction(tenantSlug: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const rbacContentType = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_TYPE_READ)
    const rbacContent = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
    if (!rbacContentType.allowed && !rbacContent.allowed) return { error: "Forbidden" }

    const tenantId = access.tenantId
    const tenantDb = await getTenantDb(tenantSlug)

    const components = await tenantDb.component.findMany({
      where: {
        // See ContentType's getContentTypesAction — same draft-template
        // tagging convention, kept out of the normal list.
        draftTemplateId: null,
        OR: [
          { tenantId: tenantId },
          {
            tenants: {
              some: {
                tenantId: tenantId,
                enabled: true
              }
            }
          },
        ]
      },
      include: {
        schemaFields: {
          orderBy: { order: 'asc' }
        },
      },
      orderBy: {
        name: 'asc',
      },
    })

    // Fetch all schema fields in this workspace (and enabled globals) to calculate usage
    const allFields = await tenantDb.schemaField.findMany({
      where: {
        OR: [
          { contentType: { tenantId: tenantId, draftTemplateId: null } },
          { singleType: { tenantId: tenantId, draftTemplateId: null } },
          { component: { tenantId: tenantId, draftTemplateId: null } },
          { contentType: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: tenantId, enabled: true } } } },
          { singleType: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: tenantId, enabled: true } } } },
          { component: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: tenantId, enabled: true } } } },
        ]
      }
    })

    const componentsWithFlag = components.map(component => {
      const formattedFields = parseSchemaFieldOptions(component.schemaFields)

      // Calculate usedByCount (supports direct component fields & repeater allowedComponents)
      const usedByCount = allFields.filter(f => {
        if (!f.options) return false;
        let opts: any = f.options;
        if (typeof opts === 'string') {
          try { opts = JSON.parse(opts); } catch { return false; }
        }
        return (
          opts.componentSlug === component.slug ||
          (Array.isArray(opts.allowedComponents) && opts.allowedComponents.includes(component.slug))
        );
      }).length;

      return {
        ...component,
        fields: formattedFields,
        isGlobal: component.tenantId === null,
        usedByCount,
      }
    })

    return { components: componentsWithFlag }
  } catch (error) {
    if (error instanceof TenantDatabaseUnavailableError) return { error: error.message }
    console.error("Error fetching components:", error)
    return { error: "Internal server error" }
  }
}

export async function getComponentBySlugAction(tenantSlug: string, slug: string) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const tenantDb = await getTenantDb(tenantSlug)

    const rbacContentType = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_TYPE_READ)
    const rbacContent = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_READ)
    if (!rbacContentType.allowed && !rbacContent.allowed) return { error: "Forbidden" }

    // No draftTemplateId:null filter — single-item lookup by slug is also
    // how the edit page reaches a template's materialized draft rows.
    const component = await tenantDb.component.findFirst({
      where: {
        slug,
        OR: [
          { tenantId: access.tenantId },
          {
            tenantId: null,
            tenants: { some: { tenantId: access.tenantId, enabled: true } }
          },
        ]
      },
      include: {
        schemaFields: {
          orderBy: { order: 'asc' },
        },
      },
    })

    if (!component) return { error: "Component not found" }

    const componentWithParsedOptions = {
      ...component,
      isGlobal: component.tenantId === null,
      fields: parseSchemaFieldOptions(component.schemaFields),
    }

    return { component: componentWithParsedOptions }
  } catch (error) {
    console.error("Error fetching component by slug:", error)
    return { error: "Internal server error" }
  }
}

export async function createComponentAction(tenantSlug: string, data: any) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return { error: "Unauthorized" }

    const access = await getTenantAccess(session, tenantSlug)
    if (!access) return { error: "Forbidden" }

    const rbac = await checkPermission(tenantSlug, PERMISSIONS.CONTENT_TYPE_CREATE)
    if (!rbac.allowed) return { error: "Forbidden" }

    const lockError = await assertSchemaEditable(access.tenantId)
    if (lockError) return lockError

    const result = createComponentSchema.safeParse(data)
    if (!result.success) return { error: result.error.issues[0]?.message ?? "Validation failed" }
    const { name, slug, description, category, fields } = result.data

    const { enforcePlanLimit } = await import("@/lib/plan-enforcement")
    const enforcement = await enforcePlanLimit(access.tenantId, "content_types", session.user.id)
    if (!enforcement.allowed) return { error: enforcement.message }

    const tenantDb = await getTenantDb(tenantSlug)

    const existingComponent = await tenantDb.component.findFirst({
      where: { 
        slug,
        tenantId: access.tenantId
      },
    })

    if (existingComponent) return { error: "A component with this slug already exists" }

    const component = await tenantDb.component.create({
      data: {
        tenantId: access.tenantId,
        name,
        slug,
        description,
        category: category || "Other",
        schemaFields: fields
          ? {
              create: fields.map((field: any, index: number) => ({
                name: field.name,
                slug: field.slug,
                type: field.type,
                required: field.required || false,
                unique: field.unique || false,
                options: field.options || {},
                jsonPath: field.jsonPath || null,
                relationSlug: field.relationSlug || null,
                order: index,
              })),
            }
          : undefined,
        tenants: {
          create: {
            tenantId: access.tenantId,
            enabled: true,
          },
        },
      },
      include: { schemaFields: true },
    })

    revalidatePath(`/dashboard/${tenantSlug}/developer/components`)
    return { component }
  } catch (error) {
    console.error("Error creating component:", error)
    return { error: "Internal server error" }
  }
}

export async function updateComponentAction(tenantSlug: string, id: string, data: any) {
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

    const result = updateComponentSchema.safeParse(data)
    if (!result.success) return { error: result.error.issues[0]?.message ?? "Validation failed" }
    const { name, slug, description, category, fields } = result.data

    // No draftTemplateId:null filter — this is how a template's materialized
    // draft rows get edited via the normal builder UI during authoring.
    const existingComponent = await tenantDb.component.findFirst({
      where: { id },
    })

    if (!existingComponent) return { error: "Component not found" }

    const isGlobal = existingComponent.tenantId === null
    const isOwnedByOther = existingComponent.tenantId !== null && existingComponent.tenantId !== access.tenantId

    if (isGlobal || isOwnedByOther) {
      return { error: "Global or cross-tenant components cannot be modified by tenant admins" }
    }

    if (slug && slug !== existingComponent.slug) {
      const slugConflict = await tenantDb.component.findFirst({
        where: { slug, tenantId: access.tenantId },
      })
      if (slugConflict) return { error: "A component with this slug already exists" }
    }

    const updatedComponent = await tenantDb.$transaction(async (tx) => {
      if (fields !== undefined) {
        await tx.schemaField.deleteMany({
          where: { componentId: id },
        })
      }

      return await tx.component.update({
        where: { id },
        data: {
          name,
          slug,
          description,
          category,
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

    revalidatePath(`/dashboard/${tenantSlug}/developer/components`)
    revalidatePath(`/dashboard/${tenantSlug}/developer/components/${updatedComponent.slug}/edit`)
    
    // Format response to match UI expectations
    const formattedFields = parseSchemaFieldOptions(updatedComponent.schemaFields)

    return { component: { ...updatedComponent, fields: formattedFields } }
  } catch (error) {
    console.error("Error updating component:", error)
    return { error: "Internal server error" }
  }
}


export async function deleteComponentAction(tenantSlug: string, id: string) {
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

    // No draftTemplateId:null filter — this is how a template's materialized
    // draft rows get edited via the normal builder UI during authoring.
    const existingComponent = await tenantDb.component.findFirst({
      where: { id },
    })

    if (!existingComponent) return { error: "Component not found" }

    const isGlobal = existingComponent.tenantId === null
    const isOwnedByOther = !isGlobal && existingComponent.tenantId !== access.tenantId

    if (isGlobal || isOwnedByOther) {
      return { error: "Global or shared components cannot be deleted by tenant admins" }
    }

    const allFields = await tenantDb.schemaField.findMany({
      where: {
        OR: [
          { contentType: { tenantId: access.tenantId, draftTemplateId: null } },
          { singleType: { tenantId: access.tenantId, draftTemplateId: null } },
          { component: { tenantId: access.tenantId, draftTemplateId: null } },
          { contentType: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } } },
          { singleType: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } } },
          { component: { tenantId: null, draftTemplateId: null, tenants: { some: { tenantId: access.tenantId, enabled: true } } } },
        ],
      },
      select: { options: true },
    })

    const usedByCount = allFields.filter(field => {
      if (!field.options) return false
      let parsedOptions: any = field.options
      if (typeof parsedOptions === "string") {
        try {
          parsedOptions = JSON.parse(parsedOptions)
        } catch {
          return false
        }
      }
      return (
        parsedOptions.componentSlug === existingComponent.slug ||
        (Array.isArray(parsedOptions.allowedComponents) &&
          parsedOptions.allowedComponents.includes(existingComponent.slug))
      )
    }).length

    if (usedByCount > 0) {
      return {
        error: `Component is still used by ${usedByCount} schema field${usedByCount === 1 ? "" : "s"} and cannot be deleted.`,
      }
    }

    await tenantDb.component.delete({ where: { id } })

    revalidatePath(`/dashboard/${tenantSlug}/developer/components`)
    return { success: true }
  } catch (error) {
    console.error("Error deleting component:", error)
    return { error: "Internal server error" }
  }
}
