import { db } from "@/lib/database"
import { encryptValue, decryptValueIfNeeded } from "@/lib/ssh-crypto"
import { randomBytes, createHash } from "crypto"
import { isPublicEnvName, publicSacmsEnv } from "./public-env"

/**
 * The environment a deployed SaCMS frontend needs — nothing more than what
 * it takes to talk to the SaCMS API (base URL, tenant slug, service token)
 * plus whatever custom vars the workspace added on the Environment tab.
 *
 * This is the single source of truth used by every deploy path (the
 * dashboard deploy route and the `deploy_to_vercel` MCP tool) so the
 * frontend's `.env` is assembled the same way on every deploy.
 */

/** Setting row (one JSON array per tenant) holding the user's custom vars. */
export const FRONTEND_ENV_SETTING_KEY = (tenantId: string) => `${tenantId}_frontend_env_vars`

/** Valid POSIX-ish env var name. */
export const ENV_KEY_RE = /^[A-Z_][A-Z0-9_]*$/

/** Fixed vars injected on every deploy; may not be overridden by custom vars. */
export const SYSTEM_ENV_VARS = [
  { key: "NEXT_PUBLIC_SACMS_API_URL", note: "URL API SaCMS — di-set otomatis saat deploy" },
  { key: "NEXT_PUBLIC_SACMS_TENANT", note: "Slug workspace — di-set otomatis saat deploy" },
  { key: "SACMS_API_KEY", note: "API key headless — di-generate & di-set otomatis saat deploy" },
  { key: "SACMS_FORM_TOKEN", note: "Token formulir sisi server: hanya bisa membuat entri di Content Type privat — di-set otomatis" },
] as const

export const RESERVED_ENV_KEYS = SYSTEM_ENV_VARS.map((v) => v.key) as string[]

export interface EnvVar {
  key: string
  value: string
}

/** Read the workspace's custom env vars from its Setting row. */
export async function getTenantCustomEnvVars(tenantId: string): Promise<Record<string, string>> {
  const row = await db.setting.findUnique({ where: { key: FRONTEND_ENV_SETTING_KEY(tenantId) } })
  return parseEnvSetting(row?.value)
}

export async function getTenantCustomEnvVarList(tenantId: string): Promise<EnvVar[]> {
  const row = await db.setting.findUnique({ where: { key: FRONTEND_ENV_SETTING_KEY(tenantId) } })
  const map = parseEnvSetting(row?.value)
  return Object.entries(map).map(([key, value]) => ({ key, value }))
}

/** Replace the whole custom set. Caller is responsible for validation. */
export async function setTenantCustomEnvVars(tenantId: string, vars: EnvVar[]): Promise<void> {
  await db.setting.upsert({
    where: { key: FRONTEND_ENV_SETTING_KEY(tenantId) },
    update: { value: JSON.stringify(vars) },
    create: { key: FRONTEND_ENV_SETTING_KEY(tenantId), tenantId, value: JSON.stringify(vars) },
  })
}

/** Merge/overwrite a single var into the stored set. */
export async function upsertTenantCustomEnvVar(tenantId: string, key: string, value: string): Promise<void> {
  const list = await getTenantCustomEnvVarList(tenantId)
  const idx = list.findIndex((v) => v.key === key)
  if (idx >= 0) list[idx].value = value
  else list.push({ key, value })
  await setTenantCustomEnvVars(tenantId, list)
}

export interface WebsiteTemplateFile {
  path: string
  content: string
}

/** .env / .env.example / .env.sample / .env.template, optionally nested (e.g. "apps/web/.env.example"). */
const ENV_FILE_NAME_RE = /(^|\/)\.env(\.(example|sample|template))?$/i

/** Finds the first env-listing file in a Website Template's bundled files, if any. */
export function findWebsiteTemplateEnvFile(files: WebsiteTemplateFile[]): WebsiteTemplateFile | null {
  return files.find((f) => ENV_FILE_NAME_RE.test(f.path)) || null
}

export type SacmsEnvPlaceholder = "SACMS_API_URL" | "SACMS_TENANT_SLUG" | "SACMS_API_KEY"

export interface ParsedWebsiteTemplateEnvVar {
  key: string
  /** Set when the file's value was a recognized {{SACMS_*}} placeholder — resolveWebsiteTemplateEnvVars substitutes the real per-workspace value for it. Otherwise the literal value from the file is used as-is. */
  placeholder?: SacmsEnvPlaceholder
  literalValue: string
}

const SACMS_PLACEHOLDER_RE = /^\{\{\s*(SACMS_API_URL|SACMS_TENANT_SLUG|SACMS_API_KEY)\s*\}\}$/

/**
 * Parse a Website Template's bundled .env(.example) file into the custom
 * env vars its frontend expects. A Website Template's own frontend code may
 * not use SaCMS's fixed SYSTEM_ENV_VARS names at all (the IT team that built
 * it may have scaffolded it with its own conventions, e.g.
 * NEXT_PUBLIC_API_URL instead of NEXT_PUBLIC_SACMS_API_URL) — writing
 * `{{SACMS_API_URL}}` / `{{SACMS_TENANT_SLUG}}` / `{{SACMS_API_KEY}}` as a
 * value in the env file tells "Terapkan" which real per-workspace value
 * that variable needs, instead of leaving it empty for the customer to
 * guess. Pure/sync — no DB access, easy to unit test; see
 * resolveWebsiteTemplateEnvVars for the DB-backed resolution step.
 */
export function parseWebsiteTemplateEnvVars(files: WebsiteTemplateFile[]): ParsedWebsiteTemplateEnvVar[] {
  const envFile = findWebsiteTemplateEnvFile(files)
  if (!envFile) return []

  const out: ParsedWebsiteTemplateEnvVar[] = []
  for (const rawLine of envFile.content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq === -1) continue

    const key = line.slice(0, eq).trim()
    if (!ENV_KEY_RE.test(key) || RESERVED_ENV_KEYS.includes(key)) continue // system vars always win regardless; never shadow them with a confusing duplicate custom entry

    let value = line.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }

    const placeholderMatch = SACMS_PLACEHOLDER_RE.exec(value)
    if (placeholderMatch) {
      const placeholder = placeholderMatch[1] as SacmsEnvPlaceholder
      // Security: NEVER substitute a server API key into a NEXT_PUBLIC_* variable
      // (Next.js inlines NEXT_PUBLIC_* into client JS bundles and exposes them publicly).
      if (placeholder === "SACMS_API_KEY" && isPublicEnvName(key)) continue
      out.push({ key, placeholder, literalValue: value })
    } else {
      out.push({ key, literalValue: value })
    }
  }
  return out
}

/**
 * Resolve parseWebsiteTemplateEnvVars' output into real {key, value} pairs
 * ready to persist as the workspace's custom env vars — substituting each
 * recognized placeholder for this workspace's actual API origin/tenant
 * slug/deploy token, the exact same values resolveFrontendEnv injects as
 * system vars, so a frontend built under different variable names still
 * gets wired to the real production SaCMS API on the very first deploy.
 */
export async function resolveWebsiteTemplateEnvVars(
  tenantId: string,
  tenantSlug: string,
  files: WebsiteTemplateFile[],
): Promise<EnvVar[]> {
  const parsed = parseWebsiteTemplateEnvVars(files).filter(
    (v) => !(v.placeholder === "SACMS_API_KEY" && isPublicEnvName(v.key)),
  )
  if (parsed.length === 0) return []

  const needsToken = parsed.some((v) => v.placeholder === "SACMS_API_KEY")
  const token = needsToken ? await getFrontendDeployToken(tenantId, tenantSlug) : null

  return parsed.map(({ key, placeholder, literalValue }) => ({
    key,
    value:
      placeholder === "SACMS_API_URL" ? resolveApiOrigin() :
      placeholder === "SACMS_TENANT_SLUG" ? tenantSlug :
      placeholder === "SACMS_API_KEY" ? (token as string) :
      literalValue,
  }))
}

function parseEnvSetting(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const v of parsed) {
      if (v && typeof v.key === "string" && ENV_KEY_RE.test(v.key) && !RESERVED_ENV_KEYS.includes(v.key)) {
        out[v.key] = String(v.value ?? "")
      }
    }
    return out
  } catch {
    return {}
  }
}

const FRONTEND_DEPLOY_TOKEN_SETTING_KEY = (tenantId: string) => `${tenantId}_frontend_deploy_token_plain`

/**
 * Get-or-create the dedicated service token a deployed frontend uses to
 * authenticate against this workspace's SaCMS API.
 *
 * Every public API route (e.g. `app/api/public/[tenant]/single/.../route.ts`)
 * looks a token up by its SHA-256 hash — `ApiToken.token` is never the raw
 * value, matching `api-token-registry.ts`'s canonical pattern. But unlike a
 * user-facing "copy this once" API key, this one has to be re-embedded into
 * every generated `.env.local`/Vercel deploy, so the plaintext has to stay
 * recoverable, not shown-once-and-discarded. Storing it raw in `ApiToken.token`
 * (the original bug here) silently broke every single AI Site preview and
 * every frontend this ever deployed — the hash lookup could never match a
 * plaintext value, so every CMS call from a generated site 401'd with
 * "Invalid API token", confirmed live. Fixed by hashing it for `ApiToken`
 * like everything else, and separately keeping the one plaintext copy we
 * still need in a Setting row.
 */
export async function getFrontendDeployToken(tenantId: string, tenantSlug: string): Promise<string> {
  return getStoredServiceToken(tenantId, `SaCMS Cloud Hosting (${tenantSlug})`, FRONTEND_DEPLOY_TOKEN_SETTING_KEY(tenantId), ["read"])
}

/** The create-only form token (SACMS_FORM_TOKEN): it can only add entries to private Content Types. */
export async function getFrontendFormToken(tenantId: string, tenantSlug: string): Promise<string> {
  return getStoredServiceToken(tenantId, `SaCMS Form Token (${tenantSlug})`, `${tenantId}_frontend_form_token_plain`, ["create"])
}

async function getStoredServiceToken(tenantId: string, name: string, settingKey: string, permissions: string[]): Promise<string> {
  const [existing, storedPlain] = await Promise.all([
    db.apiToken.findFirst({ where: { tenantId, name } }),
    db.setting.findUnique({ where: { key: settingKey } }),
  ])

  if (existing && storedPlain?.value) {
    let decrypted = ""
    try {
      decrypted = decryptValueIfNeeded(storedPlain.value)
    } catch {
      decrypted = ""
    }
    if (decrypted) {
      const hash = createHash("sha256").update(decrypted).digest("hex")
      if (hash === existing.token) return decrypted
    }
  }

  // No valid (token, encrypted-copy) pair on file — mint and store a fresh read-scoped service token.
  // Storing the recoverable copy encrypted via AES-256-GCM (encryptValue) protects against
  // DB/backup disclosure while keeping it recoverable for redeploys.
  const plainToken = `sacms_live_${randomBytes(24).toString("hex")}`
  const hashedToken = createHash("sha256").update(plainToken).digest("hex")
  const encryptedToken = encryptValue(plainToken)

  if (existing) {
    await db.apiToken.update({ where: { id: existing.id }, data: { token: hashedToken } })
  } else {
    await db.apiToken.create({
      data: { tenantId, name, token: hashedToken, type: "service", permissions },
    })
  }
  await db.setting.upsert({
    where: { key: settingKey },
    update: { value: encryptedToken },
    create: { key: settingKey, tenantId, value: encryptedToken },
  })
  return plainToken
}

// "https://developer.sacms.cloud" was the old value here — confirmed live
// that it no longer resolves at all (DNS failure, not just unreachable).
// The current live app is https://sacms.cloud (CLAUDE.md's own "Live URL"),
// which does resolve and serves the public API.
const PUBLIC_API_FALLBACK = "https://sacms.cloud"

/**
 * The origin an external process (a remote Vercel Sandbox, a deployed
 * frontend) uses to reach this app's API. `NEXT_PUBLIC_APP_URL` is correct
 * for this app's own browser-facing links, but during local dev it's set to
 * `http://localhost:3000` — reachable from the developer's own browser, but
 * meaningless to a remote Sandbox (it resolves to the Sandbox's own
 * loopback, not this machine) or a real Vercel deployment. Confirmed live:
 * this caused every CMS fetch in an AI Site preview to hit the wrong host
 * and hang for ~9s per request on every single request, which looked like a
 * Turbopack caching bug but wasn't. Fall through to the public app host
 * instead of baking in an address nothing outside this machine can reach.
 */
export function resolveApiOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL
  const unreachable = !configured || /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?\/?$/i.test(configured)
  return unreachable ? PUBLIC_API_FALLBACK : configured.replace(/\/$/, "")
}

/**
 * The complete env set for a deployed frontend: the workspace's custom vars
 * plus the three fixed SACMS_* connection vars (which always win).
 */
export async function resolveFrontendEnv(
  tenantId: string,
  tenantSlug: string,
  apiOrigin: string,
): Promise<Record<string, string>> {
  const custom = await getTenantCustomEnvVars(tenantId).catch(() => ({}))
  const token = await getFrontendDeployToken(tenantId, tenantSlug)
  const formToken = await getFrontendFormToken(tenantId, tenantSlug)
  return {
    ...custom,
    ...publicSacmsEnv(apiOrigin, tenantSlug),
    SACMS_API_KEY: token,
    SACMS_FORM_TOKEN: formToken,
  }
}

/** Render an env record as `.env` file content. */
export function renderDotEnv(env: Record<string, string>): string {
  return (
    Object.entries(env)
      .map(([k, v]) => `${k}=${/[\s"'#\n]/.test(v) ? JSON.stringify(v) : v}`)
      .join("\n") + "\n"
  )
}

/**
 * Persist every env var onto the Vercel project itself (upsert), so a
 * redeploy triggered from Vercel's own dashboard still has them — not just
 * the one deployment SaCMS pushed.
 */
export async function pushEnvToVercelProject(
  projectId: string,
  env: Record<string, string>,
): Promise<{ applied: string[]; failed: { key: string; error: string }[] }> {
  const { upsertVercelProjectEnv } = await import("@/lib/vercel-client")
  const applied: string[] = []
  const failed: { key: string; error: string }[] = []
  for (const [key, value] of Object.entries(env)) {
    try {
      await upsertVercelProjectEnv(projectId, key, value)
      applied.push(key)
    } catch (e: any) {
      failed.push({ key, error: e?.message || "unknown error" })
    }
  }
  return { applied, failed }
}
