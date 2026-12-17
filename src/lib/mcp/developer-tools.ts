import { z } from "zod"
import type { createMcpHandler } from "mcp-handler"

type McpServer = Parameters<Parameters<typeof createMcpHandler>[0]>[0]
import { resolveApiOrigin } from "@/lib/infrastructure/frontend-env"
import { frontendScaffold } from "@/lib/infrastructure/frontend-scaffold"
import { generateTypeScript, type TypeSchema } from "@/lib/typescript-types"

// Two developer aids shared by both MCP servers: types from the schema, and the
// smallest runnable starting point. Each server says whose schema it reads.

interface Source {
  selector: Record<string, z.ZodTypeAny>
  load: (input: Record<string, unknown>) => Promise<{ schema: TypeSchema; tenantSlug: string } | { error: string }>
}

export function registerDeveloperTools(server: McpServer, source: Source) {
  const fail = (message: string) => ({ content: [{ type: "text" as const, text: `❌ ${message}` }], isError: true })

  server.registerTool(
    "get_typescript_types",
    {
      title: "Get TypeScript Types",
      description: "Generate TypeScript interfaces and a SaCMSRegistry from the current schema, for `new SaCMS<SaCMSRegistry>(...)` from @sacms/sdk. Save it as a file such as sacms-types.ts and regenerate after schema changes.",
      inputSchema: source.selector,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (input: Record<string, unknown>) => {
      const loaded = await source.load(input)
      if ("error" in loaded) return fail(loaded.error)
      return { content: [{ type: "text" as const, text: generateTypeScript(loaded.schema) }] }
    },
  )

  server.registerTool(
    "get_frontend_scaffold",
    {
      title: "Get Minimal Frontend Scaffold",
      description: "The smallest runnable files that read SaCMS content: `next` uses @sacms/sdk/next, `html` is plain HTML and JavaScript with no build. Wiring only, with no components or design: add your own. For any other framework use @sacms/sdk or the public REST API.",
      inputSchema: { ...source.selector, framework: z.enum(["next", "html"]) },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (input: Record<string, unknown>) => {
      const loaded = await source.load(input)
      if ("error" in loaded) return fail(loaded.error)
      const files = frontendScaffold(input.framework as "next" | "html", resolveApiOrigin(), loaded.tenantSlug)
      return { content: [{ type: "text" as const, text: JSON.stringify({ files }, null, 2) }] }
    },
  )
}
