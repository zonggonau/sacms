// registerProjectStatusTools — Global MCP read tool that reports where a Website Template stands.
import { z } from "zod"
import { McpServer, authContext, UNAUTHORIZED } from "./context"
import { deriveGlobalProjectStatus, projectStatusOutputSchema } from "@/lib/project-status"
import { loadGlobalProjectFacts } from "@/lib/project-status-facts"

export function registerProjectStatusTools(server: McpServer) {
    server.registerTool(
      "get_project_status",
      {
        title: "Get Website Template Status",
        description: "Read-only progress report for one Website Template, by id or slug: each phase (brief, schema, frontend, preview, demo_deploy, publish) as done, in_progress, pending or blocked with the evidence behind it; the blockers, each with a code and a fix; and `next`, the tool to call now with its arguments. Call it after each step to see what is left. Pass the template's id or slug as websiteTemplateId.",
        inputSchema: {
          websiteTemplateId: z.string().min(1).describe("Website Template id or slug."),
        },
        outputSchema: projectStatusOutputSchema,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async ({ websiteTemplateId }) => {
        const auth = authContext.getStore()
        if (!auth) return UNAUTHORIZED

        const status = deriveGlobalProjectStatus(await loadGlobalProjectFacts(websiteTemplateId), websiteTemplateId)
        return {
          content: [{ type: "text" as const, text: JSON.stringify(status, null, 2) }],
          structuredContent: status,
        }
      },
    )
}
