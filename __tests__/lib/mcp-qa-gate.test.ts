import { describe, expect, it, beforeEach, vi } from "vitest"

vi.mock("@/lib/redis", () => ({ getRedis: () => null }))

import {
  claimAgentTask,
  clearInMemoryAgentTeamStore,
  startAgentTeamSession,
  submitAgentHandoff,
} from "@/lib/mcp/agent-team/orchestrator"
import { checkQaGate, fingerprintFiles } from "@/lib/mcp/agent-team/qa-gate"
import { HANDOFF_EXAMPLES, validateRoleHandoff } from "@/lib/mcp/agent-team/contracts"
import { AGENT_TEAM_ROLES, type AgentTeamRole } from "@/lib/mcp/agent-team/types"

const files = [
  { path: "package.json", content: "{}" },
  { path: "app/page.tsx", content: "export default 1" },
]
const template = { id: "tpl1", slug: "kedai-mie", createdAt: new Date(Date.now() + 1000), files }
const ns = "token1"

async function runUntilQa() {
  await startAgentTeamSession({ scope: "global", namespaceKey: ns, goal: "kedai mie", targetSlug: "kedai-mie" })
  for (const role of ["pm", "architect", "designer", "content", "backend", "frontend"] as AgentTeamRole[]) {
    await claimAgentTask({ scope: "global", namespaceKey: ns, role })
    const r = await submitAgentHandoff({ scope: "global", namespaceKey: ns, role, payload: HANDOFF_EXAMPLES[role] })
    expect(r.ok).toBe(true)
  }
}

async function passQa() {
  await claimAgentTask({ scope: "global", namespaceKey: ns, role: "qa" })
  await submitAgentHandoff({
    scope: "global",
    namespaceKey: ns,
    role: "qa",
    payload: HANDOFF_EXAMPLES.qa,
    qaFingerprint: fingerprintFiles(files),
  })
}

describe("QA release gate", () => {
  beforeEach(() => clearInMemoryAgentTeamStore())

  it("does nothing without a team session", async () => {
    expect(await checkQaGate(ns, template)).toBeNull()
  })

  it("blocks release while QA has not passed", async () => {
    await runUntilQa()
    expect(await checkQaGate(ns, template)).toContain("QA belum lulus")
  })

  it("leaves other templates alone", async () => {
    await runUntilQa()
    expect(await checkQaGate(ns, { ...template, id: "x", slug: "other" })).toBeNull()
  })

  it("allows exactly the files QA passed, in any order, and blocks changed files", async () => {
    await runUntilQa()
    await passQa()
    expect(await checkQaGate(ns, template)).toBeNull()
    expect(await checkQaGate(ns, { ...template, files: [...files].reverse() })).toBeNull()
    const changed = [files[0], { path: "app/page.tsx", content: "export default 2" }]
    expect(await checkQaGate(ns, { ...template, files: changed })).toContain("berubah setelah QA")
  })
})

describe("handoff contracts", () => {
  it("has a valid example for every role", () => {
    for (const role of AGENT_TEAM_ROLES) {
      expect(validateRoleHandoff(role, HANDOFF_EXAMPLES[role])).toMatchObject({ ok: true })
    }
  })

  it("never records claims the agent did not send", () => {
    const content = validateRoleHandoff("content", { entriesSeeded: 1 })
    expect(content).toMatchObject({ ok: true, data: { siteSettingsUpdated: false, seoChecked: false } })
    expect(validateRoleHandoff("qa", { status: "PASS", visualClean: true }).ok).toBe(false)
  })

  it("keeps backlog and schemaTemplateId, and rejects unknown fields by name", () => {
    expect(validateRoleHandoff("pm", HANDOFF_EXAMPLES.pm)).toMatchObject({ data: { backlog: ["Halaman menu"] } })
    expect(validateRoleHandoff("architect", { schemaTemplateId: "s1" })).toMatchObject({ data: { schemaTemplateId: "s1" } })
    const bad = validateRoleHandoff("backend", { endpoints: ["/a"] })
    expect(bad.ok).toBe(false)
    expect(bad.ok ? "" : bad.error).toContain("endpoints")
  })
})

describe("preview image check", () => {
  it("decodes HTML-escaped ampersands before fetching the image", async () => {
    const source = (await import("node:fs")).readFileSync("src/lib/infrastructure/mcp-preview.ts", "utf8")
    expect(source).toContain("imgSrcs.push(sm[1].replace(/&(amp|#38|#x26);/gi,'&'))")
  })
})
