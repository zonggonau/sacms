import type { createMcpHandler } from "mcp-handler"

type McpServer = Parameters<Parameters<typeof createMcpHandler>[0]>[0]
import { db, getTenantDb } from "@/lib/database"
import { registerDeveloperTools } from "@/lib/mcp/developer-tools"
import type { TypeModel, TypeSchema } from "@/lib/typescript-types"
import { authContext, hasScope } from "./context"

async function workspaceSchema(tenantId: string, slug: string): Promise<TypeSchema> {
  const tenantDb = await getTenantDb(slug)
  const select = { slug: true, schemaFields: { select: { slug: true, type: true, required: true, options: true, relationSlug: true }, orderBy: { order: "asc" } } } as const
  const where = { draftTemplateId: null, OR: [{ tenantId }, { tenantId: null, tenants: { some: { tenantId, enabled: true } } }] }
  const [contentTypes, singleTypes, components] = await Promise.all([
    tenantDb.contentType.findMany({ where, select }),
    tenantDb.singleType.findMany({ where, select }),
    tenantDb.component.findMany({ where: { ...where, deletedAt: null }, select }),
  ])
  const options = (value: unknown) => {
    if (typeof value !== "string") return value
    try { return JSON.parse(value) } catch { return undefined }
  }
  const models = (rows: typeof contentTypes): TypeModel[] =>
    rows.map((row) => ({ slug: row.slug, fields: row.schemaFields.map((f) => ({ ...f, options: options(f.options) })) }))
  return { contentTypes: models(contentTypes), singleTypes: models(singleTypes), components: models(components) }
}

export function registerWorkspaceDeveloperTools(server: McpServer) {
  registerDeveloperTools(server, {
    selector: {},
    load: async () => {
      const auth = authContext.getStore()
      if (!auth || !hasScope(auth, "read")) return { error: "Token tidak punya izin read." }
      const tenant = await db.tenant.findUnique({ where: { id: auth.tenantId }, select: { slug: true } })
      if (!tenant) return { error: "Workspace tidak ditemukan." }
      return { tenantSlug: tenant.slug, schema: await workspaceSchema(auth.tenantId, tenant.slug) }
    },
  })
}
