// Central scope enforcement (and optional profile filter) for the workspace MCP server.
// Every tool registration goes through withWorkspaceScopeGate, which checks the token's scope
// from WORKSPACE_TOOL_SCOPES before the handler runs. A tool with no entry fails at registration,
// so a new tool cannot ship ungated.
import { authContext, hasScope, permissionDenied, type AuthContext, type McpServer } from "./context"
import { WORKSPACE_TOOL_SCOPES } from "./tool-scopes"
import { isToolInProfile, type WorkspaceMcpProfile } from "./tool-profiles"
import { attachWorkflowEnvelope } from "@/lib/mcp/workflow-orchestrator"

type ToolHandler = (...args: unknown[]) => unknown
type RegisterTool = (name: string, config: unknown, handler: ToolHandler) => unknown

export function withWorkspaceScopeGate(server: McpServer, profile: WorkspaceMcpProfile = "full"): McpServer {
  const registerTool = (server.registerTool as unknown as RegisterTool).bind(server)
  return new Proxy(server, {
    get(target, prop) {
      if (prop !== "registerTool") return Reflect.get(target, prop, target)
      return (name: string, config: unknown, handler: ToolHandler) => {
        const scope = WORKSPACE_TOOL_SCOPES[name]
        if (!scope) throw new Error(`Workspace MCP tool "${name}" has no entry in WORKSPACE_TOOL_SCOPES`)
        if (!isToolInProfile(name, profile)) return undefined
        return registerTool(name, config, async (...args: unknown[]) => {
          // With no auth in the store, the handler's own UNAUTHORIZED check answers.
          const auth = authContext.getStore()
          if (auth && !hasScope(auth, scope)) return permissionDenied(scope)
          const result = await handler(...args)
          return attachWorkflowEnvelope(result, "workspace", name)
        })
      }
    },
  })
}

/** The tools this connection can actually call: in its profile and in its token's scopes. */
export function activeTools(auth: AuthContext): (tool: string) => boolean {
  return (tool) => isToolInProfile(tool, auth.profile ?? "full") && hasScope(auth, WORKSPACE_TOOL_SCOPES[tool])
}
