import { SCREENSHOT_INSTALL, SCREENSHOT_SCRIPT, SCREENSHOT_VIEWPORTS } from "./preview-screenshot"
import { PREVIEW_REQUEST_SCRIPT } from "./preview-request"
import { createHash, randomBytes } from "node:crypto"
import { Sandbox } from "@vercel/sandbox"
import type { createMcpHandler } from "mcp-handler"
type McpServer = Parameters<Parameters<typeof createMcpHandler>[0]>[0]
import { z } from "zod"
import { db, getTenantDb } from "@/lib/database"
import { EMPTY_HOMEPAGE_NOTE, demoSingleTypeReport, mainSingleTypeReport } from "@/lib/mcp/main-single-types"
import { findSchemaDemoWorkspace } from "./demo-tenant"
import { previewCredential, previewRelay, verifyPublicPreview } from "./preview-access"
import * as frontendEnv from "./frontend-env"
import { placeholderPreviewFiles } from "./preview-placeholder"
import { createTargetProject, getVercelTeamId, getVercelToken } from "@/lib/vercel-client"
import { bundleFileBytes, websiteTemplateFilesSchema, websiteTemplateFileSchema, type WebsiteTemplateFile } from "@/lib/validations/website-template"
import type { McpPreviewSession } from "../../../prisma/generated-client"
import { DEV_SERVER, INSTALL_COMMAND, STOP_DEV_SERVER, npmScriptCommand, typecheckCommand } from "./preview-commands"
import { isPublicEnvName, publicSacmsEnv } from "./public-env"

const lifetime = 30 * 60_000
const INSTALL_LOG = "/tmp/sacms-install.log"
const DEV_LOG = "/tmp/sacms-dev.log"
const LOG_TAIL_BYTES = 8_000
// The preview proxy and relay carry plain HTTP only. Next 16 dev sends React debug data over a
// WebSocket by default and the page never hydrates without it, so the default is switched off in
// the sandbox's copy of Next. Saved template files are not touched.
const disableDebugChannel = `const fs=require("fs");for(const f of ["node_modules/next/dist/server/config-shared.js","node_modules/next/dist/esm/server/config-shared.js"]){try{fs.writeFileSync(f,fs.readFileSync(f,"utf8").replace(/reactDebugChannel:\\s*true/g,"reactDebugChannel: false"))}catch{}}`

const parseFiles = (value: unknown) => websiteTemplateFilesSchema.parse(value)
export const active = (s: McpPreviewSession) => s.expiresAt.getTime() > Date.now() && ["ready", "starting", "editing"].includes(s.status)
// An expired session that still holds unsaved edits stays visible as "expired", so it gets saved or resumed.
export const reportable = (s: McpPreviewSession) => active(s) || (s.dirty && s.status === "ready")

export function describeSession(scope: string, target: string, session: McpPreviewSession | null) {
  const status = !session ? "inactive" : session.expiresAt.getTime() <= Date.now() ? "expired" : session.status === "editing" ? "starting" : session.status
  return { scope, target, status, previewKind: "code", contentMode: "published", previewUrl: status === "ready" ? `https://${session!.id}.preview.sacms.cloud` : null,
    accessUrl: status === "ready" ? `https://${session!.id}.preview.sacms.cloud/?preview_access=${previewCredential(session!.id, "browser")}` : null,
    revision: session?.revision ?? 0, hasUnsavedChanges: session?.dirty ?? false, expiresAt: session?.expiresAt.toISOString() ?? null,
    sourceVersion: session?.sourceVersion ?? null }
}

/** Read key plus create-only form key for one preview session; both expire with it and share its name, so one deleteMany revokes them. */
async function mintPreviewKeys(sessionId: string, tenantId: string, expiresAt: Date) {
  const read = "sacms_live_" + randomBytes(24).toString("hex")
  const form = "sacms_live_" + randomBytes(24).toString("hex")
  const hash = (value: string) => createHash("sha256").update(value).digest("hex")
  await db.apiToken.create({ data: { name: "Template preview " + sessionId, tenantId, type: "preview", permissions: ["read"], token: hash(read), expiresAt } })
  await db.apiToken.create({ data: { name: "Template preview " + sessionId, tenantId, type: "preview", permissions: ["create"], token: hash(form), expiresAt } })
  return { read, form }
}

async function buildPreviewDevEnv(tenantId: string, tenantSlug: string, keys: { read: string; form: string }): Promise<Record<string, string>> {
  // Security: only forward public client-safe (NEXT_PUBLIC_*) custom env vars into
  // untrusted preview sandboxes. Server-side custom secrets (SMTP, payment keys,
  // third-party API secrets) must NEVER enter the sandbox where untrusted template
  // or MCP-edited code could log them via get_preview_logs / verify_preview_build.
  const publicCustomVars: Record<string, string> = {}
  try {
    const loader = frontendEnv.getTenantCustomEnvVars
    if (typeof loader === "function") {
      const allCustomVars = await loader(tenantId).catch(() => ({}))
      for (const [key, value] of Object.entries(allCustomVars)) {
        if (isPublicEnvName(key)) {
          publicCustomVars[key] = value
        }
      }
    }
  } catch {
    // Partial test mock or DB without Setting table
  }
  return {
    ...publicCustomVars,
    ...publicSacmsEnv(frontendEnv.resolveApiOrigin(), tenantSlug),
    SACMS_API_KEY: keys.read,
    SACMS_FORM_TOKEN: keys.form,
  }
}

async function sessionSandbox(session: McpPreviewSession) {
  if (!session.vercelProjectId || !session.vercelTeamId || !session.sandbox) {
    throw Error("Sesi lama belum menyimpan proyek Sandbox. Simpan perubahan, hentikan sesi, lalu buka preview baru.")
  }
  return Sandbox.get({ name: session.sandbox, projectId: session.vercelProjectId, teamId: session.vercelTeamId, token: await getVercelToken() })
}

function redactSensitiveTokensFromLog(text: string): string {
  return text
    .replace(/\bsacms_(?:live_|test_)?[a-f0-9]{16,}\b/gi, "[REDACTED_SACMS_TOKEN]")
    .replace(/\bmcp_[a-f0-9]{16,}\b/gi, "[REDACTED_MCP_TOKEN]")
    .replace(/\bpreview_access=[a-f0-9]{32,}\b/gi, "preview_access=[REDACTED]")
}

async function tailLog(box: Sandbox, path: string, bytes = LOG_TAIL_BYTES) {
  const buffer = await box.readFileToBuffer({ path }).catch(() => null)
  if (!buffer) return { log: "", truncated: false }
  const raw = buffer.subarray(Math.max(0, buffer.length - bytes)).toString("utf8")
  return { log: redactSensitiveTokensFromLog(raw), truncated: buffer.length > bytes }
}

function checkPaths(files: WebsiteTemplateFile[]) {
  for (const { path } of files) {
    if (path.includes("\\") || path.split("/").some(p => !p || [".", "..", "node_modules", ".git", ".next"].includes(p))) throw Error("Invalid preview file path")
  }
}
function buffers(files: WebsiteTemplateFile[]) {
  checkPaths(files)
  return files.map(f => ({ path: f.path, content: Buffer.from(f.content, f.encoding ?? "utf-8") }))
}

type PreviewTarget = {
  scope: "workspace" | "global"
  id: string
  slug: string
  files: unknown
  version: string
  sourceVersion: Date
  schemaTemplateId: string
  schemaTemplate: { id: string; demoTenantId: string | null } | null
  projectId: string | null
}

async function resolveWorkspaceTarget(tenantId: string, tenantSlug: string, siteId?: string): Promise<PreviewTarget> {
  const site = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { vercelProjectId: true, vercelDeploymentUrl: true } })
  if (siteId && site.vercelProjectId !== siteId) throw Error("Site not found in workspace")
  const { getLatestDeploymentSource } = await import("./mcp-deployment-source")
  const snapshot = await getLatestDeploymentSource(tenantId)
  const files = snapshot
    ? snapshot.files.map(f => ({ path: f.name, content: f.content, encoding: f.encoding }))
    : placeholderPreviewFiles(tenantSlug)
  if (!snapshot && site.vercelDeploymentUrl) throw Error("Import existing site source with get_deployment_source before editing")
  return {
    scope: "workspace",
    id: tenantId,
    slug: tenantSlug,
    files,
    version: snapshot?.id ?? "initial",
    sourceVersion: new Date(0),
    schemaTemplateId: "",
    schemaTemplate: null,
    projectId: site.vercelProjectId,
  }
}

async function resolveGlobalTemplateTarget(templateIdOrSlug: string): Promise<PreviewTarget> {
  const t = await db.websiteTemplate.findFirstOrThrow({
    where: { deletedAt: null, OR: [{ id: templateIdOrSlug }, { slug: templateIdOrSlug }] },
    include: { schemaTemplate: { select: { id: true, demoTenantId: true } } },
  })
  return {
    scope: "global",
    id: t.id,
    slug: t.slug,
    files: t.files,
    version: t.sourceVersion.toISOString(),
    sourceVersion: t.sourceVersion,
    schemaTemplateId: t.schemaTemplateId,
    schemaTemplate: t.schemaTemplate,
    projectId: t.demoVercelProjectId,
  }
}

/** Why a session cannot be used, so "inactive" never leaves the caller guessing. */
export function inactiveReason(s: McpPreviewSession | null) {
  if (!s) return "No preview has been started, or its record was replaced. Call start_preview."
  if (s.status === "failed") return "The last start failed. Call start_preview again."
  if (s.status === "stopped" || s.status === "stopping") return `The preview was stopped ${s.stoppedBy ?? "with stop_preview or from the dashboard"}. Saving never stops a preview. Call start_preview again.`
  if (s.expiresAt.getTime() <= Date.now()) return "The preview expired. Call start_preview again."
  return `The preview is busy (${s.status}). Retry in a few seconds.`
}

/** A session stuck in starting/editing/stopping for over 5 minutes lost its request (client timeout, restart) and will not finish. */
const STALE_AFTER_MS = 5 * 60_000
const isStale = (s: McpPreviewSession) => ["starting", "editing", "stopping"].includes(s.status) && Date.now() - (s.expiresAt.getTime() - lifetime) > STALE_AFTER_MS

const lookupSession = (scope: "workspace" | "global", targetId: string) =>
  db.mcpPreviewSession.findUnique({ where: { scope_targetId: { scope, targetId } } })


async function startPreviewCore(t: PreviewTarget) {
  const existing = await lookupSession(t.scope, t.id)
  if (existing && active(existing) && !isStale(existing)) return describeSession(t.scope, t.slug, existing)
  if (existing && isStale(existing) && existing.sandbox && existing.vercelProjectId && existing.vercelTeamId) {
    await Promise.resolve(sessionSandbox(existing).then((old) => old.stop())).catch(() => {})
  }
  const demo = t.schemaTemplate ? await findSchemaDemoWorkspace(db, t.schemaTemplate) : { id: t.id, slug: t.slug }
  if (!demo) throw Error("Template has no verified demo workspace")
  const resumable = existing && !active(existing) && existing.dirty && existing.status === "ready" ? existing : null
  const files = parseFiles(resumable ? resumable.files : t.files)
  const initial = buffers(files)
  const id = randomBytes(8).toString("hex")
  const s = await db.$transaction(async tx => {
    if (existing) await tx.mcpPreviewSession.deleteMany({ where: { id: existing.id } })
    return tx.mcpPreviewSession.create({ data: { id, scope: t.scope, targetId: t.id, target: t.slug, status: "starting",
      files, sourceVersion: resumable?.sourceVersion ?? t.version, revision: resumable?.revision ?? 0, dirty: !!resumable,
      expiresAt: new Date(Date.now() + lifetime) } })
  }).catch(async error => {
    const winner = await lookupSession(t.scope, t.id)
    if (winner && active(winner)) return winner
    throw error
  })
  if (s.id !== id) return describeSession(t.scope, t.slug, s)
  let box: Sandbox | undefined
  try {
    const [token, teamId] = await Promise.all([getVercelToken(), getVercelTeamId()])
    if (!token || !teamId) throw Error("Token Vercel dan Team ID harus dikonfigurasi untuk membuat Sandbox.")
    let projectId = t.projectId
    if (!projectId) {
      const name = ((t.scope === "workspace" ? "sacms-" : "sacms-demo-") + t.slug).toLowerCase().replace(/[^a-z0-9-]/g, "-")
      const created = await createTargetProject(name, teamId, token)
      // Another request (e.g. the first hosting build) can bind the target
      // while Vercel provisions its project. Keep the authoritative binding.
      if (t.scope === "workspace") {
        await db.tenant.updateMany({ where: { id: t.id, vercelProjectId: null }, data: { vercelProjectId: created } })
        projectId = (await db.tenant.findUniqueOrThrow({ where: { id: t.id }, select: { vercelProjectId: true } })).vercelProjectId
      } else {
        await db.websiteTemplate.updateMany({ where: { id: t.id, deletedAt: null, demoVercelProjectId: null }, data: { demoVercelProjectId: created } })
        projectId = (await db.websiteTemplate.findFirstOrThrow({ where: { id: t.id, deletedAt: null }, select: { demoVercelProjectId: true } })).demoVercelProjectId
      }
      if (!projectId) throw Error("Gagal menyimpan proyek Vercel untuk target preview.")
    }
    const config = { token, teamId, projectId }
    box = await Sandbox.create({ ...config, runtime: "node24", ports: [3001], timeout: lifetime, persistent: false }).catch((error: unknown) => {
      if ((error as { response?: { status?: number } } | null)?.response?.status === 404) {
        throw new Error(`Vercel mengembalikan 404 saat membuat Sandbox untuk project ${config.projectId} di team ${config.teamId}. Periksa proyek yang terhubung dengan target ini dan akses token team.`)
      }
      throw error
    })
    await db.mcpPreviewSession.update({ where: { id }, data: { vercelProjectId: projectId, vercelTeamId: teamId, sandbox: box.name, upstream: box.domain(3001) } })
    await box.runCommand({ cmd: "node", args: ["-e", previewRelay], detached: true, env: { PREVIEW_UPSTREAM_KEY: previewCredential(id, "upstream") } })
    await box.writeFiles(initial)
    const install = await box.runCommand({ cmd: "sh", args: ["-c", `(${INSTALL_COMMAND}) > ${INSTALL_LOG} 2>&1`] })
    if (install.exitCode !== 0) throw Error("Preview dependency install failed:\n" + (await tailLog(box, INSTALL_LOG, 4_000)).log)
    const devEnv = await buildPreviewDevEnv(demo.id, demo.slug, await mintPreviewKeys(id, demo.id, s.expiresAt))
    await box.runCommand("node", ["-e", disableDebugChannel])
    await box.runCommand({ cmd: "sh", args: ["-c", `${DEV_SERVER} > ${DEV_LOG} 2>&1`], detached: true, env: devEnv })
    const probe = await box.runCommand("node", ["-e", "async function ready(){for(let i=0;i<60;i++){try{if((await fetch('http://localhost:3000')).ok)return}catch{}await new Promise(r=>setTimeout(r,1000))}process.exit(1)}ready()"])
    if (probe.exitCode !== 0) throw Error("Preview server did not become ready:\n" + (await tailLog(box, DEV_LOG, 4_000)).log)
    await verifyPublicPreview(id)
    return describeSession(t.scope, t.slug, await db.mcpPreviewSession.update({ where: { id }, data: { status: "ready" } }))
  } catch (error) {
    await Promise.resolve(box?.stop()).catch(() => {})
    await Promise.resolve(
      (db.apiToken as { deleteMany?: (args: unknown) => Promise<unknown> }).deleteMany?.({
        where: { name: "Template preview " + id, type: "preview" },
      }),
    ).catch(() => {})
    await db.mcpPreviewSession.updateMany({ where: { id }, data: { status: "failed" } })
    throw error
  }
}

async function extendPreviewCore(t: PreviewTarget) {
  const s = await lookupSession(t.scope, t.id)
  if (!s || !active(s) || s.status !== "ready" || !s.sandbox) throw Error("Preview is not ready")
  const expiresAt = new Date(Date.now() + lifetime)
  const extendBy = expiresAt.getTime() - s.expiresAt.getTime()
  if (extendBy <= 0) return describeSession(t.scope, s.target, s)
  const box = await sessionSandbox(s)
  await box.extendTimeout(extendBy)
  await db.apiToken.updateMany({ where: { name: "Template preview " + s.id }, data: { expiresAt } })
  return describeSession(t.scope, s.target, await db.mcpPreviewSession.update({ where: { id: s.id }, data: { expiresAt } }))
}

async function stopPreviewCore(t: PreviewTarget, by: string, discardChanges = false) {
  const s = await lookupSession(t.scope, t.id)
  if (!s || !active(s) || (s.dirty && !discardChanges && !isStale(s))) return describeSession(t.scope, t.slug, s)
  const stale = isStale(s)
  if (s.status !== "ready" && !stale) throw Error("Preview is busy")
  const box = s.vercelProjectId && s.vercelTeamId && s.sandbox ? await sessionSandbox(s).catch(() => null) : null
  const locked = await db.mcpPreviewSession.updateMany({ where: { id: s.id, revision: s.revision, status: s.status }, data: { status: "stopping" } })
  if (!locked.count) throw Error("CONFLICT: preview changed")
  try { await box?.stop() } catch (error) {
    await db.mcpPreviewSession.updateMany({ where: { id: s.id, status: "stopping" }, data: { status: s.status } })
    throw error
  }
  console.info(`[preview] ${s.id} (${t.scope}:${t.slug}) stopped ${by}, ${Math.round((s.expiresAt.getTime() - Date.now()) / 60_000)} min before expiry`)
  // Revoke short-lived preview ApiToken immediately once the sandbox stops
  await Promise.resolve(
    (db.apiToken as { deleteMany?: (args: unknown) => Promise<unknown> }).deleteMany?.({
      where: { name: "Template preview " + s.id, type: "preview" },
    }),
  ).catch(() => {})
  return describeSession(t.scope, t.slug, await db.mcpPreviewSession.update({ where: { id: s.id }, data: { status: "stopped", stoppedBy: `${by} at ${new Date().toISOString()}`, dirty: false, files: [] } }))
}

async function getPreviewLogsCore(t: PreviewTarget) {
  const s = await lookupSession(t.scope, t.id)
  if (!s || !active(s) || s.status !== "ready" || !s.sandbox) throw Error("Preview is not ready")
  const box = await sessionSandbox(s)
  const [dev, install] = await Promise.all([tailLog(box, DEV_LOG), tailLog(box, INSTALL_LOG, 2_000)])
  return { revision: s.revision, devServer: dev.log, devServerTruncated: dev.truncated, install: install.log }
}

/**
 * Resolves a preview target for a dashboard action on `/dashboard/[tenant]/infrastructure`.
 * - Without `websiteTemplateId`: targets the workspace's own site preview (`scope: "workspace"`).
 * - With `websiteTemplateId`: verifies the template belongs to this workspace's demo schema
 *   before targeting its catalog preview (`scope: "global"`).
 */
async function resolveDashboardPreviewTarget(
  tenantId: string,
  tenantSlug: string,
  websiteTemplateId?: string | null,
): Promise<PreviewTarget> {
  if (websiteTemplateId) {
    const ownedTemplate = await db.websiteTemplate.findFirst({
      where: { id: websiteTemplateId, deletedAt: null, schemaTemplate: { demoTenantId: tenantId } },
      select: { id: true },
    })
    if (!ownedTemplate) {
      throw Error("Template website ini tidak terdaftar pada workspace demo Anda.")
    }
    return resolveGlobalTemplateTarget(ownedTemplate.id)
  }
  return resolveWorkspaceTarget(tenantId, tenantSlug)
}

export async function startDashboardPreview(tenantId: string, tenantSlug: string, websiteTemplateId?: string | null) {
  const target = await resolveDashboardPreviewTarget(tenantId, tenantSlug, websiteTemplateId)
  return startPreviewCore(target)
}

export async function extendDashboardPreview(tenantId: string, tenantSlug: string, websiteTemplateId?: string | null) {
  const target = await resolveDashboardPreviewTarget(tenantId, tenantSlug, websiteTemplateId)
  return extendPreviewCore(target)
}

export async function stopDashboardPreview(
  tenantId: string,
  tenantSlug: string,
  options?: { websiteTemplateId?: string | null; discardChanges?: boolean },
) {
  const target = await resolveDashboardPreviewTarget(tenantId, tenantSlug, options?.websiteTemplateId)
  return stopPreviewCore(target, "from the dashboard (Infrastructure → Preview)", Boolean(options?.discardChanges))
}

export async function getDashboardPreviewLogs(tenantId: string, tenantSlug: string, websiteTemplateId?: string | null) {
  const target = await resolveDashboardPreviewTarget(tenantId, tenantSlug, websiteTemplateId)
  return getPreviewLogsCore(target)
}

type Actor = { tokenId: string; tokenName: string }
async function homepageIsEmpty(t: PreviewTarget) {
  if (!t.schemaTemplate) return (await mainSingleTypeReport(await getTenantDb(t.slug), t.id, undefined, true)).unfilled.includes("homepage")
  const demo = await findSchemaDemoWorkspace(db, t.schemaTemplate)
  return Boolean(demo) && (await demoSingleTypeReport(db, demo!.id)).unfilled.includes("homepage")
}

export function registerGlobalPreviews(server: McpServer, actor: () => Actor | undefined) {
  registerPreviews(server, actor)
}

type Workspace = { tenantId: string; tenantSlug: string; canRead: boolean; canWrite: boolean }
export function registerWorkspacePreviews(server: McpServer, workspace: () => Workspace | undefined) {
  registerPreviews(server, undefined, workspace)
}

function registerPreviews(server: McpServer, actor?: () => Actor | undefined, workspace?: () => Workspace | undefined) {
  const scope = workspace ? "workspace" : "global"
  const selector = { siteId: z.string().optional(), templateId: z.string().optional() }
  const describe = (target: string, s: McpPreviewSession | null) => describeSession(scope, target, s)
  const template = async (input: { templateId?: string; siteId?: string }, write = false): Promise<PreviewTarget> => {
    if (workspace) {
      if (input.templateId) throw Error("Use siteId for a workspace preview")
      const auth = workspace()
      if (!auth || !(write ? auth.canWrite : auth.canRead)) throw Error("Insufficient workspace permission")
      return resolveWorkspaceTarget(auth.tenantId, auth.tenantSlug, input.siteId)
    }
    if (input.siteId || !actor?.() || !input.templateId) throw Error("Template and authorization required")
    return resolveGlobalTemplateTarget(input.templateId)
  }
  const lookup = (targetId: string) => lookupSession(scope, targetId)
  async function current(input: { templateId?: string; siteId?: string }, write = false) {
    const t = await template(input, write)
    const s = await lookup(t.id)
    if (!s || !active(s) || s.status !== "ready" || !s.sandbox) throw Error("Preview is not ready: " + inactiveReason(s))
    return { t, s }
  }
  const result = (data: Record<string, unknown>) => ({ structuredContent: data, content: [{ type: "text" as const, text: JSON.stringify(data) }] })

  async function getPreview(input: { templateId?: string; siteId?: string }) {
    const t = await template(input)
    const s = await lookup(t.id)
    if (s && reportable(s)) return result(describe(t.slug, s))
    return result({ ...describe(t.slug, null), reason: inactiveReason(s) })
  }
  async function startPreview(input: { templateId?: string; siteId?: string }) {
    const t = await template(input, true)
    const session = await startPreviewCore(t)
    // Advisory only: a failed check must never stop a preview.
    const empty = await homepageIsEmpty(t).catch(() => false)
    return result(empty ? { ...session, contentWarning: EMPTY_HOMEPAGE_NOTE } : session)
  }

  const startDescription = "Start or reuse a code preview with published CMS content."
  const getDescription = "Read session status, sourceVersion and accessUrl without starting a Sandbox."
  server.registerTool("start_preview", { annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, description: startDescription, inputSchema: selector }, startPreview)
  server.registerTool("get_preview_url", { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, description: getDescription, inputSchema: selector }, getPreview)
  if (!workspace) {
    const target = { websiteTemplateId: z.string().min(1) }
    server.registerTool("start_website_template_preview", { annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, description: startDescription, inputSchema: target },
      ({ websiteTemplateId }) => startPreview({ templateId: websiteTemplateId }))
    server.registerTool("get_website_template_preview", { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, description: getDescription, inputSchema: target },
      ({ websiteTemplateId }) => getPreview({ templateId: websiteTemplateId }))
  }
  server.registerTool(
    "list_preview_files",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      description: "List all file paths, and byte sizes in the current preview session so you know what exists before reading or editing.",
      inputSchema: selector,
    },
    async (input) => {
      const { s } = await current(input)
      const files = parseFiles(s.files)
        .map((f) => ({
          path: f.path,
          encoding: f.encoding ?? "utf-8",
          bytes: bundleFileBytes(f),
        }))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      return result({ revision: s.revision, total: files.length, files })
    },
  )
  server.registerTool("read_preview_file", { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, description: "Read a file from the current preview revision.", inputSchema: { ...selector, path: z.string() } }, async ({ path, ...input }) => {
    const { s } = await current(input)
    const file = parseFiles(s.files).find(f => f.path === path)
    if (!file) throw Error("File not found")
    const box = await sessionSandbox(s)
    const bytes = await box.readFileToBuffer({ path: file.path })
    if (!bytes) throw Error("File no longer exists in Sandbox")
    const content = bytes.toString(file.encoding ?? "utf-8")
    return result({ revision: s.revision, ...file, content })
  })
  server.registerTool(
    "apply_preview_changes",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      description:
        "Write changed files (and optionally delete obsolete files) to the same live preview. Automatically runs `npm install` when `package.json` changes and restarts Next.js dev server when `package.json` or `next.config.*` changes.",
      inputSchema: {
        ...selector,
        expectedRevision: z.number().int(),
        changedFiles: z.array(websiteTemplateFileSchema).max(200).default([]),
        deletedFiles: z.array(z.string().min(1).max(300)).max(100).optional().describe("Optional relative file paths to remove from the preview session and Sandbox disk."),
      },
    },
    async ({ expectedRevision, changedFiles, deletedFiles = [], ...input }) => {
      if (changedFiles.length === 0 && deletedFiles.length === 0) {
        throw Error("Provide at least one file in changedFiles or deletedFiles")
      }
      const { t, s } = await current(input, true)
      const currentFiles = parseFiles(s.files)
      const prevPkgContent = currentFiles.find((f) => f.path === "package.json")?.content ?? ""
      const merged = new Map(currentFiles.map(f => [f.path, f]))
      for (const delPath of deletedFiles) {
        if (delPath.includes("\\") || delPath.split("/").some(p => !p || [".", "..", "node_modules", ".git", ".next"].includes(p))) {
          throw Error(`Invalid deleted file path: ${delPath}`)
        }
        merged.delete(delPath)
      }
      for (const file of changedFiles) merged.set(file.path, file)
      const files = parseFiles([...merged.values()])
      const batch = buffers(changedFiles)
      const box = await sessionSandbox(s)
      const lock = await db.mcpPreviewSession.updateMany({ where: { id: s.id, revision: expectedRevision, status: "ready" }, data: { status: "editing" } })
      if (!lock.count) throw Error("CONFLICT: preview revision changed")
      let reinstalled = false
      let restarted = false
      try {
        if (deletedFiles.length > 0) {
          const removeScript = `const fs=require('fs');for(const p of ${JSON.stringify(deletedFiles)}){try{fs.rmSync(p,{force:true})}catch{}}`
          await box.runCommand("node", ["-e", removeScript])
        }
        if (batch.length > 0) {
          await box.writeFiles(batch)
        }
        const newPkg = changedFiles.find((f) => f.path === "package.json")
        const pkgChanged = Boolean(newPkg && newPkg.content !== prevPkgContent)
        const configChanged = changedFiles.some((f) => /^next\.config\.(ts|mjs|js|cjs)$/.test(f.path))
        if (pkgChanged) {
          const install = await box.runCommand({ cmd: "sh", args: ["-c", `(${INSTALL_COMMAND}) >> ${INSTALL_LOG} 2>&1`] })
          if (install.exitCode !== 0) {
            throw Error("Preview dependency install failed after updating package.json:\n" + (await tailLog(box, INSTALL_LOG, 4_000)).log)
          }
          reinstalled = true
        }
        if (pkgChanged || configChanged) {
          const demo = t.schemaTemplate ? await findSchemaDemoWorkspace(db, t.schemaTemplate) : { id: t.id, slug: t.slug }
          const demoSlug = demo?.slug ?? t.slug
          const demoId = demo?.id ?? t.id
          // Revoke superseded preview token before minting a fresh one for the restarted dev server
          await Promise.resolve(
            (db.apiToken as { deleteMany?: (args: unknown) => Promise<unknown> }).deleteMany?.({
              where: { name: "Template preview " + s.id, type: "preview" },
            }),
          ).catch(() => {})
          const keys = await mintPreviewKeys(s.id, demoId, s.expiresAt)
          await box.runCommand({ cmd: "sh", args: ["-c", STOP_DEV_SERVER] }).catch(() => {})
          const restartEnv = await buildPreviewDevEnv(demoId, demoSlug, keys)
          await box.runCommand("node", ["-e", disableDebugChannel])
          await box.runCommand({
            cmd: "sh",
            args: ["-c", `${DEV_SERVER} >> ${DEV_LOG} 2>&1`],
            detached: true,
            env: restartEnv,
          })
          const probe = await box.runCommand("node", ["-e", "async function ready(){for(let i=0;i<45;i++){try{if((await fetch('http://localhost:3000')).ok)return}catch{}await new Promise(r=>setTimeout(r,1000))}process.exit(1)}ready()"])
          if (probe.exitCode !== 0) {
            throw Error("Preview server did not restart cleanly:\n" + (await tailLog(box, DEV_LOG, 4_000)).log)
          }
          restarted = true
        }
        const updatedSession = await db.mcpPreviewSession.update({ where: { id: s.id }, data: { files, revision: { increment: 1 }, dirty: true, status: "ready" } })
        return result({ ...describe(s.target, updatedSession), reinstalled, restarted, deletedCount: deletedFiles.length })
      } catch (error) {
        // The session record keeps its previous files, so put the Sandbox disk
        // back too. Otherwise a file that broke the dev server stays on disk and
        // fails every later batch with the same error.
        const before = new Map(currentFiles.map((f) => [f.path, f]))
        const added = changedFiles.map((f) => f.path).filter((path) => !before.has(path))
        const restore = [...new Set([...changedFiles.map((f) => f.path), ...deletedFiles])].flatMap((path) => (before.has(path) ? [before.get(path)!] : []))
        const undo = async () => {
          if (added.length) await box.runCommand("node", ["-e", `const fs=require('fs');for(const p of ${JSON.stringify(added)}){try{fs.rmSync(p,{force:true})}catch{}}`])
          if (restore.length) await box.writeFiles(buffers(restore))
        }
        const restoredDisk = await undo().then(() => true, () => false)
        await db.mcpPreviewSession.updateMany({ where: { id: s.id }, data: { status: "ready" } }).catch(() => {})
        const message = error instanceof Error ? error.message : String(error)
        throw Error(`${message}\n\nBatch ini dibatalkan.${restoredDisk ? " File di Sandbox sudah dikembalikan ke kondisi sebelumnya; kirim ulang hanya perbaikannya." : " File di Sandbox GAGAL dikembalikan otomatis; timpa file yang bermasalah."}`)
      }
    },
  )
  server.registerTool(
    "run_preview_command",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      description:
        "Run a safe allowlisted command inside the active preview Sandbox: run `typecheck`, `lint`, `test`, or `build`.",
      inputSchema: {
        ...selector,
        action: z.enum(["typecheck", "lint", "test", "build"]),
      },
    },
    async ({ action, ...input }) => {
      const { s } = await current(input)
      const box = await sessionSandbox(s)
      const cmdMap: Record<"typecheck" | "lint" | "test" | "build", string> = {
        typecheck: typecheckCommand(60),
        lint: npmScriptCommand("lint", 60),
        test: npmScriptCommand("test", 60),
        build: npmScriptCommand("build", 80),
      }
      const res = await box.runCommand({ cmd: "sh", args: ["-c", cmdMap[action]] })
      return result({
        ok: res.exitCode === 0,
        action,
        exitCode: res.exitCode,
        revision: s.revision,
        output: (await res.stdout()).trim(),
      })
    },
  )
  server.registerTool("save_preview_changes", { annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, description: "Save the current revision to its source history. Workspace production releases are made from Infrastructure → Hosting.", inputSchema: { ...selector, expectedSourceVersion: z.string() } }, async ({ expectedSourceVersion, ...input }) => {
    const t = await template(input, true)
    const s = await lookup(t.id)
    // An expired session keeps its edited files in the DB, so they can still be saved.
    if (!s || s.status !== "ready" || (!active(s) && !s.dirty)) throw Error("Preview is not ready")
    if (expectedSourceVersion !== s.sourceVersion || expectedSourceVersion !== t.version) throw Error("CONFLICT: source version changed")
    if (!s.dirty) return result(describe(t.slug, s))
    if (workspace) {
      const files = parseFiles(s.files).map(f => ({ name: f.path, content: f.content, encoding: f.encoding ?? "utf-8" as const }))
      const { activeSchema } = await import("./site-schema-contract")
      const schemaSnapshot = await activeSchema(t.id, t.slug)
      const { buildManifest } = await import("./mcp-deployment-source")
      const updated = await db.$transaction(async tx => {
        const latest = await tx.mcpDeploymentSource.findFirst({ where: { tenantId: t.id }, orderBy: { createdAt: "desc" }, select: { id: true } })
        if ((latest?.id ?? "initial") !== expectedSourceVersion) throw Error("CONFLICT: workspace source changed")
        const revision = await tx.mcpDeploymentSource.create({ data: { tenantId: t.id, schemaSnapshot, deploymentId: "draft:" + s.id + ":" + s.revision, projectId: t.projectId, files, manifest: buildManifest(files) as unknown as object } })
        return tx.mcpPreviewSession.update({ where: { id: s.id, revision: s.revision, status: "ready", dirty: true }, data: { sourceVersion: revision.id, dirty: false } })
      }, { isolationLevel: "Serializable" })
      const { markBuildRunProgress } = await import("./mcp-build-run")
      await markBuildRunProgress(t.id, "saved")
      return result(describe(t.slug, updated))
    }
    const next = new Date(Math.max(Date.now(), t.sourceVersion.getTime() + 1))
    const files = parseFiles(s.files)
    const saved = await db.$transaction(async tx => {
      const updated = await tx.mcpPreviewSession.update({ where: { id: s.id, revision: s.revision, status: "ready", dirty: true }, data: { sourceVersion: next.toISOString(), dirty: false } })
      await tx.websiteTemplate.update({ where: { id: t.id, sourceVersion: t.sourceVersion, deletedAt: null }, data: { files, sourceVersion: next } })
      const schema = await tx.schemaTemplate.findUniqueOrThrow({ where: { id: t.schemaTemplateId }, select: { schema: true } })
      const latest = await tx.websiteTemplateVersion.aggregate({ where: { websiteTemplateId: t.id }, _max: { version: true } })
      const base = { websiteTemplateId: t.id, schema: schema.schema as object, changedBy: actor!()!.tokenName, tokenId: actor!()!.tokenId }
      if (!latest._max.version) await tx.websiteTemplateVersion.create({ data: { ...base, version: 1, files: parseFiles(t.files), summary: "Before preview edits" } })
      const version = (latest._max.version ?? 1) + 1
      await tx.websiteTemplateVersion.create({ data: { ...base, version, files, summary: "Saved preview changes" } })
      return { ...describe(t.slug, updated), version }
    })
    return result(saved)
  })
  server.registerTool("get_preview_logs", { annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, description: "Read the end of the preview's dev-server output (compile and runtime errors) and of its dependency install. Check this whenever a page renders an error or blank after apply_preview_changes.", inputSchema: selector }, async input => {
    const t = await template(input)
    return result(await getPreviewLogsCore(t))
  })
  server.registerTool(
    "verify_preview_build",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      description:
        "Run TypeScript check (tsc --noEmit), HTTP route smoke tests, AND live HTML/DOM visual health inspection (stylesheet loaded, landmarks/section depth, SEO title/meta, broken images, unrendered HTML tags, placeholder text) inside the active preview Sandbox before calling save_preview_changes.",
      inputSchema: {
        ...selector,
        paths: z.array(z.string().startsWith("/")).max(10).default(["/"]),
        notFoundPaths: z.array(z.string().startsWith("/")).max(5).optional().describe("Routes that must answer HTTP 404, e.g. ['/halaman-tidak-ada']. Do not put them in paths."),
        expectText: z.array(z.object({ path: z.string().startsWith("/"), text: z.string().min(1).max(200) })).max(10).optional().describe("Text that must appear in a page's HTML, e.g. [{ path: '/dokter', text: 'dr.' }]. Proves a list shows real data instead of an empty state. The path must also be in paths."),
      },
    },
    async ({ paths, notFoundPaths = [], expectText: expectList = [], ...input }) => {
      const expectText = Object.fromEntries(expectList.map((e) => [e.path, e.text]))
      const { s } = await current(input)
      const box = await sessionSandbox(s)
      const tsc = await box.runCommand({ cmd: "sh", args: ["-c", typecheckCommand(40)] })
      const tscOut = await tsc.stdout()
      const routesScript = `const paths=${JSON.stringify(paths)};const missing=${JSON.stringify(notFoundPaths)};const expectText=${JSON.stringify(expectText)};(async()=>{const out=[];for(const p of missing){try{const r=await fetch('http://127.0.0.1:3000'+p);out.push({path:p,status:r.status,ok:r.status===404,expectedStatus:404,visualIssues:r.status===404?[]:['Seharusnya 404, tetapi mengembalikan HTTP '+r.status]})}catch(e){out.push({path:p,status:0,ok:false,expectedStatus:404,error:String(e),visualIssues:['Route tidak dapat diakses: '+String(e)]})}}for(const p of paths){try{const r=await fetch('http://127.0.0.1:3000'+p);const t=await r.text();const ct=r.headers.get('content-type')||'';if(!/html/i.test(ct)&&!/^\\s*<(!doctype|html)/i.test(t)){out.push({path:p,status:r.status,ok:r.ok,bytes:t.length,contentType:ct,visualIssues:[]});continue}const ok=r.ok&&!/__next_error__|Application error: a server-side exception/i.test(t);const hasStylesheet=/<link[^>]+rel=["']stylesheet["']|<style\\b/i.test(t);const titleMatch=t.match(/<title[^>]*>([^<]+)<\\/title>/i);const hasTitle=Boolean(titleMatch&&titleMatch[1].trim().length>0);const hasMetaDescription=/<meta[^>]+name=["']description["'][^>]+content=["'][^"']+/i.test(t);const hasHeader=/<header\\b/i.test(t);const hasMain=/<main\\b/i.test(t);const hasFooter=/<footer\\b/i.test(t);const sectionCount=(t.match(/<section\\b/gi)||[]).length;const visibleText=t.replace(/<script[\\s\\S]*?<\\/script>/gi,' ').replace(/<style[\\s\\S]*?<\\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/\\s+/g,' ').trim();const rawHtmlLeak=/&lt;(p|strong|em|ul|ol|li|h[1-6]|div|br)\\b/i.test(t);const hasPlaceholderText=/lorem ipsum|via\\.placeholder\\.com|placeholder\\.com/i.test(visibleText);const imgMatches=[...t.matchAll(/<img\\b[^>]*>/gi)];const imgSrcs=[];let imagesMissingAlt=0;for(const m of imgMatches){const tag=m[0];if(!/\\balt\\s*=\\s*["'][^"']*["']/i.test(tag))imagesMissingAlt++;const sm=tag.match(/\\bsrc\\s*=\\s*["']([^"']+)["']/i);if(sm&&sm[1]&&!sm[1].startsWith('data:'))imgSrcs.push(sm[1].replace(/&(amp|#38|#x26);/gi,'&'));}const uniqueImgs=[...new Set(imgSrcs)].slice(0,8);const brokenImageUrls=[];for(const src of uniqueImgs){try{const u=src.startsWith('http')?src:'http://127.0.0.1:3000'+(src.startsWith('/')?src:'/'+src);const ir=await fetch(u,{method:'GET',signal:AbortSignal.timeout(4000)});if(!ir.ok)brokenImageUrls.push(src+' (HTTP '+ir.status+')');}catch{brokenImageUrls.push(src+' (unreachable)');}}const visualIssues=[];if(!hasStylesheet)visualIssues.push('Stylesheet tidak terdeteksi di HTML');if(!hasTitle)visualIssues.push('Tag <title> kosong');if(!hasMetaDescription)visualIssues.push('Meta description belum diisi');if(visibleText.length<120)visualIssues.push('Konten teks terlihat sangat minim ('+visibleText.length+' karakter) — kemungkinan halaman kosong atau gagal fetch CMS');if(rawHtmlLeak)visualIssues.push('Tag HTML mentah (&lt;p&gt;/&lt;strong&gt;) terdeteksi di teks — field richText dirender sebagai string biasa, bukan sanitized HTML');if(hasPlaceholderText)visualIssues.push('Teks/URL placeholder (Lorem ipsum / placeholder.com) masih muncul');if(brokenImageUrls.length>0)visualIssues.push('Gambar broken: '+brokenImageUrls.join(', '));const norm=(s)=>s.replace(/&nbsp;|&#160;/gi,' ').replace(/&quot;/gi,'"').replace(/&#x27;|&#39;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&amp;/gi,'&').replace(/\\s+/g,' ').trim();const plain=norm(t.replace(/<script[\\s\\S]*?<\\/script>/gi,' ').replace(/<style[\\s\\S]*?<\\/style>/gi,' ').replace(/<!--[\\s\\S]*?-->/g,'').replace(/<[^>]+>/g,' '));const textOk=!expectText[p]||t.includes(expectText[p])||plain.includes(norm(expectText[p]));if(!textOk)visualIssues.push('Teks yang diharapkan tidak ditemukan: '+expectText[p]);out.push({path:p,status:r.status,ok:ok&&textOk,bytes:t.length,...(expectText[p]?{expectText:{text:expectText[p],found:textOk}}:{}),redirectedTo:r.redirected?r.url.replace('http://127.0.0.1:3000',''):undefined,visualHealth:{hasStylesheet,hasTitle,hasMetaDescription,hasHeader,hasMain,hasFooter,sectionCount,visibleTextLength:visibleText.length,imageCount:imgMatches.length,imagesMissingAlt,brokenImageUrls,rawHtmlLeak,hasPlaceholderText},visualIssues})}catch(e){out.push({path:p,status:0,ok:false,error:String(e),visualIssues:['Route tidak dapat diakses: '+String(e)]})}}console.log(JSON.stringify(out))})()`
      const probe = await box.runCommand("node", ["-e", routesScript])
      let routes: Array<{
        path: string
        status: number
        ok: boolean
        bytes?: number
        error?: string
        visualHealth?: Record<string, unknown>
        visualIssues?: string[]
      }> = []
      try { routes = JSON.parse((await probe.stdout()).trim() || "[]") } catch {}
      const typecheckPassed = tsc.exitCode === 0
      const routesPassed = routes.length > 0 && routes.every(r => r.ok)
      const allVisualIssues = routes.flatMap((r) => (r.visualIssues ?? []).map((issue) => `${r.path}: ${issue}`))
      return result({
        revision: s.revision,
        passed: typecheckPassed && routesPassed,
        typecheckPassed,
        typecheckOutput: tscOut.trim(),
        routes,
        visualIssues: allVisualIssues,
        visualClean: allVisualIssues.length === 0,
      })
    },
  )
  server.registerTool(
    "capture_preview_screenshot",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      description: "Take a screenshot of a page to check how it looks. Needs an active preview: the browser runs inside its Sandbox. The first call installs the browser and takes longer." + (workspace ? "" : " source: \"demo\" captures the deployed demo instead of the preview."),
      inputSchema: {
        ...selector,
        path: z.string().max(1500).regex(/^\/(?!\/)[^\\#\s]*$/, "Expected a same-site path beginning with /").default("/"),
        viewport: z.enum(["desktop", "mobile"]).default("desktop"),
        fullPage: z.boolean().default(false).describe("Capture the whole page, up to 4000px tall."),
        ...(workspace ? {} : { source: z.enum(["preview", "demo"]).default("preview") }),
      },
    },
    async ({ path = "/", viewport = "desktop", fullPage = false, ...rest }) => {
      const { source = "preview", ...input } = rest as { source?: "preview" | "demo"; templateId?: string; siteId?: string }
      const { t, s } = await current(input)
      const box = await sessionSandbox(s)
      let base = "http://127.0.0.1:3000"
      if (source === "demo" && !workspace) {
        const template = await db.websiteTemplate.findFirst({ where: { id: t.id, deletedAt: null }, select: { demoUrl: true } })
        if (!template?.demoUrl) throw Error("This template has no deployed demo yet.")
        base = template.demoUrl.replace(/\/$/, "")
      }
      const install = await box.runCommand({ cmd: "sh", args: ["-c", SCREENSHOT_INSTALL] })
      if (install.exitCode !== 0) throw Error("Could not install the screenshot browser:\n" + (await install.stdout()))
      const size = SCREENSHOT_VIEWPORTS[viewport as keyof typeof SCREENSHOT_VIEWPORTS]
      const shot = await box.runCommand({ cmd: "node", args: ["-e", SCREENSHOT_SCRIPT], env: {
        SHOT_URL: base + path, SHOT_WIDTH: String(size.width), SHOT_HEIGHT: String(size.height), SHOT_FULL: fullPage ? "1" : "0",
      } })
      if (shot.exitCode !== 0) throw Error("Screenshot failed: " + (await shot.stderr()).slice(-2000))
      const { status, height, image } = JSON.parse(await shot.stdout()) as { status: number; height: number; image: string }
      return { content: [
        { type: "image" as const, data: image, mimeType: "image/jpeg" },
        { type: "text" as const, text: JSON.stringify({ path, source, viewport, width: size.width, height, status }) },
      ] }
    },
  )
  server.registerTool(
    "send_preview_request",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      description:
        "Send a request to the site running in the active preview, from inside its Sandbox: test forms, Server Actions, member login and redirects, which the public preview URL does not accept (GET only). " +
        "With `form`, the page at `path` is loaded, its form (`formIndex`, default the first) is read including hidden Server Action fields, your values are filled in, and it is submitted like a browser would. " +
        "Redirects are not followed: `location` says where it goes. Pass the returned `cookies` to the next call to stay signed in. Submissions write to the demo workspace like a real visitor would.",
      inputSchema: {
        ...selector,
        path: z.string().max(1500).regex(/^\/(?!\/)[^\\#\s]*$/, "Expected a same-site path beginning with /"),
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET").describe("Ignored with form: the form's own method is used."),
        form: z.record(z.string(), z.string()).optional().describe("Field values to fill into the page's form, e.g. { nama: 'Budi', email: 'budi@contoh.id' }."),
        formIndex: z.number().int().min(0).max(20).optional(),
        json: z.unknown().optional().describe("JSON body for a route handler (instead of form)."),
        cookies: z.record(z.string(), z.string()).optional().describe("Cookies from an earlier call's result."),
        expectText: z.string().max(200).optional().describe("Report whether this text appears in the response."),
      },
    },
    async ({ path, method = "GET", form, formIndex, json, cookies, expectText, ...input }) => {
      const { s } = await current(input)
      const box = await sessionSandbox(s)
      const spec = { path, method, form, formIndex, json, cookies, expectText }
      const run = await box.runCommand({ cmd: "node", args: ["-e", PREVIEW_REQUEST_SCRIPT], env: { REQ_SPEC: JSON.stringify(spec) } })
      if (run.exitCode !== 0) throw Error("Request failed: " + (await run.stderr()).slice(-2000))
      return result(JSON.parse(await run.stdout()))
    },
  )
  server.registerTool("extend_preview", { annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, description: "Keep an active preview running for another 30 minutes from now. Call it before expiresAt during a long edit session; an expired session with unsaved edits can still be saved, and start_preview resumes it.", inputSchema: selector }, async input => {
    const t = await template(input, true)
    return result(await extendPreviewCore(t))
  })
  server.registerTool("stop_preview", { annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }, description: "Stop a preview. Unsaved edits require discardChanges.", inputSchema: { ...selector, discardChanges: z.boolean().optional() } }, async ({ discardChanges, ...input }) => {
    const t = await template(input, true)
    return result(await stopPreviewCore(t, workspace ? "with stop_preview" : `with stop_preview by token '${actor?.()?.tokenName ?? "unknown"}'`, Boolean(discardChanges)))
  })
}
