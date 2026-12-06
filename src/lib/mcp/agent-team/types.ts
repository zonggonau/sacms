export const AGENT_TEAM_ROLES = [
  "pm",
  "architect",
  "designer",
  "content",
  "backend",
  "frontend",
  "qa",
  "devops",
] as const

export type AgentTeamRole = (typeof AGENT_TEAM_ROLES)[number]

export type AgentTeamScope = "global" | "workspace"

export type ExecutionStyle = "parallel_subagents" | "sequential_single_agent"

export type AgentTaskStatus =
  | "pending"
  | "ready"
  | "in_progress"
  | "completed"
  | "failed"

export type AgentSessionStatus =
  | "active"
  | "completed"
  | "needs_human_review"
  | "aborted"

export interface AgentTaskState {
  role: AgentTeamRole
  status: AgentTaskStatus
  dependsOn: AgentTeamRole[]
  claimedBy: string | null
  claimedAt: string | null
  completedAt: string | null
  attempts: number
  feedback: string[]
  handoff: Record<string, unknown> | null
}

export interface AgentTeamSession {
  id: string
  scope: AgentTeamScope
  namespaceKey: string
  goal: string
  mode: "create" | "update"
  executionStyle: ExecutionStyle
  targetSlug: string | null
  status: AgentSessionStatus
  qaIterations: number
  maxQaIterations: number
  createdBy: string | null
  createdAt: string
  updatedAt: string
  tasks: Record<AgentTeamRole, AgentTaskState>
}
