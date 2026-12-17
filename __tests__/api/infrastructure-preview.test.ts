import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/infrastructure/preview-access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/infrastructure/preview-access")>()),
  verifyPublicPreview: vi.fn(async () => {}),
}))

const { db, box, rateLimitMock, getTenantCustomEnvVarsMock } = vi.hoisted(() => ({
  db: {
    tenant: { findUniqueOrThrow: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    mcpDeploymentSource: { findFirst: vi.fn() },
    websiteTemplate: { findFirst: vi.fn(), findFirstOrThrow: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    schemaTemplate: { count: vi.fn() },
    mcpPreviewSession: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
    setting: { findUnique: vi.fn() },
    apiToken: { create: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
  box: {
    name: "dash-box",
    domain: vi.fn(() => "https://dash-upstream.example"),
    runCommand: vi.fn(async (..._args: unknown[]) => ({ exitCode: 0 })),
    writeFiles: vi.fn(),
    readFileToBuffer: vi.fn(),
    stop: vi.fn(),
    extendTimeout: vi.fn(),
  },
  rateLimitMock: vi.fn(async () => ({ success: true, remaining: 5, reset: Date.now() + 60_000 })),
  getTenantCustomEnvVarsMock: vi.fn(async () => ({
    NEXT_PUBLIC_SITE_BRAND: "SaCMS Demo",
    NEXT_PUBLIC_SACMS_TENANT: "should-be-overridden",
  })),
}))

vi.mock("@/lib/database", () => ({ db }))
vi.mock("@vercel/sandbox", () => ({ Sandbox: { create: vi.fn(async () => box), get: vi.fn(async () => box) } }))
vi.mock("@/lib/vercel-client", () => ({
  getVercelToken: vi.fn(async () => "v_tok"),
  getVercelTeamId: vi.fn(async () => "team_1"),
  createTargetProject: vi.fn(async () => "prj_dash"),
  hasReadyProduction: vi.fn(),
  addDomainToProject: vi.fn(),
  deleteVercelProject: vi.fn(),
  getDomainConfig: vi.fn(),
  removeDomainFromProject: vi.fn(),
  getLatestDeployment: vi.fn(),
  getDeploymentBuildLogs: vi.fn(),
  getDeploymentStatus: vi.fn(),
}))
vi.mock("@/lib/infrastructure/frontend-env", () => ({
  resolveApiOrigin: () => "https://cms.sacms.cloud",
  getTenantCustomEnvVars: getTenantCustomEnvVarsMock,
}))
vi.mock("@/lib/infrastructure/demo-tenant", () => ({
  findSchemaDemoWorkspace: vi.fn(async () => ({ id: "demo-1", slug: "demo-site" })),
}))
// The starter is downloaded from GitHub; a failed download falls back to the small bootstrap.
vi.mock("@/lib/infrastructure/starter-template", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/infrastructure/starter-template")>()),
  loadStarterSnapshot: vi.fn(async () => { throw new Error("offline") }),
}))
vi.mock("@/lib/rate-limit", () => ({ rateLimit: rateLimitMock }))
vi.mock("@/lib/api/route-helpers", () => ({
  withStaffAuth: (
    handler: (
      req: Request,
      ctx: unknown,
      auth: {
        access: { tenant: { id: string; slug: string; plan: string } }
        session: { user: { id: string; role: string } }
      },
    ) => Promise<Response>,
  ) => (req: Request, ctx: unknown) =>
    handler(req, ctx, {
      access: { tenant: { id: "tenant-free", slug: "acme-free", plan: "free" } },
      session: { user: { id: "user-1", role: "user" } },
    }),
  apiError: (code: string, opts?: { message?: string }) =>
    new Response(JSON.stringify({ error: opts?.message || code }), { status: code === "forbidden" ? 403 : 400 }),
}))

import { POST } from "@/app/api/tenant/[tenant]/ai-builder/deploy/route"

function postAction(body: Record<string, unknown>) {
  return POST(
    new Request("https://sacms.cloud/api/tenant/acme-free/ai-builder/deploy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ tenant: "acme-free" }) } as never,
  )
}

describe("Infrastructure Live Preview API actions", () => {
  let session: Record<string, unknown> | null = null
  const disk = new Map<string, Buffer>()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("NEXTAUTH_SECRET", "infra-preview-secret")
    session = null
    disk.clear()
    rateLimitMock.mockResolvedValue({ success: true, remaining: 5, reset: Date.now() + 60_000 })
    db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db))
    db.tenant.findUniqueOrThrow.mockResolvedValue({ vercelProjectId: "prj_existing", vercelDeploymentUrl: null })
    db.mcpDeploymentSource.findFirst.mockResolvedValue({
      id: "src-rev-1",
      tenantId: "tenant-free",
      files: [{ name: "package.json", content: '{"name":"acme"}' }],
    })
    db.websiteTemplate.findMany.mockResolvedValue([])
    db.schemaTemplate.count.mockResolvedValue(0)
    db.mcpPreviewSession.findUnique.mockImplementation(async () => (session ? { ...session } : null))
    db.mcpPreviewSession.create.mockImplementation(async ({ data }) => (session = { revision: 0, dirty: false, ...data }))
    db.mcpPreviewSession.update.mockImplementation(async ({ data }) => (session = { ...session, ...data }))
    db.mcpPreviewSession.updateMany.mockImplementation(async ({ where, data }) => {
      if (Object.entries(where).some(([k, v]) => session?.[k] !== v)) return { count: 0 }
      session = { ...session, ...data }
      return { count: 1 }
    })
    box.writeFiles.mockImplementation(async (files: { path: string; content: Buffer }[]) => {
      for (const f of files) disk.set(f.path, f.content)
    })
    box.readFileToBuffer.mockImplementation(async ({ path }: { path: string }) => disk.get(path) ?? null)
    box.stop.mockResolvedValue(undefined)
    box.extendTimeout.mockResolvedValue(undefined)
  })

  it("starts, extends, reads logs, and stops a workspace preview directly from Infrastructure (even on Free plan) with custom env vars", async () => {
    // 1. Start preview
    const startRes = await postAction({ action: "preview-start" })
    expect(startRes.status).toBe(200)
    const startJson = await startRes.json()
    expect(startJson.success).toBe(true)
    expect(startJson.session.status).toBe("ready")
    expect(startJson.session.accessUrl).toMatch(/^https:\/\/[0-9a-f]{16}\.preview\.sacms\.cloud\/\?preview_access=/)
    expect(startJson.previews[0].session.status).toBe("ready")

    // Verify custom env var is forwarded while system vars always take precedence
    const devCmdCall = vi.mocked(box.runCommand).mock.calls.find((call) =>
      JSON.stringify(call[0]).includes("npm run dev"),
    )
    expect(devCmdCall?.[0]).toMatchObject({
      env: expect.objectContaining({
        NEXT_PUBLIC_SITE_BRAND: "SaCMS Demo",
        NEXT_PUBLIC_SACMS_TENANT: "acme-free",
        NEXT_PUBLIC_SACMS_API_URL: "https://cms.sacms.cloud",
      }),
    })

    // 2. Extend preview (+30 min)
    session = { ...session, expiresAt: new Date(Date.now() + 60_000) }
    const extendRes = await postAction({ action: "preview-extend" })
    expect(extendRes.status).toBe(200)
    expect(box.extendTimeout).toHaveBeenCalledTimes(1)

    // 3. Read preview logs
    disk.set("/tmp/sacms-dev.log", Buffer.from("Ready in 1.2s"))
    disk.set("/tmp/sacms-install.log", Buffer.from("added 120 packages"))
    const logsRes = await postAction({ action: "preview-logs" })
    expect(logsRes.status).toBe(200)
    const logsJson = await logsRes.json()
    expect(logsJson.devServer).toContain("Ready in 1.2s")
    expect(logsJson.install).toContain("added 120 packages")

    // 4. Stop blocked if unsaved MCP edits exist without discardChanges
    session = { ...session, dirty: true }
    const blockedStop = await postAction({ action: "preview-stop" })
    const blockedJson = await blockedStop.json()
    expect(blockedJson.blockedByUnsavedChanges).toBe(true)
    expect(box.stop).not.toHaveBeenCalled()

    // 5. Stop succeeds when discardChanges is confirmed
    const forcedStop = await postAction({ action: "preview-stop", discardChanges: true })
    const forcedJson = await forcedStop.json()
    expect(forcedJson.success).toBe(true)
    expect(forcedJson.session.status).toBe("stopped")
    expect(box.stop).toHaveBeenCalledTimes(1)
  })

  it("rate-limits excessive preview-start requests", async () => {
    rateLimitMock.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() + 60_000 })
    const res = await postAction({ action: "preview-start" })
    expect(res.status).toBe(429)
  })

  it("rejects starting preview for a Website Template that does not belong to this workspace", async () => {
    db.websiteTemplate.findFirst.mockResolvedValueOnce(null)
    const res = await postAction({ action: "preview-start", websiteTemplateId: "foreign-template" })
    expect(res.status).toBe(404)
  })
})
