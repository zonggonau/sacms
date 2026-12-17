import { z } from "zod"
import { logAudit } from "@/lib/audit-log"
import {
  buildNextActionSummary,
  claimAgentTask,
  getAgentTeamSession,
  resetOrAbortAgentTeam,
  startAgentTeamSession,
  submitAgentHandoff,
} from "./orchestrator"
import { buildAgentTeamOverviewMarkdown } from "./roles"
import { AGENT_TEAM_ROLES, type AgentTeamRole, type AgentTeamScope, type AgentTeamSession } from "./types"

export interface AgentTeamAuthContext {
  namespaceKey: string
  userId?: string | null
  tenantId?: string | null
  canRead: boolean
  canWrite: boolean
}

type ToolResult = {
  content: Array<{ type: "text"; text: string }>
  isError?: boolean
}

function jsonText(data: unknown, isError = false): ToolResult {
  return {
    ...(isError ? { isError: true } : {}),
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  }
}

const RoleEnum = z.enum(AGENT_TEAM_ROLES)

export function registerAgentTeamTools(
  server: any,
  scope: AgentTeamScope,
  getAuth: () => AgentTeamAuthContext | undefined,
  options?: {
    registerPromptAndResource?: boolean
    /** Hash of the files QA is signing off, stored with a QA PASS. */
    qaFingerprint?: (session: AgentTeamSession) => Promise<string | null>
  },
) {
  server.registerTool(
    "start_agent_team_session",
    {
      title: "Start Multi-AI Agent Team Session",
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      description:
        "Initialize an 8-role Multi-AI Agent Team session (PM, Architect, Designer, Content & SEO, Backend/CMS Integration, Frontend, QA & Security, DevOps) with DAG phase gates and structured handoffs.",
      inputSchema: {
        goal: z.string().min(3).max(2000).describe("User prompt / system goal to build or upgrade."),
        mode: z.enum(["create", "update"]).default("create").describe("Whether building from scratch or updating an existing site/template."),
        executionStyle: z
          .enum(["parallel_subagents", "sequential_single_agent"])
          .default("parallel_subagents")
          .describe("Use parallel_subagents in multi-agent IDEs (Claude Code/Antigravity/Cursor), or sequential_single_agent in single-chat clients."),
        targetSlug: z.string().max(120).optional().describe("Optional template or workspace target slug."),
      },
    },
    async ({
      goal,
      mode,
      executionStyle,
      targetSlug,
    }: {
      goal: string
      mode: "create" | "update"
      executionStyle: "parallel_subagents" | "sequential_single_agent"
      targetSlug?: string
    }) => {
      const auth = getAuth()
      if (!auth) return jsonText({ error: "Unauthorized" }, true)
      if (!auth.canWrite) return jsonText({ error: "Write scope required to start an agent team session." }, true)

      const session = await startAgentTeamSession({
        scope,
        namespaceKey: auth.namespaceKey,
        goal,
        mode,
        executionStyle,
        targetSlug,
        createdBy: auth.userId ?? null,
      })

      logAudit({
        userId: auth.userId ?? undefined,
        tenantId: auth.tenantId ?? undefined,
        action: "mcp.agent_team_started",
        entity: "AgentTeamSession",
        entityId: session.id,
        data: { scope, mode, executionStyle, targetSlug: targetSlug ?? null },
      })

      return jsonText({
        ok: true,
        summary: buildNextActionSummary(session),
        nextInstruction:
          "Call `claim_agent_task` with role=\"pm\" to break down the brief into a validated backlog, then follow `readyRoles` in order.",
        session,
      })
    },
  )

  server.registerTool(
    "get_agent_team_status",
    {
      title: "Get Multi-AI Agent Team Status",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      description:
        "Inspect the current Multi-AI Agent Team session state, ready roles, QA iteration count, and completed handoff artifacts.",
      inputSchema: {
        sessionId: z.string().max(80).optional().describe("Optional sessionId; omits to load the latest session."),
      },
    },
    async ({ sessionId }: { sessionId?: string }) => {
      const auth = getAuth()
      if (!auth) return jsonText({ error: "Unauthorized" }, true)
      if (!auth.canRead) return jsonText({ error: "Read scope required." }, true)

      const session = await getAgentTeamSession(scope, auth.namespaceKey, sessionId)
      if (!session) {
        return jsonText({
          error: "No active agent team session found. Call `start_agent_team_session` first.",
        }, true)
      }

      return jsonText({
        summary: buildNextActionSummary(session),
        session,
      })
    },
  )

  server.registerTool(
    "claim_agent_task",
    {
      title: "Claim Role Task in Agent Team",
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      description:
        "Claim one of the 8 roadmap.sh agent roles (pm, architect, designer, content, backend, frontend, qa, devops). Enforces DAG dependencies and the hard QA-to-DevOps gate.",
      inputSchema: {
        role: RoleEnum.describe("Role to claim."),
        sessionId: z.string().max(80).optional().describe("Optional sessionId; omits to use the latest session."),
        agentId: z.string().max(120).optional().describe("Optional identifier for the worker claiming this role."),
      },
    },
    async ({
      role,
      sessionId,
      agentId,
    }: {
      role: AgentTeamRole
      sessionId?: string
      agentId?: string
    }) => {
      const auth = getAuth()
      if (!auth) return jsonText({ error: "Unauthorized" }, true)
      if (!auth.canWrite) return jsonText({ error: "Write scope required to claim a role task." }, true)

      const result = await claimAgentTask({
        scope,
        namespaceKey: auth.namespaceKey,
        sessionId,
        role,
        agentId,
      })
      if (!result.ok) {
        return jsonText({ error: result.error, code: result.code }, true)
      }

      return jsonText({
        ok: true,
        summary: buildNextActionSummary(result.session),
        task: result.task,
        roleGuide: result.roleGuide,
      })
    },
  )

  server.registerTool(
    "submit_agent_handoff",
    {
      title: "Submit Validated Role Handoff",
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      description:
        "Submit the structured handoff artifact for a claimed role. Validates via Zod, unlocks downstream phases, and manages the QA FAIL -> Fix loop (max 3 iterations).",
      inputSchema: {
        role: RoleEnum.describe("Role submitting its handoff."),
        handoff: z.record(z.string(), z.unknown()).describe("Structured JSON handoff matching the role contract."),
        sessionId: z.string().max(80).optional().describe("Optional sessionId; omits to use the latest session."),
      },
    },
    async ({
      role,
      handoff,
      sessionId,
    }: {
      role: AgentTeamRole
      handoff: Record<string, unknown>
      sessionId?: string
    }) => {
      const auth = getAuth()
      if (!auth) return jsonText({ error: "Unauthorized" }, true)
      if (!auth.canWrite) return jsonText({ error: "Write scope required to submit handoffs." }, true)

      let qaFingerprint: string | null = null
      if (role === "qa" && options?.qaFingerprint) {
        const current = await getAgentTeamSession(scope, auth.namespaceKey, sessionId)
        if (current) qaFingerprint = await options.qaFingerprint(current)
      }

      const result = await submitAgentHandoff({
        qaFingerprint,
        scope,
        namespaceKey: auth.namespaceKey,
        sessionId,
        role,
        payload: handoff,
      })
      if (!result.ok) {
        return jsonText({ error: result.error, code: result.code }, true)
      }

      if (role === "qa" || role === "devops") {
        logAudit({
          userId: auth.userId ?? undefined,
          tenantId: auth.tenantId ?? undefined,
          action: role === "qa" ? "mcp.agent_team_qa_handoff" : "mcp.agent_team_devops_release",
          entity: "AgentTeamSession",
          entityId: result.session.id,
          data: {
            scope,
            role,
            sessionStatus: result.session.status,
            qaIterations: result.session.qaIterations,
            qaEscalated: result.qaEscalated ?? false,
            reopenedRoles: result.reopenedRoles ?? [],
          },
        })
      }

      return jsonText({
        ok: true,
        summary: buildNextActionSummary(result.session),
        qaEscalated: result.qaEscalated ?? false,
        reopenedRoles: result.reopenedRoles ?? [],
      })
    },
  )

  server.registerTool(
    "reset_or_abort_agent_team",
    {
      title: "Reset or Abort Agent Team Session",
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      description: "Abort the current Multi-AI Agent Team session or rewind from a specific role to re-run downstream phases.",
      inputSchema: {
        action: z.enum(["abort", "reset_from_role"]),
        fromRole: RoleEnum.optional().describe("Role to reset from when action=reset_from_role (default: frontend)."),
        sessionId: z.string().max(80).optional().describe("Optional sessionId; omits to use the latest session."),
      },
    },
    async ({
      action,
      fromRole,
      sessionId,
    }: {
      action: "abort" | "reset_from_role"
      fromRole?: AgentTeamRole
      sessionId?: string
    }) => {
      const auth = getAuth()
      if (!auth) return jsonText({ error: "Unauthorized" }, true)
      if (!auth.canWrite) return jsonText({ error: "Write scope required." }, true)

      const result = await resetOrAbortAgentTeam({
        scope,
        namespaceKey: auth.namespaceKey,
        sessionId,
        action,
        fromRole,
      })
      if (!result.ok) {
        return jsonText({ error: result.error }, true)
      }

      logAudit({
        userId: auth.userId ?? undefined,
        tenantId: auth.tenantId ?? undefined,
        action: "mcp.agent_team_updated",
        entity: "AgentTeamSession",
        entityId: result.session.id,
        data: { scope, action, fromRole: fromRole ?? null },
      })

      return jsonText({
        ok: true,
        summary: buildNextActionSummary(result.session),
      })
    },
  )

  if (options?.registerPromptAndResource !== false) {
    server.registerResource(
      "agent-team-roles",
      "sacms://agent-team/roles",
      {
        title: "SaCMS Multi-AI Agent Team Roles (8 Roles)",
        description: "Complete role definitions, phase dependencies, tool profiles, and QA->DevOps gate rules for the 8-role AI Agent Team.",
        mimeType: "text/markdown",
      },
      async (uri: URL) => {
        const auth = getAuth()
        if (!auth || !auth.canRead) {
          throw new Error("Unauthorized: a valid SaCMS MCP token is required.")
        }
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "text/markdown",
              text: buildAgentTeamOverviewMarkdown(scope),
            },
          ],
        }
      },
    )

    server.registerPrompt(
      "build-with-agent-team",
      {
        title: "Bangun Sistem dengan Tim 8 AI Agent",
        description:
          "Launch the structured 8-role Multi-AI Agent Team workflow (PM -> Architect & Designer -> Content, Backend & Frontend -> QA & Security -> DevOps & Deploy).",
        argsSchema: {
          goal: z.string().describe("Deskripsi website atau sistem yang ingin dibangun."),
          mode: z.enum(["create", "update"]).optional().describe("Mode create (baru) atau update (revisi)."),
        },
      },
      async ({ goal, mode }: { goal: string; mode?: "create" | "update" }) => ({
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text:
                `Jalankan alur Tim 8 AI Agent SaCMS (${scope === "global" ? "Global MCP" : "Workspace MCP"}) untuk tujuan berikut:\n"${goal}"\n\n` +
                `1. Panggil \`start_agent_team_session\` (mode: "${mode ?? "create"}") untuk memulai sesi.\n` +
                `2. Jalankan tiap role secara berurutan/paralel sesuai \`readyRoles\` menggunakan \`claim_agent_task\` -> eksekusi tool role tersebut -> \`submit_agent_handoff\`:\n` +
                `   - Fase 1: \`pm\` -> lalu \`architect\` & \`designer\` (bisa paralel).\n` +
                `   - Fase 2: \`content\`, \`backend\`, & \`frontend\` (bisa paralel setelah kontrak skema & desain terkunci).\n` +
                `   - Fase 3: \`qa\` memverifikasi build, visualClean, kualitas, dan keamanan (jika FAIL, perbaiki role terdampak maksimal 3 iterasi).\n` +
                `   - Fase 4: \`devops\` hanya berjalan setelah \`qa\` berstatus PASS, lalu deploy dan laporkan URL aktif.\n` +
                `3. Baca resource \`sacms://agent-team/roles\` jika butuh referensi cepat role & tool profile (\`?profile=role:<role>\`).`,
            },
          },
        ],
      }),
    )
  }
}
