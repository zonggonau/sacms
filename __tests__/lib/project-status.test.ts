import { describe, expect, it } from "vitest"
import {
  deriveGlobalProjectStatus,
  deriveWorkspaceProjectStatus,
  type GlobalProjectFacts,
  type WorkspaceProjectFacts,
} from "@/lib/project-status"
import { deriveNextStep } from "@/lib/workspace-next-step"

const ws = (over: Partial<WorkspaceProjectFacts> = {}): WorkspaceProjectFacts => ({
  contentTypeCount: 0,
  singleTypeCount: 0,
  componentCount: 0,
  entryCount: 0,
  hasSite: false,
  schemaFinalized: false,
  appliedTemplateId: null,

  hasDeploymentSource: false,
  run: null,
  preview: null,
  ...over,
})

const phase = (status: ReturnType<typeof deriveWorkspaceProjectStatus>, id: string) => status.phases.find((p) => p.id === id)?.status

describe("workspace project status", () => {
  it("an empty workspace starts at schema and points at the template apply", () => {
    const status = deriveWorkspaceProjectStatus(ws())
    expect(status.scope).toBe("workspace")
    expect(status.phases.map((p) => p.id)).toEqual(["schema", "content", "template_or_starter", "preview", "staging", "promote", "live"])
    expect(status.currentPhase).toBe("schema")
    expect(status.next?.tool).toBe("apply_website_template")
    expect(status.blockers).toEqual([])
  })

  it("schema without content and without a base asks for sample content before the build", () => {
    const status = deriveWorkspaceProjectStatus(ws({ contentTypeCount: 2 }))
    expect(phase(status, "schema")).toBe("done")
    expect(status.next?.tool).toBe("plan_sample_content")
  })

  it("schema and content without a base starts a create build", () => {
    const status = deriveWorkspaceProjectStatus(ws({ contentTypeCount: 1, entryCount: 3 }))
    expect(status.next).toEqual({ tool: "start_website_build", arguments: { intent: "create" }, reason: expect.any(String) })
    expect(phase(status, "template_or_starter")).toBe("pending")
  })

  it("a running build is followed with get_build_run and marks staging in progress", () => {
    const status = deriveWorkspaceProjectStatus(
      ws({ contentTypeCount: 1, entryCount: 1, appliedTemplateId: "tpl_1", run: { id: "run_1", stage: "deploying", lastError: null } }),
    )
    expect(phase(status, "staging")).toBe("in_progress")
    expect(status.next).toMatchObject({ tool: "get_build_run", arguments: { runId: "run_1" } })
  })

  it("a failed build is blocked with BUILD_FAILED and the error text", () => {
    const status = deriveWorkspaceProjectStatus(
      ws({ contentTypeCount: 1, entryCount: 1, appliedTemplateId: "tpl_1", run: { id: "run_2", stage: "failed", lastError: "vercel 500" } }),
    )
    expect(phase(status, "staging")).toBe("blocked")
    const blocker = status.blockers.find((b) => b.code === "BUILD_FAILED")
    expect(blocker?.severity).toBe("blocking")
    expect(blocker?.message).toContain("vercel 500")
    expect(status.next?.tool).toBe("get_build_run")
  })

  it("a staged deploy is promoted next", () => {
    const status = deriveWorkspaceProjectStatus(
      ws({ contentTypeCount: 1, entryCount: 1, appliedTemplateId: "tpl_1", run: { id: "run_3", stage: "staged", lastError: null } }),
    )
    expect(phase(status, "promote")).toBe("in_progress")
    expect(status.next?.tool).toBe("promote_deployment")
  })

  it("a live site with no open run has nothing left to do", () => {
    const status = deriveWorkspaceProjectStatus(
      ws({ contentTypeCount: 1, entryCount: 1, hasSite: true, appliedTemplateId: "tpl_1", run: { id: "run_4", stage: "done", lastError: null } }),
    )
    // Preview is optional: with no session it stays pending and does not hold the site back.
    expect(status.phases.filter((p) => p.id !== "preview").every((p) => p.status === "done")).toBe(true)
    expect(status.currentPhase).toBeNull()
    expect(status.next).toBeNull()
  })

  it("an expired preview with unsaved edits is blocked with PREVIEW_EXPIRED", () => {
    const status = deriveWorkspaceProjectStatus(ws({ preview: { active: false, expired: true, dirty: true } }))
    expect(phase(status, "preview")).toBe("blocked")
    expect(status.blockers.map((b) => b.code)).toContain("PREVIEW_EXPIRED")
  })

  it("a Final schema is reported with SCHEMA_FINALIZED", () => {
    const status = deriveWorkspaceProjectStatus(ws({ contentTypeCount: 1, schemaFinalized: true }))
    expect(status.blockers.find((b) => b.code === "SCHEMA_FINALIZED")?.severity).toBe("constraint")
  })
})

describe("get_next_step stays in step with get_project_status", () => {
  it("the dashboard action no longer says the site deploys to Vercel", () => {
    const step = deriveNextStep(ws(), "acme")
    const apply = step.actions.find((a) => a.id === "apply-template")
    expect(apply?.description).not.toMatch(/Vercel/)
    expect(apply?.description).toMatch(/staging/)
  })

  it("the next step stage agrees with the first open phase for an empty workspace", () => {
    expect(deriveNextStep(ws(), "acme").stage).toBe("plan_schema")
    expect(deriveWorkspaceProjectStatus(ws()).currentPhase).toBe("schema")
  })
})

const global = (over: Partial<GlobalProjectFacts> = {}): GlobalProjectFacts => ({
  template: {
    id: "tpl_g",
    slug: "landing",
    published: false,
    description: "Landing page",
    sourceVersion: "2026-11-20T00:00:00.000Z",
    demoUrl: null,
    demoSourceVersion: null,
  },
  schemaCounts: { contentTypes: 1, singleTypes: 0, components: 0 },
  fileCount: 3,
  hasPackageJson: true,

  preview: null,
  pendingApproval: null,
  ...over,
})

describe("global project status", () => {
  it("an unknown template is blocked with TEMPLATE_NOT_FOUND and points at create_website_template", () => {
    const status = deriveGlobalProjectStatus({ template: null, schemaCounts: { contentTypes: 0, singleTypes: 0, components: 0 }, fileCount: 0, hasPackageJson: false, preview: null, pendingApproval: null }, "nope")
    expect(status.scope).toBe("global")
    expect(status.blockers[0]).toMatchObject({ code: "TEMPLATE_NOT_FOUND", severity: "blocking" })
    expect(status.next?.tool).toBe("create_website_template")
  })

  it("a template with no schema asks for one", () => {
    const status = deriveGlobalProjectStatus(global({ schemaCounts: { contentTypes: 0, singleTypes: 0, components: 0 } }), "tpl_g")
    expect(phase(status, "schema")).toBe("pending")
    expect(status.next?.tool).toBe("update_website_template")
  })

  it("a template with a schema but no files asks for files", () => {
    const status = deriveGlobalProjectStatus(global({ fileCount: 0, hasPackageJson: false }), "tpl_g")
    expect(status.next?.tool).toBe("update_website_template")
  })

  it("files without a package.json are in progress", () => {
    const status = deriveGlobalProjectStatus(global({ hasPackageJson: false }), "tpl_g")
    expect(phase(status, "frontend")).toBe("in_progress")
  })

  it("source with no demo is deployed to demo with deploy_to_sacms", () => {
    const status = deriveGlobalProjectStatus(global(), "tpl_g")
    expect(status.next).toEqual({ tool: "deploy_to_sacms", arguments: { id: "tpl_g" }, reason: expect.any(String) })
    expect(phase(status, "demo_deploy")).toBe("pending")
  })

  it("a demo built from older source is redeployed", () => {
    const status = deriveGlobalProjectStatus(
      global({ template: { ...global().template!, demoUrl: "https://demo-x.sites.sacms.cloud", demoSourceVersion: "2026-11-10T00:00:00.000Z" } }),
      "tpl_g",
    )
    expect(phase(status, "demo_deploy")).toBe("in_progress")
    expect(status.next?.tool).toBe("redeploy_website_template_demo")
  })

  it("a current demo with no publish request is published with published: true", () => {
    const status = deriveGlobalProjectStatus(
      global({ template: { ...global().template!, demoUrl: "https://demo-x.sites.sacms.cloud", demoSourceVersion: "2026-11-21T00:00:00.000Z" } }),
      "tpl_g",
    )
    expect(phase(status, "demo_deploy")).toBe("done")
    expect(status.next).toMatchObject({ tool: "update_website_template", arguments: { id: "tpl_g", published: true } })
  })

  it("a pending publish request is blocked with APPROVAL_PENDING", () => {
    const status = deriveGlobalProjectStatus(
      global({
        template: { ...global().template!, demoUrl: "https://demo-x.sites.sacms.cloud", demoSourceVersion: "2026-11-21T00:00:00.000Z" },
        pendingApproval: { id: "apr_1", status: "pending" },
      }),
      "tpl_g",
    )
    expect(status.blockers.find((b) => b.code === "APPROVAL_PENDING")?.severity).toBe("blocking")
    expect(status.next).toMatchObject({ tool: "get_approval_status", arguments: { approvalId: "apr_1" } })
  })

  it("a published template with a current demo has nothing left to do", () => {
    const status = deriveGlobalProjectStatus(
      global({
        template: { ...global().template!, published: true, demoUrl: "https://demo-x.sites.sacms.cloud", demoSourceVersion: "2026-11-21T00:00:00.000Z" },
      }),
      "tpl_g",
    )
    expect(status.phases.find((p) => p.id === "publish")?.status).toBe("done")
    expect(status.next).toBeNull()
    expect(status.currentPhase).toBeNull()
  })
})

describe("empty homepage", () => {
  it("blocks a new workspace site and points at the homepage first", () => {
    const status = deriveWorkspaceProjectStatus(ws({ singleTypeCount: 2, homepageEmpty: true }))
    expect(status.blockers.map((b) => b.code)).toContain("HOMEPAGE_EMPTY")
    expect(status.next).toMatchObject({ tool: "get_single_type", arguments: { singleTypeSlug: "homepage" } })
  })

  it("leaves a live site alone", () => {
    const status = deriveWorkspaceProjectStatus(ws({ singleTypeCount: 2, hasSite: true, homepageEmpty: true }))
    expect(status.blockers.map((b) => b.code)).not.toContain("HOMEPAGE_EMPTY")
  })

  it("holds an unpublished template until its demo homepage is filled", () => {
    const status = deriveGlobalProjectStatus(global({ homepageEmpty: true, schemaTemplateId: "st_1" }), "tpl_g")
    expect(status.blockers.map((b) => b.code)).toContain("HOMEPAGE_EMPTY")
    expect(status.next).toMatchObject({ tool: "get_demo_single_type_entry", arguments: { schemaTemplateId: "st_1", singleTypeSlug: "homepage" } })
  })
})
