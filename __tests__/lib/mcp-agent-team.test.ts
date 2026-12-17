import { describe, it, expect, beforeEach, vi } from "vitest"

vi.mock("@/lib/redis", () => ({
  getRedis: vi.fn().mockReturnValue(null),
  isRedisAvailable: vi.fn().mockReturnValue(false),
  redis: null,
}))

import {
  clearInMemoryAgentTeamStore,
  startAgentTeamSession,
  getAgentTeamSession,
  claimAgentTask,
  submitAgentHandoff,
  resetOrAbortAgentTeam,
  getReadyRoles,
} from "@/lib/mcp/agent-team/orchestrator"
import { resolveGlobalProfile, isGlobalToolInProfile } from "@/lib/mcp/global/tool-profiles"
import { resolveWorkspaceProfile, isToolInProfile } from "@/lib/mcp/workspace/tool-profiles"
import { requiredScopeForTool } from "@/lib/mcp-global-scopes"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"

describe("Multi-AI Agent Team orchestrator (Global & Workspace MCP)", () => {
  beforeEach(() => {
    clearInMemoryAgentTeamStore()
  })

  it("enforces DAG phase dependencies and hard QA-to-DevOps gate across all 8 roles", async () => {
    const session = await startAgentTeamSession({
      scope: "workspace",
      namespaceKey: "tenant-news",
      goal: "Build a local news portal with categories and journalist profiles",
      executionStyle: "parallel_subagents",
    })

    expect(getReadyRoles(session)).toEqual(["pm"])

    // DevOps cannot claim before QA passes
    const blockedDevops = await claimAgentTask({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "devops",
    })
    expect(blockedDevops.ok).toBe(false)
    if (!blockedDevops.ok) expect(blockedDevops.code).toBe("blocked")

    // 1. PM claims & submits backlog -> unlocks architect + designer in parallel
    const pmClaim = await claimAgentTask({ scope: "workspace", namespaceKey: "tenant-news", sessionId: session.id, role: "pm" })
    expect(pmClaim.ok).toBe(true)
    const pmDone = await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "pm",
      payload: {
        systemGoal: "Local news portal",
        sitemap: [{ route: "/", purpose: "Homepage" }],
        acceptanceCriteria: ["Build passes", "Articles render"],
      },
    })
    expect(pmDone.ok).toBe(true)
    if (pmDone.ok) {
      expect(getReadyRoles(pmDone.session)).toEqual(["architect", "designer"])
    }

    // 2. Architect & Designer run in parallel
    await claimAgentTask({ scope: "workspace", namespaceKey: "tenant-news", sessionId: session.id, role: "architect" })
    await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "architect",
      payload: { contentTypes: ["articles", "categories"], singleTypes: ["site-settings"] },
    })

    await claimAgentTask({ scope: "workspace", namespaceKey: "tenant-news", sessionId: session.id, role: "designer" })
    const afterPhase1 = await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "designer",
      payload: {
        presetId: "editorial-news",
        fontDisplay: "Newsreader",
        fontBody: "Inter",
        primaryHex: "#1d4ed8",
        homepageSections: ["hero", "latest-news", "categories", "journalists", "newsletter"],
      },
    })
    expect(afterPhase1.ok).toBe(true)
    if (afterPhase1.ok) {
      expect(getReadyRoles(afterPhase1.session)).toEqual(["content", "backend"])
    }

    // 3. Content & Backend run -> Backend unlocks Frontend
    await claimAgentTask({ scope: "workspace", namespaceKey: "tenant-news", sessionId: session.id, role: "content" })
    await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "content",
      payload: { entriesSeeded: 12, mediaIds: ["m1", "m2"], siteSettingsUpdated: true, seoChecked: true },
    })

    await claimAgentTask({ scope: "workspace", namespaceKey: "tenant-news", sessionId: session.id, role: "backend" })
    const afterBackend = await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "backend",
      payload: { verifiedEndpoints: ["/api/public/news/content/articles"] },
    })
    expect(afterBackend.ok).toBe(true)
    if (afterBackend.ok) expect(getReadyRoles(afterBackend.session)).toEqual(["frontend"])

    // 4. Frontend runs -> unlocks QA
    await claimAgentTask({ scope: "workspace", namespaceKey: "tenant-news", sessionId: session.id, role: "frontend" })
    const afterFrontend = await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "frontend",
      payload: { routesImplemented: ["/", "/articles/[slug]"] },
    })
    expect(afterFrontend.ok).toBe(true)
    if (afterFrontend.ok) expect(getReadyRoles(afterFrontend.session)).toEqual(["qa"])

    // 5. QA rejects PASS when visualClean is false
    await claimAgentTask({ scope: "workspace", namespaceKey: "tenant-news", sessionId: session.id, role: "qa" })
    const badQa = await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "qa",
      payload: { status: "PASS", visualClean: false, buildPassed: true, securityChecksPassed: true },
    })
    expect(badQa.ok).toBe(false)

    // QA PASS with visualClean=true unlocks DevOps
    const qaPass = await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "qa",
      payload: { status: "PASS", visualClean: true, buildPassed: true, securityChecksPassed: true, qualityGrade: "A" },
    })
    expect(qaPass.ok).toBe(true)
    if (qaPass.ok) expect(getReadyRoles(qaPass.session)).toEqual(["devops"])

    // 6. DevOps releases -> session completed
    await claimAgentTask({ scope: "workspace", namespaceKey: "tenant-news", sessionId: session.id, role: "devops" })
    const released = await submitAgentHandoff({
      scope: "workspace",
      namespaceKey: "tenant-news",
      sessionId: session.id,
      role: "devops",
      payload: { liveUrl: "https://news.sacms.cloud", verifiedHttpOk: true },
    })
    expect(released.ok).toBe(true)
    if (released.ok) expect(released.session.status).toBe("completed")
  })

  it("reopens target roles on QA FAIL and escalates to needs_human_review after 3 failed iterations", async () => {
    const session = await startAgentTeamSession({
      scope: "global",
      namespaceKey: "tok-1",
      goal: "Build artisan coffee website template",
    })

    // Fast-forward through PM -> Architect -> Designer -> Content -> Backend -> Frontend
    await submitAgentHandoff({
      scope: "global",
      namespaceKey: "tok-1",
      sessionId: session.id,
      role: "pm",
      payload: { systemGoal: "Coffee template", sitemap: [{ route: "/", purpose: "Home" }], acceptanceCriteria: ["Grade A"] },
    })
    await submitAgentHandoff({
      scope: "global",
      namespaceKey: "tok-1",
      sessionId: session.id,
      role: "architect",
      payload: { contentTypes: ["menu-items"], singleTypes: ["site-settings"] },
    })
    await submitAgentHandoff({
      scope: "global",
      namespaceKey: "tok-1",
      sessionId: session.id,
      role: "designer",
      payload: {
        presetId: "artisan-fnb",
        fontDisplay: "Fraunces",
        fontBody: "Plus Jakarta Sans",
        primaryHex: "#7c2d12",
        homepageSections: ["hero", "menu", "story", "visit"],
      },
    })
    await submitAgentHandoff({
      scope: "global",
      namespaceKey: "tok-1",
      sessionId: session.id,
      role: "content",
      payload: { entriesSeeded: 6 },
    })
    await submitAgentHandoff({
      scope: "global",
      namespaceKey: "tok-1",
      sessionId: session.id,
      role: "backend",
      payload: { verifiedEndpoints: ["/api/public/demo/content/menu-items"] },
    })
    await submitAgentHandoff({
      scope: "global",
      namespaceKey: "tok-1",
      sessionId: session.id,
      role: "frontend",
      payload: { routesImplemented: ["/"] },
    })

    // Iteration 1 & 2: QA fails -> reopens frontend
    for (let iter = 1; iter <= 2; iter++) {
      await claimAgentTask({ scope: "global", namespaceKey: "tok-1", sessionId: session.id, role: "qa" })
      const failRes = await submitAgentHandoff({
        scope: "global",
        namespaceKey: "tok-1",
        sessionId: session.id,
        role: "qa",
        payload: {
          status: "FAIL",
          visualClean: false,
          issues: [{ targetRole: "frontend", severity: "high", summary: `Contrast issue #${iter}` }],
        },
      })
      expect(failRes.ok).toBe(true)
      if (failRes.ok) {
        expect(failRes.qaEscalated).toBe(false)
        expect(failRes.reopenedRoles).toEqual(["frontend"])
        expect(failRes.session.status).toBe("active")
      }
      await submitAgentHandoff({
        scope: "global",
        namespaceKey: "tok-1",
        sessionId: session.id,
        role: "frontend",
        payload: { routesImplemented: ["/"] },
      })
    }

    // Iteration 3: QA fails -> escalates to needs_human_review
    await claimAgentTask({ scope: "global", namespaceKey: "tok-1", sessionId: session.id, role: "qa" })
    const escalated = await submitAgentHandoff({
      scope: "global",
      namespaceKey: "tok-1",
      sessionId: session.id,
      role: "qa",
      payload: {
        status: "FAIL",
        visualClean: false,
        issues: [{ targetRole: "frontend", severity: "critical", summary: "Still broken" }],
      },
    })
    expect(escalated.ok).toBe(true)
    if (escalated.ok) {
      expect(escalated.qaEscalated).toBe(true)
      expect(escalated.session.status).toBe("needs_human_review")
    }

    // Reset from frontend restores active session
    const reset = await resetOrAbortAgentTeam({
      scope: "global",
      namespaceKey: "tok-1",
      sessionId: session.id,
      action: "reset_from_role",
      fromRole: "frontend",
    })
    expect(reset.ok).toBe(true)
    const reloaded = await getAgentTeamSession("global", "tok-1")
    expect(reloaded?.status).toBe("active")
    expect(reloaded?.qaIterations).toBe(0)
  })

  it("enforces least-privilege role profiles and scope gates in both Global and Workspace MCP", () => {
    expect(resolveGlobalProfile("role:qa")).toBe("role:qa")
    expect(isGlobalToolInProfile("verify_preview_build", "role:qa")).toBe(true)
    expect(isGlobalToolInProfile("deploy_to_sacms", "role:qa")).toBe(false)
    expect(isGlobalToolInProfile("apply_preview_changes", "role:content")).toBe(false)
    expect(isGlobalToolInProfile("seed_demo_sample_content", "role:content")).toBe(true)

    expect(resolveWorkspaceProfile("role:devops")).toBe("role:devops")
    expect(isToolInProfile("save_preview_changes", "role:devops")).toBe(true)
    expect(isToolInProfile("create_content_type", "role:devops")).toBe(false)
    expect(isToolInProfile("apply_preview_changes", "role:qa")).toBe(false)
    expect(isToolInProfile("audit_website_quality", "role:qa")).toBe(true)

    expect(requiredScopeForTool("get_agent_team_status")).toBe("read")
    expect(requiredScopeForTool("start_agent_team_session")).toBe("write")
    expect(WORKSPACE_TOOL_SCOPES.get_agent_team_status).toBe("read")
    expect(WORKSPACE_TOOL_SCOPES.submit_agent_handoff).toBe("write")
  })
})
