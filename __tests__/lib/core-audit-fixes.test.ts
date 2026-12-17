import { afterEach, describe, expect, it, vi } from "vitest"
import { auditDependencies, listDependencies } from "@/lib/infrastructure/dependency-audit"
import { buildWorkspacePlaybook, fitGuidanceToTools } from "@/lib/mcp/workspace-guidance"
import { isToolInProfile } from "@/lib/mcp/workspace/tool-profiles"
import { getSiteUrl } from "@/lib/seo"

const pkg = (dependencies: Record<string, string>, devDependencies: Record<string, string> = {}) => [
  { name: "package.json", content: JSON.stringify({ dependencies, devDependencies }) },
]

const advisory = (severity: string) =>
  vi.fn(async () => new Response(JSON.stringify({ next: [{ severity, title: "t", url: "u", vulnerable_versions: "<16.0.7" }] }))) as unknown as typeof fetch

describe("dependency audit", () => {
  it("holds the release for a critical advisory on an exact version", async () => {
    expect((await auditDependencies(pkg({ next: "16.0.0" }), advisory("critical"))).status).toBe("fail")
  })

  it("only warns for a range floor, a dev dependency, or a high advisory", async () => {
    expect((await auditDependencies(pkg({ next: "^16.0.0" }), advisory("critical"))).status).toBe("warn")
    expect((await auditDependencies(pkg({}, { next: "16.0.0" }), advisory("critical"))).status).toBe("warn")
    expect((await auditDependencies(pkg({ next: "16.0.0" }), advisory("high"))).status).toBe("warn")
  })

  it("uses the lockfile version and never passes silently when unreachable", async () => {
    const files = [...pkg({ next: "^16.0.0" }), { name: "package-lock.json", content: JSON.stringify({ packages: { "node_modules/next": { version: "16.0.1" } } }) }]
    expect(listDependencies(files)).toEqual([{ name: "next", version: "16.0.1", exact: true, dev: false }])
    const down = vi.fn(async () => { throw new Error("offline") }) as unknown as typeof fetch
    expect((await auditDependencies(files, down)).status).toBe("warn")
  })
})

describe("guidance follows the active tools", () => {
  it("fixes the run_preview_command parameters", () => {
    expect(buildWorkspacePlaybook("T")).not.toContain("command: \"shadcn_add\"")
    expect(buildWorkspacePlaybook("T")).toContain("action: \"shadcn_add\"")
  })

  it("drops steps and names unavailable tools for a narrower profile", () => {
    const fitted = fitGuidanceToTools(buildWorkspacePlaybook("T"), (tool) => isToolInProfile(tool, "builder"))
    expect(fitted).not.toContain("create_content_type_group\`")
    expect(fitted).toContain("Not available on this connection")
    expect(fitGuidanceToTools(buildWorkspacePlaybook("T"), () => true)).toBe(buildWorkspacePlaybook("T"))
  })

  it("shows webhook tools to the builder profile", () => {
    for (const tool of ["list_webhooks", "create_webhook", "test_webhook"]) expect(isToolInProfile(tool, "builder")).toBe(true)
  })
})

describe("canonical URL", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("ignores a localhost address in a production build", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000")
    expect(getSiteUrl()).toBe("https://sacms.cloud")
  })
})
