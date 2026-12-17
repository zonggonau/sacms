import type { createMcpHandler } from "mcp-handler"

type McpServer = Parameters<Parameters<typeof createMcpHandler>[0]>[0]
import { z } from "zod"
import { db } from "@/lib/database"
import { registerDeveloperTools } from "@/lib/mcp/developer-tools"
import { findSchemaDemoWorkspace } from "@/lib/infrastructure/demo-tenant"
import type { TypeSchema } from "@/lib/typescript-types"
import { authContext } from "./context"

export function registerGlobalDeveloperTools(server: McpServer) {
  registerDeveloperTools(server, {
    selector: { schemaTemplateId: z.string().min(1).describe("Schema Template id or slug") },
    load: async (input) => {
      if (!authContext.getStore()) return { error: "Tidak terautentikasi." }
      const id = String(input.schemaTemplateId)
      const template = await db.schemaTemplate.findFirst({ where: { OR: [{ id }, { slug: id }] }, select: { id: true, schema: true, demoTenantId: true } })
      if (!template) return { error: `Schema Template '${id}' tidak ditemukan.` }
      const demo = await findSchemaDemoWorkspace(db, template)
      return { tenantSlug: demo?.slug ?? "workspace-slug", schema: (template.schema ?? {}) as unknown as TypeSchema }
    },
  })
}
