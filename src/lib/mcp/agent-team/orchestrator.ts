import crypto from "crypto"
import { getRedis } from "@/lib/redis"
import { HANDOFF_EXAMPLES, validateRoleHandoff, type QaHandoff } from "./contracts"
import { AGENT_ROLE_DEFINITIONS, MAX_QA_ITERATIONS } from "./roles"
import {
  AGENT_TEAM_ROLES,
  type AgentTaskState,
  type AgentTeamRole,
  type AgentTeamScope,
  type AgentTeamSession,
  type ExecutionStyle,
} from "./types"

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60 // 7 days

// In-memory fallback for local dev/test when Upstash Redis is not configured
const memorySessions = new Map<string, AgentTeamSession>()
const memoryLatestIndex = new Map<string, string>()

// Per-namespace in-process promise queue serializing concurrent read-modify-write
// updates from parallel subagents so handoffs never clobber each other.
const namespaceLocks = new Map<string, Promise<unknown>>()

async function withNamespaceLock<T>(scope: AgentTeamScope, namespaceKey: string, fn: () => Promise<T>): Promise<T> {
  const lockKey = `${scope}:${namespaceKey}`
  const prev = namespaceLocks.get(lockKey) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(fn)
  const tracked = next.finally(() => {
    if (namespaceLocks.get(lockKey) === tracked) {
      namespaceLocks.delete(lockKey)
    }
  })
  namespaceLocks.set(lockKey, tracked)
  return next
}

export function clearInMemoryAgentTeamStore(): void {
  memorySessions.clear()
  memoryLatestIndex.clear()
  namespaceLocks.clear()
}

function sessionStorageKey(scope: AgentTeamScope, namespaceKey: string, sessionId: string): string {
  return `mcp:agent-team:${scope}:${namespaceKey}:session:${sessionId}`
}

function latestIndexKey(scope: AgentTeamScope, namespaceKey: string): string {
  return `mcp:agent-team:${scope}:${namespaceKey}:latest`
}

async function saveSession(session: AgentTeamSession): Promise<void> {
  const key = sessionStorageKey(session.scope, session.namespaceKey, session.id)
  const latestKey = latestIndexKey(session.scope, session.namespaceKey)
  const redis = getRedis()
  if (redis) {
    try {
      await Promise.all([
        redis.set(key, JSON.stringify(session), { ex: SESSION_TTL_SECONDS }),
        redis.set(latestKey, session.id, { ex: SESSION_TTL_SECONDS }),
      ])
      return
    } catch (err) {
      console.error("[agent-team] Redis write error, falling back to memory:", err)
    }
  }
  memorySessions.set(key, structuredClone(session))
  memoryLatestIndex.set(latestKey, session.id)
}

async function loadSession(
  scope: AgentTeamScope,
  namespaceKey: string,
  sessionId?: string,
): Promise<AgentTeamSession | null> {
  const redis = getRedis()
  let resolvedId = sessionId?.trim() || null

  if (!resolvedId) {
    const latestKey = latestIndexKey(scope, namespaceKey)
    if (redis) {
      try {
        const val = await redis.get<string>(latestKey)
        if (typeof val === "string" && val.trim()) resolvedId = val.trim()
      } catch (err) {
        console.error("[agent-team] Redis latest lookup error:", err)
      }
    }
    if (!resolvedId) {
      resolvedId = memoryLatestIndex.get(latestKey) ?? null
    }
  }

  if (!resolvedId) return null

  const key = sessionStorageKey(scope, namespaceKey, resolvedId)
  if (redis) {
    try {
      const raw = await redis.get<string | AgentTeamSession>(key)
      if (raw) {
        return typeof raw === "string" ? (JSON.parse(raw) as AgentTeamSession) : raw
      }
    } catch (err) {
      console.error("[agent-team] Redis read error:", err)
    }
  }
  const mem = memorySessions.get(key)
  return mem ? structuredClone(mem) : null
}

function createInitialTasks(): Record<AgentTeamRole, AgentTaskState> {
  const tasks = {} as Record<AgentTeamRole, AgentTaskState>
  for (const role of AGENT_TEAM_ROLES) {
    const def = AGENT_ROLE_DEFINITIONS[role]
    tasks[role] = {
      role,
      status: def.dependsOn.length === 0 ? "ready" : "pending",
      dependsOn: [...def.dependsOn],
      claimedBy: null,
      claimedAt: null,
      completedAt: null,
      attempts: 0,
      feedback: [],
      handoff: null,
    }
  }
  return tasks
}

function isQaPassed(session: AgentTeamSession): boolean {
  const qaTask = session.tasks.qa
  if (qaTask.status !== "completed" || !qaTask.handoff) return false
  return qaTask.handoff.status === "PASS" && qaTask.handoff.visualClean === true
}

function recomputeReadyTasks(session: AgentTeamSession): void {
  if (session.status !== "active") return
  for (const role of AGENT_TEAM_ROLES) {
    const task = session.tasks[role]
    if (task.status !== "pending") continue
    const depsDone = task.dependsOn.every((dep) => session.tasks[dep].status === "completed")
    if (!depsDone) continue
    if (role === "devops" && !isQaPassed(session)) continue
    task.status = "ready"
  }
}

export function getReadyRoles(session: AgentTeamSession): AgentTeamRole[] {
  return AGENT_TEAM_ROLES.filter((role) => session.tasks[role].status === "ready")
}

export function buildNextActionSummary(session: AgentTeamSession) {
  const readyRoles = getReadyRoles(session)
  const inProgressRoles = AGENT_TEAM_ROLES.filter((r) => session.tasks[r].status === "in_progress")
  const completedRoles = AGENT_TEAM_ROLES.filter((r) => session.tasks[r].status === "completed")
  return {
    sessionId: session.id,
    scope: session.scope,
    status: session.status,
    executionStyle: session.executionStyle,
    qaIterations: session.qaIterations,
    maxQaIterations: session.maxQaIterations,
    readyRoles,
    inProgressRoles,
    completedRoles,
    recommendedNextRole: readyRoles[0] ?? null,
    canRunInParallel: session.executionStyle === "parallel_subagents" && readyRoles.length > 1,
  }
}

export async function startAgentTeamSession(params: {
  scope: AgentTeamScope
  namespaceKey: string
  goal: string
  mode?: "create" | "update"
  executionStyle?: ExecutionStyle
  targetSlug?: string | null
  createdBy?: string | null
}): Promise<AgentTeamSession> {
  const now = new Date().toISOString()
  const session: AgentTeamSession = {
    id: `team_${crypto.randomBytes(6).toString("hex")}`,
    scope: params.scope,
    namespaceKey: params.namespaceKey,
    goal: params.goal.trim(),
    mode: params.mode ?? "create",
    executionStyle: params.executionStyle ?? "parallel_subagents",
    targetSlug: params.targetSlug?.trim() || null,
    status: "active",
    qaIterations: 0,
    maxQaIterations: MAX_QA_ITERATIONS,
    createdBy: params.createdBy ?? null,
    createdAt: now,
    updatedAt: now,
    tasks: createInitialTasks(),
  }
  await saveSession(session)
  return session
}

export async function getAgentTeamSession(
  scope: AgentTeamScope,
  namespaceKey: string,
  sessionId?: string,
): Promise<AgentTeamSession | null> {
  return loadSession(scope, namespaceKey, sessionId)
}

export async function claimAgentTask(params: {
  scope: AgentTeamScope
  namespaceKey: string
  sessionId?: string
  role: AgentTeamRole
  agentId?: string
}): Promise<
  | {
      ok: true
      session: AgentTeamSession
      task: AgentTaskState
      roleGuide: {
        title: string
        roadmapRef: string
        instructions: string
        recommendedTools: string[]
        upstreamHandoffs: Partial<Record<AgentTeamRole, Record<string, unknown>>>
        handoffExample: Record<string, unknown>
      }
    }
  | { ok: false; code: "not_found" | "blocked" | "invalid_state"; error: string }
> {
  return withNamespaceLock(params.scope, params.namespaceKey, async () => {
  const session = await loadSession(params.scope, params.namespaceKey, params.sessionId)
  if (!session) {
    return {
      ok: false,
      code: "not_found",
      error: "Agent team session tidak ditemukan. Jalankan `start_agent_team_session` terlebih dahulu.",
    }
  }
  if (session.status !== "active") {
    return {
      ok: false,
      code: "invalid_state",
      error: `Sesi berstatus "${session.status}" dan tidak dapat menerima claim baru.`,
    }
  }

  const task = session.tasks[params.role]
  if (params.role === "devops" && !isQaPassed(session)) {
    return {
      ok: false,
      code: "blocked",
      error:
        "DevOps Agent diblokir oleh QA Gate: role `qa` wajib menyelesaikan handoff dengan `status: \"PASS\"` dan `visualClean: true` terlebih dahulu.",
    }
  }

  const unfinishedDeps = task.dependsOn.filter((dep) => session.tasks[dep].status !== "completed")
  if (unfinishedDeps.length > 0) {
    return {
      ok: false,
      code: "blocked",
      error: `Role "${params.role}" belum siap. Tunggu role berikut selesai: ${unfinishedDeps.join(", ")}.`,
    }
  }

  if (task.status === "completed") {
    return {
      ok: false,
      code: "invalid_state",
      error: `Role "${params.role}" sudah selesai. Gunakan \`reset_or_abort_agent_team\` jika ingin mengulang dari role ini.`,
    }
  }

  const now = new Date().toISOString()
  task.status = "in_progress"
  task.claimedBy = params.agentId?.trim() || `agent:${params.role}`
  task.claimedAt = now
  task.attempts += 1
  session.updatedAt = now

  await saveSession(session)

  const def = AGENT_ROLE_DEFINITIONS[params.role]
  const upstreamHandoffs: Partial<Record<AgentTeamRole, Record<string, unknown>>> = {}
  for (const dep of AGENT_TEAM_ROLES) {
    if (session.tasks[dep].handoff) {
      upstreamHandoffs[dep] = session.tasks[dep].handoff!
    }
  }

  return {
    ok: true,
    session,
    task,
    roleGuide: {
      title: def.title,
      roadmapRef: def.roadmapRef,
      instructions: def.instructions[params.scope],
      recommendedTools: def.recommendedTools[params.scope],
      upstreamHandoffs,
      handoffExample: HANDOFF_EXAMPLES[params.role],
    },
  }
  })
}

export async function submitAgentHandoff(params: {
  scope: AgentTeamScope
  namespaceKey: string
  sessionId?: string
  role: AgentTeamRole
  payload: unknown
  qaFingerprint?: string | null
}): Promise<
  | {
      ok: true
      session: AgentTeamSession
      qaEscalated?: boolean
      reopenedRoles?: AgentTeamRole[]
    }
  | { ok: false; code: "not_found" | "validation" | "invalid_state"; error: string }
> {
  return withNamespaceLock(params.scope, params.namespaceKey, async () => {
  const session = await loadSession(params.scope, params.namespaceKey, params.sessionId)
  if (!session) {
    return {
      ok: false,
      code: "not_found",
      error: "Agent team session tidak ditemukan.",
    }
  }
  if (session.status !== "active") {
    return {
      ok: false,
      code: "invalid_state",
      error: `Sesi berstatus "${session.status}" dan tidak dapat menerima handoff baru.`,
    }
  }

  const task = session.tasks[params.role]
  if (task.status !== "in_progress" && task.status !== "ready") {
    return {
      ok: false,
      code: "invalid_state",
      error: `Role "${params.role}" berstatus "${task.status}" — claim atau buka dependensinya terlebih dahulu.`,
    }
  }

  const validation = validateRoleHandoff(params.role, params.payload)
  if (!validation.ok) {
    return { ok: false, code: "validation", error: validation.error }
  }

  const now = new Date().toISOString()
  session.updatedAt = now

  // Special QA feedback loop & anti-infinite-loop guard
  if (params.role === "qa") {
    const qaData = validation.data as unknown as QaHandoff
    task.handoff = validation.data

    if (qaData.status === "FAIL") {
      session.qaIterations += 1
      if (session.qaIterations >= session.maxQaIterations) {
        task.status = "failed"
        session.status = "needs_human_review"
        await saveSession(session)
        return { ok: true, session, qaEscalated: true, reopenedRoles: [] }
      }

      const targets = Array.from(new Set(qaData.issues.map((i) => i.targetRole)))
      const reopenedRoles: AgentTeamRole[] = []
      const toReset = new Set<AgentTeamRole>(targets)

      // Propagate reset transitively to all downstream dependents so DAG ordering
      // is strictly preserved (e.g. reopening architect + frontend keeps frontend
      // pending until architect/backend complete first).
      let expanded = true
      while (expanded) {
        expanded = false
        for (const role of AGENT_TEAM_ROLES) {
          if (toReset.has(role)) continue
          if (session.tasks[role].dependsOn.some((dep) => toReset.has(dep))) {
            toReset.add(role)
            expanded = true
          }
        }
      }

      for (const target of targets) {
        const targetTask = session.tasks[target]
        targetTask.feedback.push(
          ...qaData.issues
            .filter((i) => i.targetRole === target)
            .map((i) => `[QA Iterasi ${session.qaIterations} - ${i.severity.toUpperCase()}] ${i.summary}`),
        )
        reopenedRoles.push(target)
      }

      for (const role of toReset) {
        const t = session.tasks[role]
        t.status = "pending"
        t.completedAt = null
      }

      task.status = "pending"
      task.completedAt = null
      recomputeReadyTasks(session)
      await saveSession(session)
      return { ok: true, session, qaEscalated: false, reopenedRoles }
    }
  }

  if (params.role === "qa") session.qaFingerprint = params.qaFingerprint ?? null
  task.handoff = validation.data
  task.status = "completed"
  task.completedAt = now

  if (params.role === "devops") {
    session.status = "completed"
  } else {
    recomputeReadyTasks(session)
  }

  await saveSession(session)
  return { ok: true, session }
  })
}

export async function resetOrAbortAgentTeam(params: {
  scope: AgentTeamScope
  namespaceKey: string
  sessionId?: string
  action: "abort" | "reset_from_role"
  fromRole?: AgentTeamRole
}): Promise<{ ok: true; session: AgentTeamSession } | { ok: false; error: string }> {
  return withNamespaceLock(params.scope, params.namespaceKey, async () => {
  const session = await loadSession(params.scope, params.namespaceKey, params.sessionId)
  if (!session) {
    return { ok: false, error: "Agent team session tidak ditemukan." }
  }

  const now = new Date().toISOString()
  session.updatedAt = now

  if (params.action === "abort") {
    session.status = "aborted"
    await saveSession(session)
    return { ok: true, session }
  }

  const startRole = params.fromRole ?? "frontend"
  const startIndex = AGENT_TEAM_ROLES.indexOf(startRole)
  session.status = "active"
  if (startIndex <= AGENT_TEAM_ROLES.indexOf("qa")) {
    session.qaIterations = 0
  }

  for (let i = startIndex; i < AGENT_TEAM_ROLES.length; i++) {
    const role = AGENT_TEAM_ROLES[i]
    const task = session.tasks[role]
    task.status = "pending"
    task.claimedBy = null
    task.claimedAt = null
    task.completedAt = null
    task.handoff = null
  }
  recomputeReadyTasks(session)
  await saveSession(session)
  return { ok: true, session }
  })
}
