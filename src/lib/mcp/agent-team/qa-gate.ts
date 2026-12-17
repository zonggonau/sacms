// Server-side QA gate for the Global MCP. While an agent team session is working on a Website Template,
// deploy and publish are refused until QA has passed for the exact files being released.
// Without a team session nothing changes.
import crypto from "crypto"
import { getAgentTeamSession } from "./orchestrator"
import type { AgentTeamSession } from "./types"

export interface GatedTemplate {
  id: string
  slug: string
  createdAt?: Date | null
  files: unknown
}

/** Stable hash of a file bundle. Order of files does not matter. */
export function fingerprintFiles(files: unknown): string | null {
  if (!Array.isArray(files) || files.length === 0) return null
  const rows = (files as Array<{ path?: unknown; content?: unknown }>)
    .map((f) => [String(f?.path ?? ""), String(f?.content ?? "")])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex")
}

/** True when the session is about this template: named explicitly, or (when unnamed) created during it. */
export function sessionCoversTemplate(session: AgentTeamSession, template: GatedTemplate): boolean {
  const architect = session.tasks.architect.handoff
  const named = [session.targetSlug, architect?.templateSlug, architect?.websiteTemplateId].filter(
    (v): v is string => typeof v === "string" && v.length > 0,
  )
  if (named.length > 0) return named.includes(template.id) || named.includes(template.slug)
  return Boolean(template.createdAt && template.createdAt.getTime() >= Date.parse(session.createdAt))
}

export function evaluateQaGate(session: AgentTeamSession | null, template: GatedTemplate): string | null {
  if (!session || session.status === "aborted" || session.status === "completed") return null
  if (!sessionCoversTemplate(session, template)) return null

  const qa = session.tasks.qa
  if (qa.status !== "completed" || qa.handoff?.status !== "PASS" || qa.handoff?.visualClean !== true) {
    return `QA belum lulus untuk sesi ${session.id}. Selesaikan role \`qa\` dengan status PASS sebelum deploy atau publish (atau batalkan sesi dengan reset_or_abort_agent_team).`
  }
  if (session.qaFingerprint && fingerprintFiles(template.files) !== session.qaFingerprint) {
    return `File template berubah setelah QA lulus (sesi ${session.id}). Jalankan ulang QA: reset_or_abort_agent_team { action: "reset_from_role", fromRole: "qa" }.`
  }
  return null
}

export async function checkQaGate(namespaceKey: string, template: GatedTemplate): Promise<string | null> {
  return evaluateQaGate(await getAgentTeamSession("global", namespaceKey), template)
}
