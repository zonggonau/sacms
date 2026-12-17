/**
 * Vercel REST API Client
 * Handles deployments, custom domains, and DNS configuration for tenant frontends deployed to Vercel
 * Docs: https://vercel.com/docs/rest-api
 */

import { createHash } from "crypto"
import { getPlatformSettings } from "./settings"
import { isMockAllowed, requireCredentialOutsideMock } from "./dev-mode"
import { ROOT_DOMAIN } from "./portal-urls"
import { stripWrapperPrefix, findInvalidBinaryAssets } from "./infrastructure/deployment-source-guard"

const VERCEL_API_BASE = "https://api.vercel.com"
const VERCEL_API_TIMEOUT_MS = 30_000
const VERCEL_DEPLOY_TIMEOUT_MS = 60_000
const DEPLOYMENT_FILE_FETCH_CONCURRENCY = 8

function vercelFetch(url: string, init: RequestInit = {}, timeoutMs = VERCEL_API_TIMEOUT_MS): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(timeoutMs),
  })
}

/**
 * Shared root for every tenant's auto-assigned SaCMS-branded subdomain
 * (`<tenantSlug>.sites.sacms.cloud`) — a dedicated label under the main
 * domain, deliberately NOT the bare apex (`sacms.cloud` itself already
 * serves the main SaCMS app via Caddy on the production VPS; pointing a
 * wildcard at Vercel for the apex or an existing subdomain like cms./
 * admin. would break that). Requires a one-time wildcard DNS record
 * (`*.sites.sacms.cloud` CNAME -> cname.vercel-dns.com) and `sacms.cloud`
 * registered as a Team domain in Vercel — both set up once outside this
 * codebase, not something any API call here can create.
 */
const BRANDED_SUBDOMAIN_ROOT = `sites.${ROOT_DOMAIN}`

export async function getVercelToken(): Promise<string> {
  try {
    const settings = await getPlatformSettings()
    if (settings?.vercelAccessToken?.trim()) {
      return settings.vercelAccessToken.trim()
    }
  } catch {}
  return (process.env.VERCEL_ACCESS_TOKEN || process.env.VERCEL_API_TOKEN || "").trim()
}

/** Same Settings-DB-first, env-fallback resolution as `getVercelToken` — set
 *  from Admin > Settings > Mesin AI, or `VERCEL_TEAM_ID` in `.env`/the
 *  container's environment either way, local or production. */
export async function getVercelTeamId(): Promise<string> {
  try {
    const settings = await getPlatformSettings()
    if (settings?.vercelTeamId?.trim()) {
      return settings.vercelTeamId.trim()
    }
  } catch {}
  return (process.env.VERCEL_TEAM_ID || "").trim()
}

// Order matters: meta-frameworks also depend on vite, so they come first.
const FRAMEWORK_BY_DEPENDENCY: [string, string][] = [
  ["next", "nextjs"],
  ["nuxt", "nuxtjs"],
  ["astro", "astro"],
  ["@sveltejs/kit", "sveltekit"],
  ["@remix-run/dev", "remix"],
  ["gatsby", "gatsby"],
  ["vite", "vite"],
]

/** Hosting preset for a source bundle, read from its package.json. `null` is a plain or static site. */
export function detectFramework(files: { name: string; content: string }[]): string | null {
  const manifest = files.find((f) => f.name.replace(/^\/+/, "") === "package.json")
  if (!manifest) return null
  try {
    const pkg = JSON.parse(manifest.content)
    const deps = { ...pkg.dependencies, ...pkg.devDependencies }
    return FRAMEWORK_BY_DEPENDENCY.find(([name]) => name in deps)?.[1] ?? null
  } catch {
    return null
  }
}

/** Provision an empty project for a target that has never been deployed. */
export async function createTargetProject(name: string, teamId: string, token: string): Promise<string> {
  const response = await vercelFetch(`${VERCEL_API_BASE}/v11/projects?teamId=${encodeURIComponent(teamId)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
    redirect: "error",
  })
  if (!response.ok) throw Error(`Vercel gagal membuat proyek ${name} di team ${teamId} (HTTP ${response.status}).`)
  const project = await response.json()
  if (typeof project.id !== "string" || !project.id.startsWith("prj_") || project.accountId !== teamId) {
    throw Error("Vercel mengembalikan identitas proyek yang tidak sesuai.")
  }
  return project.id
}

async function getVercelHeaders() {
  const token = await getVercelToken()
  if (!token) throw new Error("VERCEL_ACCESS_TOKEN is not configured in settings or environment")
  return {
    "Authorization": `Bearer ${token}`,
    "Content-Type": "application/json"
  }
}

const VERCEL_SAFE_ID_RE = /^[a-zA-Z0-9._-]+$/
const VERCEL_SAFE_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

function assertSafeVercelId(value: string, label: string): string {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 128 || trimmed === "." || trimmed === ".." || !VERCEL_SAFE_ID_RE.test(trimmed)) {
    throw new Error(`Invalid Vercel ${label}`)
  }
  return encodeURIComponent(trimmed)
}

function assertSafeVercelDomain(domain: string): { normalized: string; encoded: string } {
  const normalized = domain.trim().toLowerCase()
  if (!normalized || normalized.length > 253 || !VERCEL_SAFE_DOMAIN_RE.test(normalized)) {
    throw new Error(`Invalid domain name: "${domain}"`)
  }
  return { normalized, encoded: encodeURIComponent(normalized) }
}

async function getTeamQuery() {
  const teamId = await getVercelTeamId()
  return teamId ? `?teamId=${encodeURIComponent(teamId)}` : ""
}

export interface VercelDeploymentFile {
  file: string
  data: string
  encoding?: "base64" | "utf-8"
}

export interface VercelDeploymentResult {
  id: string
  /** The best public URL to show a visitor — a custom/branded domain if one
   *  is attached, else the project's *.vercel.app alias. Prefer this one. */
  url: string
  /** The immutable per-build URL Vercel assigned THIS specific deployment
   *  (e.g. project-abc123-team.vercel.app) — distinct from `url` on
   *  purpose: it never changes as the project's production alias moves to
   *  a newer deploy, but it's gated by Vercel's "Vercel Authentication"
   *  deployment protection by default, so it's not safe to hand a visitor. */
  deploymentUrl?: string
  state: string
  projectId?: string
  projectName?: string
  /** true when VERCEL_ACCESS_TOKEN isn't configured and this is a fabricated,
   *  non-functional result — callers MUST surface this, never present it as a
   *  real deployment. */
  simulated?: boolean
  /** Echoes the `target` this was deployed with — "production" means it's
   *  already live (the old, pre-staged-rollout behavior); "staging" means
   *  it is NOT aliased to the production domain and needs an explicit
   *  promoteDeployment call before a visitor would ever see it. */
  target: "production" | "staging"
}

export interface VercelDomainResult {
  name: string
  cname?: string
  aValue?: string
  verified: boolean
  verificationRequired: boolean
  verificationRecords?: {
    type: string
    domain: string
    value: string
  }[]
  /** true when VERCEL_ACCESS_TOKEN isn't configured — see VercelDeploymentResult. */
  simulated?: boolean
}

/**
 * Create a deployment on Vercel from a set of files.
 *
 * `target` defaults to "staging" — a candidate deployment that gets its own
 * stable, immutable URL but is NOT aliased to the project's production
 * domain. A Vercel build succeeding only means the code compiled; it says
 * nothing about whether the deployed app actually serves correctly at
 * runtime (confirmed live: a rich-text patch reported READY while the
 * production domain itself returned HTTP 500 on every request). Promoting
 * a verified candidate to production is a separate, explicit step — see
 * `promoteDeployment` — so a broken deploy never reaches a real visitor
 * just because Vercel accepted the build.
 */
export async function deployToVercel(
  projectName: string,
  files: { name: string; content: string; encoding?: "utf-8" | "base64" }[],
  envVars?: Record<string, string>,
  /** Used to auto-attach `<subdomainLabel>.sites.sacms.cloud` to the
   *  project (see ensureBrandedSubdomain) — omit to skip that and fall
   *  back to the project's existing alias/custom domain/*.vercel.app only.
   *  The caller decides what this label actually is: a tenant's own
   *  randomly-generated publicSubdomainToken when one exists, else its
   *  plain slug (see deployTenantFrontend) — this function just attaches
   *  whatever string it's given, it has no opinion on which. */
  tenantSlug?: string,
  target: "production" | "staging" = "staging",
): Promise<VercelDeploymentResult> {
  const token = await getVercelToken()

  // Fallback for local dev without a token: fabricate a result so the flow is
  // exercisable end-to-end, but it MUST be flagged `simulated` — callers are
  // expected to reject/warn on this in any environment that isn't local dev,
  // rather than presenting it as a real deployment.
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    console.warn("[Vercel Client] VERCEL_ACCESS_TOKEN not set in settings or env. Simulating instant deployment.")
    const sanitizedName = projectName.toLowerCase().replace(/[^a-z0-9-]/g, "-")
    return {
      id: `dpl_${Date.now()}`,
      url: `https://${sanitizedName}.vercel.app`,
      state: "READY",
      projectId: `prj_${Date.now()}`,
      projectName: sanitizedName,
      simulated: true,
      target,
    }
  }

  const headers = await getVercelHeaders()
  const teamQuery = await getTeamQuery()

  const deployFiles: VercelDeploymentFile[] = files.map(f => ({
    file: f.name,
    data: f.content,
    // Per-file, defaulting to utf-8 for plain source — a caller sends
    // "base64" for binary assets (a PNG icon, a font, etc.) that it
    // base64-encoded itself, since JSON/MCP has no way to carry raw bytes.
    encoding: f.encoding || "utf-8"
  }))

  const body: Record<string, any> = {
    name: projectName.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
    files: deployFiles,
    projectSettings: {
      framework: detectFramework(files),
    },
    target,
  }

  if (envVars && Object.keys(envVars).length > 0) {
    body.env = envVars
  }

  const res = await vercelFetch(`${VERCEL_API_BASE}/v13/deployments${teamQuery}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  }, VERCEL_DEPLOY_TIMEOUT_MS)

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: res.statusText }))
    throw new Error(`Vercel deployment failed: ${error.error?.message || error.message || res.statusText}`)
  }

  const data = await res.json()
  // `data.url` is the unique per-deployment URL (the random-suffix hostname
  // like project-abc123-team.vercel.app) — Vercel's "Vercel Authentication"
  // deployment protection gates THAT hostname by default on every project
  // that has it enabled, even for a `target: "production"` deploy like this
  // one, and it doesn't even resolve publicly until the build finishes.
  // `data.alias` on THIS deploy-creation response is unreliable — empty
  // more often than not, since aliasing to the project's production domain
  // happens once the build is actually ready, which can race with this
  // response — so don't trust it. Ask the PROJECT for its own stable
  // alias list instead (custom domain if attached, else the default
  // <project>.vercel.app), same as every later deploy will have; that's
  // the one link safe to hand back as "where to see this live". Attach
  // this tenant's branded subdomain first (best-effort, idempotent) so a
  // brand-new project shows it immediately instead of only from the next
  // deploy onward.
  if (data.projectId && tenantSlug && target === "production") {
    await ensureBrandedSubdomain(data.projectId, tenantSlug)
  }
  const deploymentUrl = data.url ? `https://${data.url}` : undefined
  // For a staging candidate, the project's current primary domain still
  // points at whatever was LAST promoted — reporting it as `url` here would
  // misleadingly suggest THIS deploy is what a visitor now sees. Only a
  // production-target deploy (the pre-staged-rollout behavior, still used
  // by rollback_website) resolves `url` to the public alias; otherwise
  // `url` is this candidate's own immutable hostname.
  let url: string
  if (target === "production") {
    const publicUrl = data.projectId ? await getProjectPrimaryDomain(data.projectId) : null
    const fallbackAlias: string | undefined = Array.isArray(data.alias) ? data.alias[0] : undefined
    url = publicUrl || (fallbackAlias ? `https://${fallbackAlias}` : (deploymentUrl || ""))
  } else {
    url = deploymentUrl || ""
  }
  return {
    id: data.id,
    url,
    deploymentUrl,
    state: data.readyState || data.state || "BUILDING",
    projectId: data.projectId,
    projectName: data.name,
    target,
  }
}

/**
 * Re-run the project's most recent production deployment — exactly what
 * clicking "Redeploy" in the Vercel dashboard does: a fresh build of the
 * same source, with no file re-upload needed, picking up whatever the
 * Project's current env vars are. Needed because `add_deployment_env`/the
 * Environment tab can only change a Vercel PROJECT's stored env vars; an
 * already-live deployment keeps running with whatever was baked into it at
 * build time until something triggers a new build.
 *
 * Explicitly passes `env` on the redeploy request rather than trusting
 * Vercel to re-read the project's live env store for an inherited
 * redeploy — the create-deployment docs only promise env vars are
 * "inherited from the original unless explicitly overridden", which reads
 * as "frozen at the original deployment" rather than "always live", so this
 * passes the just-resolved values explicitly to guarantee they win.
 */
/**
 * Resolve the most recent production deployment for a project — shared by
 * `redeployLatest` (needs to throw with a specific message when there's
 * none) and `getLatestDeployment` below (used by the MCP
 * get_deployment_status/get_deployment_source fallback for when a caller
 * doesn't have a deploymentId handy, e.g. a lost deploy_to_sacms response).
 */
async function fetchLatestProductionDeployment(
  projectId: string,
  readyOnly = false,
): Promise<{ uid: string; url?: string; readyState?: string } | null> {
  const headers = await getVercelHeaders()
  const teamId = await getVercelTeamId()
  const listParams = new URLSearchParams({ projectId, target: "production", limit: "1" })
  if (readyOnly) listParams.set("state", "READY")
  if (teamId) listParams.set("teamId", teamId)
  const listRes = await vercelFetch(`${VERCEL_API_BASE}/v7/deployments?${listParams.toString()}`, { headers })
  if (!listRes.ok) {
    const error = await listRes.json().catch(() => ({ message: listRes.statusText }))
    throw new Error(`Gagal mengambil riwayat deployment dari Vercel: ${error.error?.message || error.message || listRes.statusText}`)
  }
  const listData = await listRes.json().catch(() => ({}))
  const latest = Array.isArray(listData.deployments) ? listData.deployments[0] : null
  return latest?.uid ? latest : null
}

/** null means the provider could not confirm the current state. */
export async function hasReadyProduction(projectId: string): Promise<boolean | null> {
  if (!await getVercelToken()) return null
  try {
    return Boolean(await fetchLatestProductionDeployment(projectId, true))
  } catch {
    return null
  }
}

/**
 * Read-only counterpart to `redeployLatest`'s own lookup — lets a caller
 * find "the current deployment" for a project without needing a
 * deploymentId at all. Never throws: returns `null` on any failure
 * (no token, no previous deployment, Vercel API error) so callers can
 * treat it as "nothing to report" rather than a hard error.
 *
 * Returns BOTH urls, deliberately not collapsed into one `url` field (see
 * chatgpt1.md's P0 finding): `deploymentUrl` is this specific build's own
 * immutable hostname, `productionUrl` is the project's actual public
 * domain — the two can differ, and a caller that only sees one tends to
 * hand a visitor a deployment-protection-gated link by mistake.
 */
export async function getLatestDeployment(
  projectId: string,
): Promise<{ id: string; deploymentUrl: string; productionUrl: string | null; state: string } | null> {
  const token = await getVercelToken()
  if (!token) return null
  try {
    const latest = await fetchLatestProductionDeployment(projectId)
    if (!latest) return null
    const productionUrl = await getProjectPrimaryDomain(projectId)
    return {
      id: latest.uid,
      deploymentUrl: latest.url ? `https://${latest.url}` : "",
      productionUrl,
      state: latest.readyState || "UNKNOWN",
    }
  } catch {
    return null
  }
}

export async function redeployLatest(
  projectId: string,
  projectName: string,
  envVars?: Record<string, string>,
): Promise<VercelDeploymentResult> {
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    const sanitizedName = projectName.toLowerCase().replace(/[^a-z0-9-]/g, "-")
    return {
      id: `dpl_${Date.now()}`,
      url: `https://${sanitizedName}.vercel.app`,
      state: "READY",
      projectId,
      projectName: sanitizedName,
      simulated: true,
      target: "production",
    }
  }

  const headers = await getVercelHeaders()

  const latest = await fetchLatestProductionDeployment(projectId)
  if (!latest) {
    throw new Error("Belum ada deployment sebelumnya untuk di-redeploy. Deploy terlebih dahulu lewat deploy_to_sacms.")
  }

  const body: Record<string, any> = {
    name: projectName.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
    project: projectId,
    deploymentId: latest.uid,
    target: "production",
  }
  if (envVars && Object.keys(envVars).length > 0) body.env = envVars

  const res = await vercelFetch(`${VERCEL_API_BASE}/v13/deployments${await getTeamQuery()}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }, VERCEL_DEPLOY_TIMEOUT_MS)

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: res.statusText }))
    throw new Error(`Redeploy gagal: ${error.error?.message || error.message || res.statusText}`)
  }

  const data = await res.json()
  const publicUrl = data.projectId ? await getProjectPrimaryDomain(data.projectId) : null
  const fallbackAlias: string | undefined = Array.isArray(data.alias) ? data.alias[0] : undefined
  const deploymentUrl = data.url ? `https://${data.url}` : undefined
  return {
    id: data.id,
    url: publicUrl || (fallbackAlias ? `https://${fallbackAlias}` : (deploymentUrl || "")),
    deploymentUrl,
    state: data.readyState || data.state || "BUILDING",
    projectId: data.projectId || projectId,
    projectName: data.name,
    target: "production",
  }
}

/**
 * Get deployment status by id. Returns both `deploymentUrl` (this build's
 * own immutable, protection-gated hostname) and `productionUrl` (the
 * project's real public domain, resolved separately) — collapsing these
 * into one `url` field was the exact P0 bug chatgpt1.md flagged: a caller
 * that only saw one couldn't tell whether it was looking at something a
 * real visitor can open or not.
 */
export async function getDeploymentStatus(
  deploymentId: string,
): Promise<{ state: string; deploymentUrl: string; productionUrl: string | null; projectId?: string; simulated?: boolean }> {
  const safeDeploymentId = assertSafeVercelId(deploymentId, "deploymentId")
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return { state: "READY", deploymentUrl: `https://sacms-site.vercel.app`, productionUrl: null, simulated: true }
  }

  const res = await vercelFetch(`${VERCEL_API_BASE}/v13/deployments/${safeDeploymentId}${await getTeamQuery()}`, {
    headers: await getVercelHeaders()
  })

  if (!res.ok) throw new Error("Failed to get deployment status")
  const data = await res.json()
  const projectId: string | undefined = data.projectId || undefined
  const productionUrl = projectId ? await getProjectPrimaryDomain(projectId) : null
  return {
    state: data.readyState || data.state || "BUILDING",
    deploymentUrl: data.url ? `https://${data.url}` : "",
    productionUrl,
    projectId,
  }
}

interface VercelFileNode {
  name: string
  type: "file" | "directory" | "lambda"
  uid?: string
  size?: number
  children?: VercelFileNode[]
}

const SKIP_DEPLOYMENT_DIRS = new Set(["node_modules", ".git", ".next", ".vercel"])
// Large non-source media only — a lockfile (package-lock.json, bun.lockb,
// yarn.lock, pnpm-lock.yaml) used to be skipped here too on the theory that
// it's "build noise, never meaningful to round-trip". Confirmed live by a
// real ChatGPT test (chatgpt1.md) that this was wrong: a revision deploy
// that reads this back and redeploys it needs the EXACT lockfile the
// original build used, not a freshly regenerated one that may resolve
// different dependency versions — so lockfiles are no longer skipped.
const SKIP_DEPLOYMENT_EXT_RE = /\.(mp4|mov|avi|mp3|zip|pdf)$/i
const MAX_DEPLOYMENT_FILE_BYTES = 2 * 1024 * 1024

// Vercel's deployment-files CONTENT endpoint (v7/.../files/{uid}) always
// base64-encodes `data` regardless of the underlying file's real type —
// confirmed live (chatgpt2.md): a PNG icon, theme.js, AND package-lock.json
// all came back with `encoding: "base64"`. Trusting that label at face
// value (as this used to) leaves genuinely textual files unreadable
// (base64 instead of real source) and reports binary files' SIZE/checksum
// against the inflated base64 TEXT instead of their real bytes. Decode
// first, unconditionally, then decide for ourselves whether the real bytes
// are text or genuinely binary.
const KNOWN_BINARY_EXT_RE = /\.(png|jpe?g|gif|webp|ico|bmp|woff2?|ttf|eot|otf|pdf|zip|gz|tgz|tar|mp4|mov|avi|mp3|wav|lockb)$/i

function isTextFile(path: string, bytes: Buffer): boolean {
  if (KNOWN_BINARY_EXT_RE.test(path)) return false
  // Valid-UTF-8 check via round-trip: decoding invalid bytes replaces them
  // with U+FFFD rather than throwing, so re-encoding and comparing against
  // the original bytes is what actually detects corruption/binary data.
  const text = bytes.toString("utf-8")
  return Buffer.from(text, "utf-8").equals(bytes)
}

/**
 * Reads back the actual files of a deployment — the one thing the MCP
 * deploy tools never exposed before: `deploy_to_sacms` only ever pushed
 * `files[]` to Vercel, it never persisted them anywhere in SaCMS's own DB,
 * so an agent asked to make a targeted revision ("ubah warna header") had
 * no way to recover the current source once it fell out of its own
 * conversation context. Vercel already stores the exact files it was given
 * (same `{name, content}` shape `deployToVercel` uploads), so this just
 * reads them back via Vercel's own deployment-files API instead of SaCMS
 * inventing a second copy to keep in sync. Each file's own `encoding` (as
 * Vercel reports it — "base64" for binary assets, otherwise plain text) is
 * preserved so a caller can redeploy the exact same set, PNG icons and all,
 * via deploy_to_sacms's matching per-file `encoding`.
 *
 * Best-effort per file: an individual file that fails to fetch is reported
 * in `skipped` rather than failing the whole read, as are large non-source
 * media and anything over the per-file size cap (reading back a
 * multi-megabyte video isn't what this is for) — lockfiles are NOT skipped,
 * see the comment on SKIP_DEPLOYMENT_EXT_RE. Each returned file also
 * carries its real byte `size` and a sha256 `checksum` of those real bytes
 * (not of Vercel's base64 text — see KNOWN_BINARY_EXT_RE's comment), so a
 * caller can confirm a deploy → read-back → redeploy cycle produced
 * byte-identical files.
 */
export async function getDeploymentFiles(
  deploymentId: string,
  maxFiles = 100,
): Promise<{ files: { name: string; content: string; encoding: "utf-8" | "base64"; size: number; checksum: string }[]; skipped: string[]; truncated: boolean; invalidAssets: string[] }> {
  const token = await getVercelToken()
  if (!token) return { files: [], skipped: [], truncated: false, invalidAssets: [] }

  const headers = await getVercelHeaders()
  const teamQuery = await getTeamQuery()

  const safeDeploymentId = assertSafeVercelId(deploymentId, "deploymentId")
  const treeRes = await vercelFetch(`${VERCEL_API_BASE}/v6/deployments/${safeDeploymentId}/files${teamQuery}`, { headers })
  if (!treeRes.ok) {
    const error = await treeRes.json().catch(() => ({ message: treeRes.statusText }))
    throw new Error(`Gagal mengambil daftar file deployment dari Vercel: ${error.error?.message || error.message || treeRes.statusText}`)
  }
  const tree: VercelFileNode[] = await treeRes.json().catch(() => [])

  const leaves: { path: string; uid: string; size?: number }[] = []
  const walk = (nodes: VercelFileNode[], prefix: string) => {
    for (const node of nodes) {
      if (!node?.name) continue
      const path = prefix ? `${prefix}/${node.name}` : node.name
      if (node.type === "directory") {
        if (SKIP_DEPLOYMENT_DIRS.has(node.name)) continue
        if (node.children) walk(node.children, path)
      } else if (node.type === "file" && node.uid) {
        leaves.push({ path, uid: node.uid, size: node.size })
      }
    }
  }
  walk(Array.isArray(tree) ? tree : [], "")

  // Strip a wrapper directory ahead of the real project root, proven only
  // by package.json's own location — see deployment-source-guard.ts. A
  // leaf outside the detected root is dropped into `skipped` rather than
  // kept at its original, structurally-wrong path.
  const { leaves: rootedLeaves, dropped: wrapperDropped } = stripWrapperPrefix(leaves)

  const files: { name: string; content: string; encoding: "utf-8" | "base64"; size: number; checksum: string }[] = []
  const skipped: string[] = [...wrapperDropped]
  let truncated = false

  const eligibleLeaves: { path: string; uid: string; size?: number }[] = []
  for (const leaf of rootedLeaves) {
    if (SKIP_DEPLOYMENT_EXT_RE.test(leaf.path)) {
      skipped.push(leaf.path)
      continue
    }
    if (typeof leaf.size === "number" && leaf.size > MAX_DEPLOYMENT_FILE_BYTES) {
      skipped.push(leaf.path)
      continue
    }
    eligibleLeaves.push(leaf)
  }

  // Fetch file contents in bounded parallel batches while enforcing maxFiles
  // and post-decode byte size limits (guards against omitted/misreported leaf.size).
  for (let i = 0; i < eligibleLeaves.length; i += DEPLOYMENT_FILE_FETCH_CONCURRENCY) {
    if (files.length >= maxFiles) {
      truncated = true
      break
    }
    const remainingSlots = maxFiles - files.length
    const batch = eligibleLeaves.slice(i, i + Math.min(DEPLOYMENT_FILE_FETCH_CONCURRENCY, remainingSlots))
    const batchResults = await Promise.all(
      batch.map(async (leaf) => {
        try {
          const safeLeafUid = assertSafeVercelId(leaf.uid, "file uid")
          const fileRes = await vercelFetch(`${VERCEL_API_BASE}/v7/deployments/${safeDeploymentId}/files/${safeLeafUid}${teamQuery}`, { headers })
          if (!fileRes.ok) return { ok: false as const, path: leaf.path }
          const data = await fileRes.json().catch(() => null)
          const raw = typeof data?.data === "string" ? data.data : null
          if (raw === null) return { ok: false as const, path: leaf.path }
          const bytes = data.encoding === "base64" ? Buffer.from(raw, "base64") : Buffer.from(raw, "utf-8")
          if (bytes.length > MAX_DEPLOYMENT_FILE_BYTES) {
            return { ok: false as const, path: leaf.path }
          }
          const isText = isTextFile(leaf.path, bytes)
          const encoding: "utf-8" | "base64" = isText ? "utf-8" : "base64"
          const content = isText ? bytes.toString("utf-8") : bytes.toString("base64")
          return {
            ok: true as const,
            file: {
              name: leaf.path,
              content,
              encoding,
              size: bytes.length,
              checksum: createHash("sha256").update(bytes).digest("hex"),
            },
          }
        } catch {
          return { ok: false as const, path: leaf.path }
        }
      }),
    )

    for (const r of batchResults) {
      if (r.ok) {
        files.push(r.file)
      } else {
        skipped.push(r.path)
      }
    }

    if (files.length >= maxFiles && i + batch.length < eligibleLeaves.length) {
      truncated = true
      break
    }
  }

  // Catches a corrupted binary asset that still returned HTTP 200 (chatgpt3.md:
  // an icon whose bytes don't match its own PNG/JPEG/GIF/ICO signature) —
  // a read containing one of these must not be auto-imported as trustworthy.
  const invalidAssets = findInvalidBinaryAssets(files)

  return { files, skipped, truncated, invalidAssets }
}

/**
 * Reads a deployment's build log output — the diagnostic an agent needs
 * when `get_deployment_status` comes back ERROR: deploy_to_sacms succeeding
 * only means Vercel ACCEPTED the source, not that the build itself passed.
 * Returns every log line plus a filtered `errorLines` subset (heuristic:
 * lines mentioning "error"/"fail"/"exception") so an agent doesn't have to
 * scroll a wall of build output to find the actual cause. Never throws for
 * "no logs yet" (an empty array is a valid, meaningful result for a build
 * that's still queued) — only a genuine Vercel API failure throws.
 */
export async function getDeploymentBuildLogs(
  deploymentId: string,
  limit = 200,
): Promise<{ lines: string[]; errorLines: string[] }> {
  const safeDeploymentId = assertSafeVercelId(deploymentId, "deploymentId")
  const token = await getVercelToken()
  if (!token) return { lines: [], errorLines: [] }

  const headers = await getVercelHeaders()
  const teamParam = (await getTeamQuery()).replace("?", "&")

  const res = await vercelFetch(`${VERCEL_API_BASE}/v2/deployments/${safeDeploymentId}/events?limit=${limit}${teamParam}`, { headers })
  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: res.statusText }))
    throw new Error(`Gagal mengambil build log dari Vercel: ${error.error?.message || error.message || res.statusText}`)
  }
  const events = await res.json().catch(() => [])

  const lines: string[] = []
  for (const ev of Array.isArray(events) ? events : []) {
    const text = ev?.payload?.text ?? ev?.text
    if (typeof text === "string" && text.trim()) lines.push(text)
  }
  const errorLines = lines.filter((l) => /error|fail|exception/i.test(l))
  return { lines, errorLines }
}

/**
 * Point a project's production domain at an already-existing deployment —
 * the explicit "go live" step a staging candidate needs after it's been
 * verified (see deployToVercel's `target` param). Does NOT rebuild
 * anything; Vercel just re-points the alias. Never throws for a rejected
 * promotion — the caller decides what to do with `ok: false`.
 */
export async function promoteDeployment(
  projectId: string,
  deploymentId: string,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return { ok: true, status: 201 }
  }

  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const safeDeploymentId = assertSafeVercelId(deploymentId, "deploymentId")
  const headers = await getVercelHeaders()
  const res = await vercelFetch(`${VERCEL_API_BASE}/v10/projects/${safeProjectId}/promote/${safeDeploymentId}${await getTeamQuery()}`, {
    method: "POST",
    headers,
  })
  if (res.ok) return { ok: true, status: res.status }
  const error = await res.json().catch(() => ({ message: res.statusText }))
  return { ok: false, status: res.status, message: error.error?.message || error.message || res.statusText }
}

export interface RuntimeLogLine {
  level: string
  message: string
  requestMethod?: string
  requestPath?: string
  responseStatusCode?: number
  source?: string
  timestampInMs?: number
}

/**
 * Reads a deployment's RUNTIME logs (actual request/response activity from
 * serving traffic) — a SEPARATE Vercel API from getDeploymentBuildLogs'
 * build-time output, and the one that actually explains an HTTP 500 a real
 * request hit (a build reporting READY says nothing about runtime
 * behavior; confirmed live — see deployToVercel's doc comment). Vercel
 * streams this endpoint (`application/stream+json`, newline-delimited) with
 * no documented end-of-stream signal for a deployment that's still live, so
 * this reads for at most `timeoutMs` and returns whatever arrived in that
 * window rather than risking an indefinite hang — `truncated: true` means
 * there may be more than what's returned here.
 */
export async function getRuntimeLogs(
  projectId: string,
  deploymentId: string,
  opts: { timeoutMs?: number; maxLines?: number } = {},
): Promise<{ lines: RuntimeLogLine[]; errorLines: RuntimeLogLine[]; truncated: boolean }> {
  const { timeoutMs = 8000, maxLines = 500 } = opts
  const token = await getVercelToken()
  if (!token) return { lines: [], errorLines: [], truncated: false }

  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const safeDeploymentId = assertSafeVercelId(deploymentId, "deploymentId")
  const headers = await getVercelHeaders()
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  const lines: RuntimeLogLine[] = []
  let truncated = false
  try {
    const res = await fetch(
      `${VERCEL_API_BASE}/v1/projects/${safeProjectId}/deployments/${safeDeploymentId}/runtime-logs${await getTeamQuery()}`,
      { headers, signal: controller.signal },
    )
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }))
      throw new Error(`Gagal mengambil runtime log dari Vercel: ${error.error?.message || error.message || res.statusText}`)
    }
    if (!res.body) return { lines: [], errorLines: [], truncated: false }

    const reader = (res.body as any).getReader ? (res.body as any).getReader() : null
    if (!reader) {
      // Environment without a readable-stream body (some test/polyfill
      // fetches) — fall back to reading it as plain text.
      const text = await res.text()
      parseRuntimeLogLines(text, lines, maxLines)
    } else {
      let buffer = ""
      readLoop: while (true) {
        // Checked BEFORE reading more — hitting the cap here means there
        // may well be additional lines we never asked for, which is
        // exactly what `truncated` is for (a cap reached at the same
        // moment the stream would have ended anyway still counts: safer
        // to report "maybe more" than to assert "definitely no more").
        if (lines.length >= maxLines) { truncated = true; break }
        const { done, value } = await reader.read()
        if (done) break
        buffer += Buffer.from(value).toString("utf-8")
        const parts = buffer.split("\n")
        buffer = parts.pop() || ""
        for (const part of parts) {
          if (lines.length >= maxLines) { truncated = true; break readLoop }
          const parsed = parseOneRuntimeLogLine(part)
          if (parsed) lines.push(parsed)
        }
      }
      if (buffer.trim()) {
        const parsed = parseOneRuntimeLogLine(buffer)
        if (parsed && lines.length < maxLines) lines.push(parsed)
      }
      try { reader.cancel() } catch {}
    }
  } catch (err: any) {
    if (err?.name !== "AbortError") throw err
    truncated = true
  } finally {
    clearTimeout(timeoutId)
  }

  const errorLines = lines.filter(
    (l) => (l.responseStatusCode ?? 0) >= 500 || l.level === "error" || l.level === "fatal",
  )
  return { lines, errorLines, truncated }
}

function parseOneRuntimeLogLine(raw: string): RuntimeLogLine | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const obj = JSON.parse(trimmed)
    return {
      level: obj.level || "info",
      message: obj.message || "",
      requestMethod: obj.requestMethod,
      requestPath: obj.requestPath,
      responseStatusCode: typeof obj.responseStatusCode === "string" ? parseInt(obj.responseStatusCode, 10) : obj.responseStatusCode,
      source: obj.source,
      timestampInMs: obj.timestampInMs,
    }
  } catch {
    return null
  }
}

function parseRuntimeLogLines(text: string, out: RuntimeLogLine[], maxLines: number) {
  for (const line of text.split("\n")) {
    if (out.length >= maxLines) break
    const parsed = parseOneRuntimeLogLine(line)
    if (parsed) out.push(parsed)
  }
}

/**
 * Whether the project's "Vercel Authentication" deployment protection is on
 * (and, if so, which deployment types it covers) — read-only, used to warn
 * the caller instead of guessing from a single deployment's response shape.
 */
export async function getVercelDeploymentProtectionStatus(
  projectId: string,
): Promise<{ protected: boolean; scope?: string } | null> {
  const token = await getVercelToken()
  if (!token) return null

  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const res = await vercelFetch(`${VERCEL_API_BASE}/v9/projects/${safeProjectId}${await getTeamQuery()}`, {
    headers: await getVercelHeaders(),
  })
  if (!res.ok) return null
  const data = await res.json().catch(() => ({}))
  const sso = data?.ssoProtection
  return { protected: !!sso, scope: sso?.deploymentType }
}

/**
 * Whether a Vercel project still exists — used to detect "the user deleted
 * this project directly on vercel.com" instead of trusting our own stored
 * vercelDeploymentUrl/vercelProjectId forever.
 *
 * Returns `false` only on a definitive 404 (confirmed deleted). Any other
 * outcome (no token configured, network error, rate limit, 5xx) returns
 * `null` — "couldn't verify" — so a transient failure never gets treated
 * as "deleted" and hides a site that's actually still live.
 */
export async function checkVercelProjectExists(projectId: string): Promise<boolean | null> {
  const token = await getVercelToken()
  if (!token) return null

  try {
    const safeProjectId = assertSafeVercelId(projectId, "projectId")
    const res = await vercelFetch(`${VERCEL_API_BASE}/v9/projects/${safeProjectId}${await getTeamQuery()}`, {
      headers: await getVercelHeaders(),
    })
    if (res.status === 404) return false
    if (res.ok) return true
    return null
  } catch {
    return null
  }
}

/**
 * Permanently deletes a Vercel project and every deployment under it.
 * Irreversible on Vercel's side — callers must confirm with the user before
 * calling this, there is no undo. A 404 (project already gone, e.g. deleted
 * directly on vercel.com) is treated as success since the end state is the
 * same either way.
 */
export async function deleteVercelProject(projectId: string): Promise<{ ok: boolean; error?: string }> {
  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return { ok: true }
  }

  const res = await vercelFetch(`${VERCEL_API_BASE}/v9/projects/${safeProjectId}${await getTeamQuery()}`, {
    method: "DELETE",
    headers: await getVercelHeaders(),
  })

  if (!res.ok && res.status !== 404) {
    const data = await res.json().catch(() => ({}))
    return { ok: false, error: data.error?.message || data.message || res.statusText }
  }
  return { ok: true }
}

/**
 * Turn off Vercel's "Vercel Authentication" deployment protection for a
 * project, so its deployment URLs (including the per-deployment ones with a
 * random suffix, not just the production alias) are viewable by anyone with
 * the link — no Vercel login required. This is a project-wide, security-
 * relevant setting change, so it's only ever called when a caller explicitly
 * asks for it (the `make_vercel_deployment_public` MCP tool / dashboard
 * action) — never automatically on every deploy.
 */
export async function disableVercelDeploymentProtection(
  projectId: string,
): Promise<{ ok: boolean; error?: string }> {
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return { ok: true }
  }

  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const res = await vercelFetch(`${VERCEL_API_BASE}/v9/projects/${safeProjectId}${await getTeamQuery()}`, {
    method: "PATCH",
    headers: await getVercelHeaders(),
    // Clearing both known protection fields — Vercel's API has used
    // `ssoProtection` (Vercel Authentication) and, on some plans,
    // `passwordProtection` for the same "require login to view" behavior.
    body: JSON.stringify({ ssoProtection: null, passwordProtection: null }),
  })

  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    return { ok: false, error: data.error?.message || data.message || res.statusText }
  }
  return { ok: true }
}

/**
 * Shared idempotent "attach `<label>.<root>` to this Vercel project"
 * logic behind both `ensureBrandedSubdomain` (real tenant deployments,
 * `sites.<ROOT_DOMAIN>`) and `ensureDemoSubdomain` (Website Template demo
 * deployments, `demo.<ROOT_DOMAIN>`) below. Best-effort: swallows any
 * failure (e.g. the root's one-time wildcard DNS record isn't live yet)
 * rather than failing the deploy that triggered it — getProjectPrimaryDomain
 * falls back to the project's default `.vercel.app` alias when this hasn't
 * succeeded (yet, or at all).
 */
async function attachAutoSubdomain(projectId: string, label: string, root: string): Promise<string | null> {
  const token = await getVercelToken()
  if (!token) return null

  const clean = label.toLowerCase().replace(/[^a-z0-9-]/g, "-")
  if (!clean) return null
  const domain = `${clean}.${root}`

  try {
    await addDomainToProject(projectId, domain)
    return domain
  } catch (err: any) {
    console.warn(`[Vercel Client] Failed to attach subdomain ${domain}:`, err?.message || err)
    return null
  }
}

/**
 * Idempotently attaches this tenant's SaCMS-branded subdomain
 * (`<tenantSlug>.sites.sacms.cloud`) to its Vercel project, so a
 * brand-new project has a clean, SaCMS-looking domain from its very
 * first deploy instead of only a raw `*.vercel.app` alias.
 */
export async function ensureBrandedSubdomain(projectId: string, tenantSlug: string): Promise<string | null> {
  return attachAutoSubdomain(projectId, tenantSlug, BRANDED_SUBDOMAIN_ROOT)
}

/**
 * Idempotently attaches a Website Template demo's live-preview subdomain
 * (`demo-<label>.sites.sacms.cloud`) to its demo Vercel project — the SAME
 * proven `sites.` root real tenant deployments already use (a standalone
 * `demo.<ROOT_DOMAIN>` root was tried first but its wildcard domain was
 * never fully registered/cert-issued on Vercel's side, so every demo
 * subdomain under it failed TLS — ERR_CONNECTION_CLOSED — even though DNS
 * and the underlying deployment were fine). The `demo-` label prefix keeps
 * it visibly distinct from a real customer's own branded subdomain and
 * avoids colliding with one in Vercel's domain registry.
 *
 * `label` should be the demo tenant's own random publicSubdomainToken
 * (see ensurePublicSubdomainToken), not the raw template slug — a long
 * slug (e.g. "profil-dinas-pemberdayaan-perempuan-...") pushed this
 * domain's SSL certificate Common Name past the issuer's 64-character
 * limit outright, failing cert issuance for the whole domain (confirmed
 * live).
 */
export async function ensureDemoSubdomain(projectId: string, label: string): Promise<string | null> {
  return attachAutoSubdomain(projectId, `demo-${label}`, BRANDED_SUBDOMAIN_ROOT)
}

/**
 * The one URL that's actually safe to hand a real visitor for a project,
 * in priority order: (1) a real custom domain the tenant bought and
 * attached themselves (e.g. bangparjo.shop, via configure_deployment_domain
 * or the dashboard's Infrastructure > Domains tab), (2) this tenant's
 * SaCMS-branded subdomain (`<tenantSlug>.sites.sacms.cloud`, see
 * ensureBrandedSubdomain), (3) the project's default `<project>.vercel.app`
 * alias as a last resort. NEVER the per-deployment URL a fresh deploy's own
 * API response carries (the unique, random-suffixed hostname like
 * `project-abc123-team.vercel.app`), which Vercel's "Vercel Authentication"
 * deployment protection gates by default even when the project itself is
 * otherwise public, and which doesn't resolve at all until the deploy's
 * build finishes (so it's also simply wrong to hand back the instant a
 * deploy is *requested*, before it's ready).
 *
 * Reads the project's own domains list (`GET /v9/projects/{id}/domains`)
 * rather than a single deployment's response, since a project's domains
 * are assigned once and then stay stable across every later deploy — this
 * is what should be shown back to the user/agent after every
 * deploy_to_sacms call, not deployToVercel's own `result.url`.
 *
 * Deliberately NOT `GET /v9/projects/{id}`'s own `alias` field: that only
 * reflects the aliases Vercel assigned while *aliasing a deployment*
 * (production deploy time), and stays `[]` for any domain attached later
 * via `addDomainToProject`/`ensureBrandedSubdomain` even once Vercel has
 * fully verified and routed it — confirmed live on a real project whose
 * branded `sites.sacms.cloud` subdomain was verified and serving traffic
 * while `alias` still read `[]`, which silently defeated the self-heal in
 * `hosting-status.ts` (it kept "healing" back to the same `.vercel.app`
 * default). The domains endpoint carries each domain's own `verified`
 * flag directly, so only domains Vercel has actually confirmed are
 * eligible to be shown.
 */
export async function getProjectPrimaryDomain(projectId: string): Promise<string | null> {
  const token = await getVercelToken()
  if (!token) return null

  try {
    const safeProjectId = assertSafeVercelId(projectId, "projectId")
    const res = await vercelFetch(`${VERCEL_API_BASE}/v9/projects/${safeProjectId}/domains${await getTeamQuery()}`, {
      headers: await getVercelHeaders(),
    })
    if (!res.ok) return null
    const data = await res.json().catch(() => ({}))
    const domains: string[] = Array.isArray(data?.domains)
      ? data.domains.filter((d: any) => d?.verified).map((d: any) => d?.name).filter((d: unknown): d is string => typeof d === "string")
      : []
    if (domains.length === 0) return null

    const external = domains.find((d) => !d.endsWith(".vercel.app") && !d.endsWith(`.${BRANDED_SUBDOMAIN_ROOT}`))
    const branded = domains.find((d) => d.endsWith(`.${BRANDED_SUBDOMAIN_ROOT}`))
    return `https://${external || branded || domains[0]}`
  } catch {
    return null
  }
}

export type VercelEnvTarget = "production" | "preview" | "development"

export interface VercelEnvResult {
  key: string
  targets: VercelEnvTarget[]
  type: "encrypted" | "plain" | "sensitive"
  created: boolean
  updated: boolean
  simulated?: boolean
}

/**
 * Create or update an environment variable on a Vercel project (upsert).
 * Secret values are stored `encrypted`; anything prefixed `NEXT_PUBLIC_` is
 * stored `plain` since it's exposed to the browser anyway.
 */
export async function upsertVercelProjectEnv(
  projectId: string,
  key: string,
  value: string,
  targets: VercelEnvTarget[] = ["production", "preview", "development"],
): Promise<VercelEnvResult> {
  const type: VercelEnvResult["type"] = key.startsWith("NEXT_PUBLIC_") ? "plain" : "encrypted"
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return { key, targets, type, created: true, updated: false, simulated: true }
  }

  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const teamQuery = await getTeamQuery()
  const res = await vercelFetch(
    `${VERCEL_API_BASE}/v10/projects/${safeProjectId}/env${teamQuery ? `${teamQuery}&upsert=true` : "?upsert=true"}`,
    {
      method: "POST",
      headers: await getVercelHeaders(),
      body: JSON.stringify({ key, value, type, target: targets }),
    },
  )

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(`Failed to set Vercel env "${key}": ${data.error?.message || data.message || res.statusText}`)
  }

  const created = data?.created?.key === key || data?.key === key
  return { key, targets, type, created: !!created, updated: !created }
}

/**
 * Add a custom domain to a Vercel project
 */
export async function addDomainToProject(
  projectId: string,
  domain: string
): Promise<VercelDomainResult> {
  const { normalized: cleanDomain } = assertSafeVercelDomain(domain)
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return {
      name: cleanDomain,
      verified: true,
      verificationRequired: false,
      verificationRecords: [],
      simulated: true,
    }
  }

  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const res = await vercelFetch(`${VERCEL_API_BASE}/v10/projects/${safeProjectId}/domains${await getTeamQuery()}`, {
    method: "POST",
    headers: await getVercelHeaders(),
    body: JSON.stringify({ name: cleanDomain })
  })

  const data = await res.json().catch(() => ({}))

  if (!res.ok && res.status !== 409) {
    throw new Error(`Failed to add domain: ${data.error?.message || data.message || res.statusText}`)
  }

  return {
    name: cleanDomain,
    verified: data.verified ?? false,
    verificationRequired: !!(data.verification && data.verification.length > 0),
    verificationRecords: data.verification?.map((v: any) => ({
      type: v.type,
      domain: v.domain,
      value: v.value
    })) || []
  }
}

/**
 * Detach a custom domain from a Vercel project — best-effort counterpart to
 * `addDomainToProject`, called when a workspace changes or removes its
 * deployment's custom domain so Vercel's own domain list doesn't keep
 * accumulating every domain ever typed in. A 404 (already detached, or
 * never actually attached — e.g. the add call failed) is not an error here.
 */
export async function removeDomainFromProject(projectId: string, domain: string): Promise<void> {
  const { encoded: safeDomain } = assertSafeVercelDomain(domain)
  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const token = await getVercelToken()
  if (!token) return

  const res = await vercelFetch(`${VERCEL_API_BASE}/v9/projects/${safeProjectId}/domains/${safeDomain}${await getTeamQuery()}`, {
    method: "DELETE",
    headers: await getVercelHeaders(),
  })
  if (!res.ok && res.status !== 404) {
    const error = await res.json().catch(() => ({ message: res.statusText }))
    throw new Error(`Failed to remove domain: ${error.error?.message || error.message || res.statusText}`)
  }
}

/**
 * Point a domain already attached to a Vercel project at a redirect target
 * (Vercel's own per-domain `redirect`/`redirectStatusCode` config — no
 * project reassignment, no DNS change, takes effect within seconds). Used
 * to send a locked tenant's visitors from `<slug>.sites.sacms.cloud` or
 * their verified custom domain straight to `${ROOT_DOMAIN}/suspended`
 * without touching the tenant's own deployed project/files. See
 * `clearDomainRedirect` for the reverse, and the `enforce-site-lock` cron
 * for where both are called.
 */
export async function setDomainRedirect(
  projectId: string,
  domain: string,
  redirectUrl: string,
  redirectStatusCode: 301 | 302 | 307 | 308 = 307
): Promise<{ ok: boolean; error?: string }> {
  const { encoded: safeDomain } = assertSafeVercelDomain(domain)
  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return { ok: true }
  }

  const res = await vercelFetch(`${VERCEL_API_BASE}/v9/projects/${safeProjectId}/domains/${safeDomain}${await getTeamQuery()}`, {
    method: "PATCH",
    headers: await getVercelHeaders(),
    body: JSON.stringify({ redirect: redirectUrl, redirectStatusCode }),
  })

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: res.statusText }))
    return { ok: false, error: error.error?.message || error.message || res.statusText }
  }
  return { ok: true }
}

/** Reverse of `setDomainRedirect` — clears the redirect so the domain goes
 *  back to serving the tenant's own deployed project normally. */
export async function clearDomainRedirect(
  projectId: string,
  domain: string
): Promise<{ ok: boolean; error?: string }> {
  const { encoded: safeDomain } = assertSafeVercelDomain(domain)
  const safeProjectId = assertSafeVercelId(projectId, "projectId")
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return { ok: true }
  }

  const res = await vercelFetch(`${VERCEL_API_BASE}/v9/projects/${safeProjectId}/domains/${safeDomain}${await getTeamQuery()}`, {
    method: "PATCH",
    headers: await getVercelHeaders(),
    body: JSON.stringify({ redirect: null, redirectStatusCode: null }),
  })

  if (!res.ok && res.status !== 404) {
    const error = await res.json().catch(() => ({ message: res.statusText }))
    return { ok: false, error: error.error?.message || error.message || res.statusText }
  }
  return { ok: true }
}

/**
 * Get the recommended DNS configuration for a domain
 */
export async function getDomainConfig(domain: string): Promise<{
  cname?: string
  aRecord?: string
  configured: boolean
  simulated?: boolean
  /** Set when the Vercel API call itself failed (bad token, rate limit,
   *  5xx, etc.) — `configured: false` in that case does NOT mean the
   *  domain's DNS is actually misconfigured, it means we couldn't check.
   *  Callers MUST surface this distinctly rather than telling the user
   *  their DNS is wrong when it's really our API call that failed. */
  error?: string
}> {
  const { encoded: safeDomain } = assertSafeVercelDomain(domain)
  const token = await getVercelToken()
  if (!token) {
    if (!isMockAllowed("vercel", false)) requireCredentialOutsideMock("vercel", "VERCEL_ACCESS_TOKEN")
    return { cname: "cname.vercel-dns.com", aRecord: "76.76.21.21", configured: true, simulated: true }
  }

  const res = await vercelFetch(`${VERCEL_API_BASE}/v6/domains/${safeDomain}/config${await getTeamQuery()}`, {
    headers: await getVercelHeaders()
  })

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ message: res.statusText }))
    return {
      configured: false,
      error: `Failed to check domain configuration with Vercel: ${errBody.error?.message || errBody.message || res.statusText}`,
    }
  }

  const data = await res.json()
  return {
    cname: data.cnames?.[0] || data.recommendedCNAME?.[0]?.value || "cname.vercel-dns.com",
    aRecord: data.aValues?.[0] || data.recommendedIPv4?.[0]?.value?.[0] || "76.76.21.21",
    configured: data.misconfigured === false
  }
}

/**
 * List all projects on Vercel account
 */
export async function listVercelProjects(): Promise<{ id: string; name: string; url: string }[]> {
  const token = await getVercelToken()
  if (!token) return []

  const res = await vercelFetch(`${VERCEL_API_BASE}/v10/projects?limit=20${(await getTeamQuery()).replace("?", "&")}`, {
    headers: await getVercelHeaders()
  })

  if (!res.ok) return []
  const data = await res.json()
  // The v10 response is documented as either a bare array or a
  // `{ projects, pagination }` object depending on request shape.
  const projects = Array.isArray(data) ? data : (data.projects || [])
  return projects.map((p: any) => ({
    id: p.id,
    name: p.name,
    url: p.alias?.[0]?.domain ? `https://${p.alias[0].domain}` : ""
  }))
}

export function isVercelConfigured(): Promise<boolean> {
  return getVercelToken().then((t) => Boolean(t))
}

export interface VercelProjectSummary {
  id: string
  name: string
  framework: string | null
  nodeVersion: string | null
  url: string
  latestDeploymentState: string | null
  latestDeploymentUrl: string | null
  latestDeploymentAt: number | null
  createdAt: number | null
  gitRepo: string | null
}

/**
 * Richer project listing for the admin infrastructure dashboard's "Vercel
 * Hosting" tab — every project on the account/team, with its latest
 * production deployment state. Read-only; returns [] (never throws) when no
 * Vercel token is configured or the API call fails.
 */
export async function listVercelProjectsDetailed(): Promise<VercelProjectSummary[]> {
  const token = await getVercelToken()
  if (!token) return []

  try {
    const headers = await getVercelHeaders()
    const teamParam = (await getTeamQuery()).replace("?", "&")
    const out: VercelProjectSummary[] = []
    let from: string | undefined
    let guard = 0

    while (guard < 20) {
      guard += 1
      const pageParam = from ? `&from=${from}` : ""
      const res = await vercelFetch(
        `${VERCEL_API_BASE}/v10/projects?limit=100${teamParam}${pageParam}`,
        { headers },
      )
      if (!res.ok) {
        console.warn(`[Vercel Client] listVercelProjectsDetailed failed (${res.status})`)
        break
      }
      const data = await res.json()
      // The v10 response is documented as either a bare array or a
      // `{ projects, pagination }` object depending on request shape.
      const projectsPage = Array.isArray(data) ? data : (data.projects || [])
      for (const p of projectsPage) {
        const latest = p.latestDeployments?.[0] || p.targets?.production || null
        out.push({
          id: p.id,
          name: p.name,
          framework: p.framework ?? null,
          nodeVersion: p.nodeVersion ?? null,
          url: p.alias?.[0]?.domain
            ? `https://${p.alias[0].domain}`
            : latest?.url
              ? `https://${latest.url}`
              : "",
          latestDeploymentState: latest?.readyState || latest?.state || null,
          latestDeploymentUrl: latest?.url ? `https://${latest.url}` : null,
          latestDeploymentAt: latest?.createdAt ?? latest?.buildingAt ?? null,
          createdAt: p.createdAt ?? null,
          gitRepo: p.link?.repo
            ? `${p.link.org || p.link.owner || ""}/${p.link.repo}`.replace(/^\//, "")
            : null,
        })
      }
      const next = Array.isArray(data) ? null : data.pagination?.next
      if (!next) break
      from = String(next)
    }

    return out
  } catch (err: any) {
    console.warn("[Vercel Client] listVercelProjectsDetailed error:", err?.message || err)
    return []
  }
}
