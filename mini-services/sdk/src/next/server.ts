import "server-only"
import { SaCMS } from "../client"
import { readEnv, type SacmsEnv } from "./env"

// Server-only SaCMS clients. "server-only" makes the build fail if a
// "use client" file imports this module, so tokens cannot reach the browser.

export type SacmsSetup =
  | { ok: true; client: SaCMS; env: SacmsEnv }
  | { ok: false; missing: string[] }

function build(env: SacmsEnv, token: string | undefined): SaCMS {
  return new SaCMS({ baseUrl: env.baseUrl, tenant: env.tenant, token, timeoutMs: 10_000 })
}

let reader: SacmsSetup | undefined
let writer: SacmsSetup | undefined
let admin: SacmsSetup | undefined

/** Read client for public pages. Uses SACMS_API_TOKEN (or SACMS_API_KEY) when set. */
export function getSacms(): SacmsSetup {
  if (reader) return reader
  const result = readEnv()
  if (!result.ok) return (reader = { ok: false, missing: result.missing })
  return (reader = { ok: true, client: build(result.env, result.env.token), env: result.env })
}

/** Client for form submissions (DRAFT entries). SACMS_FORM_TOKEN, else the read token. */
export function getSacmsWriter(): SacmsSetup {
  if (writer) return writer
  const result = readEnv()
  if (!result.ok) return (writer = { ok: false, missing: result.missing })
  if (!result.env.formToken) return (writer = { ok: false, missing: ["SACMS_FORM_TOKEN"] })
  return (writer = { ok: true, client: build(result.env, result.env.formToken), env: result.env })
}

/** Client for create/update/delete by site managers. SACMS_ADMIN_TOKEN, else the read token. */
export function getSacmsAdmin(): SacmsSetup {
  if (admin) return admin
  const result = readEnv()
  if (!result.ok) return (admin = { ok: false, missing: result.missing })
  if (!result.env.adminToken) return (admin = { ok: false, missing: ["SACMS_ADMIN_TOKEN"] })
  return (admin = { ok: true, client: build(result.env, result.env.adminToken), env: result.env })
}

/** Forget the cached clients (tests, or after env changes in dev). */
export function resetSacmsClients(): void {
  reader = writer = admin = undefined
}
