// SaCMS starter template: the zonggonau/sacms-starter-template-site repository, downloaded from GitHub at
// the current commit of its main branch. An agent builds on it by adding files. Once a workspace or Website
// Template holds the starter, its own files are locked (see starterLockViolations): they may not be changed or
// removed, so the base stays the one SaCMS ships.
import { createHash } from "node:crypto"
import path from "node:path"
import JSZip from "jszip"
import { db } from "@/lib/database"
import { safeFetch } from "@/lib/safe-url"
import { schemaTemplateBundleSchema } from "@/lib/validations/schema-template"

// Same digest as checksumOf in mcp-deployment-source.ts. Kept local so this module does not pull in
// that file's server-only import: the MCP route tests load it without that package.
const checksumOf = (content: string) => createHash("sha256").update(content).digest("hex")

export const STARTER_OWNER = "zonggonau"
export const STARTER_REPO_NAME = "sacms-starter-template-site"
export const STARTER_REF = "main"
const STARTER_REPO = `${STARTER_OWNER}/${STARTER_REPO_NAME}`

const CACHE_TTL_MS = 10 * 60_000
const FETCH_TIMEOUT_MS = 20_000
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024
const MAX_ARCHIVE_FILES = 1_500
const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
const BINARY_EXT_RE = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|eot|pdf|mp4|webm|zip|gz)$/i
const SAFE_PATH_RE = /^(?!\/)(?!.*\.\.(\/|$))[^\0\\]+$/
// Machine-local or generated files stay out of the snapshot. package-lock.json is left out as well:
// it is ~224 KB, over the 200 KB text cap of a Website Template, and npm regenerates it on install.
const EXCLUDED_FILES = new Set(["package-lock.json", "next-env.d.ts", "tsconfig.tsbuildinfo"])
const EXCLUDED_SEGMENTS = new Set(["node_modules", ".git", ".next"])

export class StarterUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StarterUnavailableError"
  }
}

export interface StarterFile {
  path: string
  content: string
  encoding: "utf-8" | "base64"
}

export type StarterSchemaBundle = ReturnType<typeof schemaTemplateBundleSchema.parse>

export interface StarterSnapshot {
  repo: string
  commit: string
  files: StarterFile[]
  schema: StarterSchemaBundle
}

/** Lock record stored in Setting: the starter's file hashes at download time. */
export interface StarterLock {
  repo: string
  commit: string
  files: Record<string, string>
  /** @sacms/sdk version the starter shipped with. Absent on starters that carry their own core files. */
  sdkVersion?: string
}

const GITHUB_HEADERS = { Accept: "application/vnd.github+json", "User-Agent": "SaCMS-Starter-Sync" }

let cached: { snapshot: StarterSnapshot; at: number } | null = null

/** Fetches the starter at the current commit of STARTER_REF. Cached in-process for 10 minutes. */
export async function loadStarterSnapshot(): Promise<StarterSnapshot> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.snapshot
  const commit = await resolveStarterCommit()
  const files = await downloadStarterFiles(commit)
  const snapshot: StarterSnapshot = { repo: STARTER_REPO, commit, files, schema: starterSchemaFrom(files) }
  cached = { snapshot, at: Date.now() }
  return snapshot
}

/** Test hook: forget the cached snapshot. */
export function resetStarterCache(): void {
  cached = null
}

async function resolveStarterCommit(): Promise<string> {
  const res = await safeFetch(`https://api.github.com/repos/${STARTER_REPO}/commits/${STARTER_REF}`, {
    headers: GITHUB_HEADERS,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new StarterUnavailableError(`GitHub menjawab ${res.status} untuk ${STARTER_REPO}@${STARTER_REF}.`)
  const body = (await res.json()) as { sha?: unknown }
  if (typeof body.sha !== "string" || !/^[0-9a-f]{40}$/.test(body.sha)) {
    throw new StarterUnavailableError("Respons GitHub tidak memuat commit starter yang valid.")
  }
  return body.sha
}

async function downloadStarterFiles(commit: string): Promise<StarterFile[]> {
  const res = await safeFetch(`https://codeload.github.com/${STARTER_REPO}/zip/${commit}`, {
    headers: { "User-Agent": GITHUB_HEADERS["User-Agent"] },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new StarterUnavailableError(`Gagal mengunduh arsip starter (${res.status}).`)
  const declaredLen = Number(res.headers.get("content-length") ?? "0")
  if (Number.isFinite(declaredLen) && declaredLen > MAX_ARCHIVE_BYTES) {
    await res.body?.cancel().catch(() => {})
    throw new StarterUnavailableError("Arsip starter melebihi batas ukuran.")
  }
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new StarterUnavailableError("Arsip starter melebihi batas ukuran.")

  const zip = await JSZip.loadAsync(bytes)
  const entries = Object.values(zip.files)
  if (entries.length > MAX_ARCHIVE_FILES) {
    throw new StarterUnavailableError("Arsip starter melebihi batas jumlah berkas yang diizinkan.")
  }
  // GitHub wraps the repository in one folder named <repo>-<sha7>/; strip it so paths are repo-relative.
  const root = (entries[0]?.name ?? "").split("/")[0] + "/"
  if (root === "/") throw new StarterUnavailableError("Arsip starter kosong.")

  const files: StarterFile[] = []
  let totalUncompressedBytes = 0
  for (const entry of entries) {
    if (entry.dir) continue
    if (!entry.name.startsWith(root)) throw new StarterUnavailableError("Arsip starter memuat berkas di luar folder utamanya.")
    const filePath = entry.name.slice(root.length)
    if (!SAFE_PATH_RE.test(filePath) || EXCLUDED_FILES.has(filePath) || filePath.split("/").some((segment) => EXCLUDED_SEGMENTS.has(segment))) continue
    const binary = BINARY_EXT_RE.test(filePath)
    const content = await entry.async(binary ? "base64" : "string")
    totalUncompressedBytes += Buffer.byteLength(content, binary ? "base64" : "utf8")
    if (totalUncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new StarterUnavailableError("Ukuran total arsip starter setelah ekstraksi melebihi batas aman.")
    }
    files.push({ path: filePath, content, encoding: binary ? "base64" : "utf-8" })
  }
  if (files.length === 0) throw new StarterUnavailableError("Starter tidak memuat berkas yang bisa dipakai.")
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** The starter's `sacms/schema.json` (components + singles) in the Schema Template bundle shape. */
function starterSchemaFrom(files: StarterFile[]): StarterSchemaBundle {
  const file = files.find((f) => f.path === "sacms/schema.json")
  if (!file) throw new StarterUnavailableError("Starter tidak memuat sacms/schema.json.")
  let raw: { components?: unknown; singles?: unknown }
  try {
    raw = JSON.parse(file.content)
  } catch {
    throw new StarterUnavailableError("sacms/schema.json bukan JSON yang valid.")
  }
  const parsed = schemaTemplateBundleSchema.safeParse({ contentTypes: [], singleTypes: raw.singles ?? [], components: raw.components ?? [] })
  if (!parsed.success) throw new StarterUnavailableError(`sacms/schema.json tidak sesuai bundle schema: ${parsed.error.issues[0]?.message ?? "tidak valid"}`)
  return parsed.data
}

const SDK_PACKAGE = "@sacms/sdk"
// Plain registry versions only: no git, file, tarball or npm-alias specs.
const PLAIN_VERSION = /^[\^~]?(\d+)\.(\d+)\.(\d+)$/

function parsePackageJson(content: string): Record<string, any> | null {
  try {
    const parsed = JSON.parse(content)
    return parsed && typeof parsed === "object" ? parsed : null
  } catch {
    return null
  }
}

/**
 * The security core of a newer starter lives in @sacms/sdk, so package.json stays editable
 * but may not drop, replace or downgrade that one dependency.
 */
function sdkViolation(minimum: string, packageJson: string | undefined): string | null {
  const pkg = packageJson === undefined ? null : parsePackageJson(packageJson)
  if (!pkg) return "package.json dihapus atau bukan JSON valid"

  const overridden = [pkg.overrides, pkg.resolutions, pkg.pnpm?.overrides].some(
    (block) => block && JSON.stringify(block).includes(SDK_PACKAGE),
  )
  if (overridden) return `${SDK_PACKAGE} tidak boleh di-override di package.json`

  const spec = pkg.dependencies?.[SDK_PACKAGE]
  const wanted = PLAIN_VERSION.exec(minimum)
  const actual = typeof spec === "string" ? PLAIN_VERSION.exec(spec) : null
  if (!wanted) return null
  if (actual) {
    for (let i = 1; i <= 3; i++) {
      const diff = Number(actual[i]) - Number(wanted[i])
      if (diff > 0) return null
      if (diff < 0) break
      if (i === 3) return null
    }
  }
  return `${SDK_PACKAGE} harus tetap ada di dependencies dengan versi ${minimum} atau lebih baru`
}

export function starterLockFor(snapshot: StarterSnapshot): StarterLock {
  const manifest = snapshot.files.find((f) => f.path === "package.json")
  const sdkVersion = manifest ? parsePackageJson(manifest.content)?.dependencies?.[SDK_PACKAGE] : undefined
  return {
    ...(typeof sdkVersion === "string" ? { sdkVersion } : {}),
    repo: snapshot.repo,
    commit: snapshot.commit,
    files: Object.fromEntries(snapshot.files.map((f) => [f.path, checksumOf(f.content)])),
  }
}

/** Setting key of a workspace's starter lock. */
export const workspaceLockKey = (tenantId: string) => `starter-lock:workspace:${tenantId}`
/** Setting key of a Website Template's starter lock. */
export const templateLockKey = (templateId: string) => `starter-lock:template:${templateId}`

export async function readStarterLock(key: string): Promise<StarterLock | null> {
  const row = await db.setting.findUnique({ where: { key }, select: { value: true } })
  if (!row) return null
  try {
    return JSON.parse(row.value) as StarterLock
  } catch {
    return null
  }
}

/**
 * Zone-based starter lock: ONLY core SaCMS bridge/security files (`classifyStarterFileZone(p) === "locked"`)
 * are protected from modification or deletion. UI, theme (`globals.css`), layout, pages, blocks,
 * `package.json`, `next.config.*`, and custom components remain freely editable so AI agents can
 * design truly bespoke, professional websites on top of the starter.
 */
function canonicalizeLockPath(rawPath: string): string {
  const posix = rawPath.trim().replace(/\\/g, "/").replace(/^\/+/, "")
  const normalized = path.posix.normalize(posix)
  return normalized.replace(/^\.\//, "")
}

export function starterLockViolations(lock: StarterLock, files: { path: string; content: string }[]): string[] {
  const byPath = new Map<string, string>()
  const violations: string[] = []
  for (const f of files) {
    const canonical = canonicalizeLockPath(f.path)
    if (byPath.has(canonical) && classifyStarterFileZone(canonical) === "locked") {
      violations.push(`duplikat alias path terkunci: ${f.path} -> ${canonical}`)
    }
    byPath.set(canonical, f.content)
  }
  for (const [lockedPath, hash] of Object.entries(lock.files)) {
    const canonical = canonicalizeLockPath(lockedPath)
    if (classifyStarterFileZone(canonical) !== "locked") continue
    const content = byPath.get(canonical)
    if (content === undefined) violations.push(`dihapus: ${lockedPath}`)
    else if (checksumOf(content) !== hash) violations.push(`diubah: ${lockedPath}`)
  }
  if (lock.sdkVersion) {
    const problem = sdkViolation(lock.sdkVersion, byPath.get("package.json"))
    if (problem) violations.push(problem)
  }
  return violations
}

function breachMessage(violations: string[]): string | null {
  if (violations.length === 0) return null
  const shown = violations.slice(0, 10).join(", ")
  const more = violations.length > 10 ? ` (+${violations.length - 10} lainnya)` : ""
  return `Starter template terkunci: file inti bridge SaCMS (${shown}${more}) tidak boleh diubah atau dihapus. File UI, layout, tema (globals.css), halaman, blok, dan package.json bebas dikustomisasi.`
}

/** Message for a failed lock check over a complete file set, or null when it respects the lock (or no lock exists). */
export async function starterLockBreach(key: string, files: { path: string; content: string }[]): Promise<string | null> {
  const lock = await readStarterLock(key)
  if (!lock) return null
  return breachMessage(starterLockViolations(lock, files))
}

/**
 * The same zone-based check for a partial write (`apply_preview_changes`): only locked core bridge
 * files that are modified or deleted are rejected; UI/theme/layout/package.json edits always pass.
 */
export async function starterChangeBreach(
  key: string,
  changed: { path: string; content: string }[],
  deletedPaths: string[] = [],
): Promise<string | null> {
  const lock = await readStarterLock(key)
  if (!lock) return null
  const normalizedLock = new Map<string, string>(
    Object.entries(lock.files).map(([k, v]) => [canonicalizeLockPath(k), v]),
  )
  const violations: string[] = []
  for (const f of changed) {
    const canonical = canonicalizeLockPath(f.path)
    const expectedHash = normalizedLock.get(canonical)
    if (
      expectedHash !== undefined &&
      classifyStarterFileZone(canonical) === "locked" &&
      checksumOf(f.content) !== expectedHash
    ) {
      violations.push(`diubah: ${canonical}`)
    }
  }
  for (const p of deletedPaths) {
    const canonical = canonicalizeLockPath(p)
    if (normalizedLock.has(canonical) && classifyStarterFileZone(canonical) === "locked") {
      violations.push(`dihapus: ${canonical}`)
    }
  }
  if (lock.sdkVersion) {
    const manifest = changed.filter((f) => canonicalizeLockPath(f.path) === "package.json").pop()
    const deleted = deletedPaths.some((p) => canonicalizeLockPath(p) === "package.json")
    const problem = manifest || deleted ? sdkViolation(lock.sdkVersion, manifest?.content) : null
    if (problem) violations.push(problem)
  }
  return breachMessage(violations)
}

export async function writeStarterLock(
  tx: Pick<typeof db, "setting">,
  key: string,
  tenantId: string | null,
  lock: StarterLock,
): Promise<void> {
  const value = JSON.stringify(lock)
  await tx.setting.upsert({ where: { key }, update: { value, tenantId }, create: { key, value, tenantId }, select: { key: true } })
}

export type StarterZone = "locked" | "mergeable" | "open"

const MERGEABLE_PATHS = new Set([
  "package.json",
  "next.config.ts",
  "next.config.mjs",
  "next.config.js",
  "src/app/globals.css",
  "app/globals.css",
  ".env.example",
  "components.json",
  "sacms/schema.json",
  "src/lib/config.ts",
  "src/components/sacms/blocks/extra.ts",
  "src/components/sacms/sections.tsx",
])

/**
 * Classifies a file path into its architectural ownership zone:
 * - `locked`: core SaCMS bridge & security/infra files (`src/lib/sacms/client.ts`, `webhook.ts`,
 *   `sanitize.ts`, `api/revalidate/route.ts`, `instrumentation.ts`, `tsconfig.json`)
 * - `mergeable`: shared config/theme/extension files (`package.json`, `next.config.*`, `globals.css`,
 *   `sacms/schema.json`, `blocks/extra.ts`, `sections.tsx`) — freely editable by AI
 * - `open`: application routes, layout, header/footer, pages & UI components — freely editable by AI
 */
export function classifyStarterFileZone(filePath: string): StarterZone {
  const normalized = filePath.replace(/^\/+/, "")
  if (MERGEABLE_PATHS.has(normalized)) return "mergeable"
  if (
    /(^|\/)lib\/sacms\.ts$/i.test(normalized) ||
    /(^|\/)lib\/sacms\/(client|webhook|cache)\.ts$/i.test(normalized) ||
    /(^|\/)lib\/sanitize\.ts$/i.test(normalized) ||
    /(^|\/)app\/api\/revalidate\/route\.ts$/i.test(normalized) ||
    /(^|\/)instrumentation\.ts$/i.test(normalized) ||
    normalized === "tsconfig.json"
  ) {
    return "locked"
  }
  return "open"
}

export interface StarterUpgradePlan {
  upToDate: boolean
  currentCommit: string | null
  latestCommit: string
  repo: string
  autoUpdatable: Array<{ path: string; zone: StarterZone }>
  addedUpstream: Array<{ path: string; zone: StarterZone }>
  conflicts: Array<{ path: string; zone: StarterZone; reason: string }>
  removedUpstream: Array<{ path: string; zone: StarterZone }>
}

/**
 * Computes a 3-way diff between the workspace's locked starter baseline, the
 * latest upstream starter snapshot, and the workspace's current saved files.
 */
export function computeStarterUpgradePlan(
  currentLock: StarterLock | null,
  latestSnapshot: StarterSnapshot,
  workspaceFiles: Array<{ path: string; content: string }>,
): StarterUpgradePlan {
  const latestMap = new Map(latestSnapshot.files.map((f) => [f.path, checksumOf(f.content)]))
  const wsMap = new Map(workspaceFiles.map((f) => [f.path, checksumOf(f.content)]))
  const baseFiles = currentLock?.files ?? {}

  const autoUpdatable: Array<{ path: string; zone: StarterZone }> = []
  const addedUpstream: Array<{ path: string; zone: StarterZone }> = []
  const conflicts: Array<{ path: string; zone: StarterZone; reason: string }> = []
  const removedUpstream: Array<{ path: string; zone: StarterZone }> = []

  const upToDate = !!currentLock && currentLock.commit === latestSnapshot.commit

  for (const [path, latestHash] of latestMap) {
    const baseHash = baseFiles[path]
    const wsHash = wsMap.get(path)
    const zone = classifyStarterFileZone(path)

    if (baseHash === undefined) {
      if (wsHash === undefined) {
        addedUpstream.push({ path, zone })
      } else if (wsHash !== latestHash) {
        conflicts.push({ path, zone, reason: "File baru dari upstream bentrok dengan file lokal yang sudah ada." })
      }
      continue
    }

    if (baseHash === latestHash) continue // Unchanged upstream

    if (wsHash === undefined || wsHash === baseHash) {
      autoUpdatable.push({ path, zone })
    } else if (wsHash !== latestHash) {
      conflicts.push({ path, zone, reason: "Diubah baik di starter upstream maupun di workspace lokal — perlu merge manual di Sandbox." })
    }
  }

  for (const basePath of Object.keys(baseFiles)) {
    if (!latestMap.has(basePath)) {
      removedUpstream.push({ path: basePath, zone: classifyStarterFileZone(basePath) })
    }
  }

  return {
    upToDate,
    currentCommit: currentLock?.commit ?? null,
    latestCommit: latestSnapshot.commit,
    repo: latestSnapshot.repo,
    autoUpdatable,
    addedUpstream,
    conflicts,
    removedUpstream,
  }
}
