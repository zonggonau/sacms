/**
 * Enterprise License System
 * 
 * Handles license key generation (admin), validation, caching,
 * and enterprise mode activation for self-hosted instances.
 */

import fs from "fs"
import path from "path"
import crypto from "crypto"
import { db } from "./database"

const LICENSE_SERVER_URL = process.env.LICENSE_SERVER_URL || ""

// RSA key paths (for offline validation)
const PUBLIC_KEY_PATH = path.join(process.cwd(), "keys", "license-public.pem")
const PRIVATE_KEY_PATH = path.join(process.cwd(), "keys", "license-private.pem")

/**
 * The private key signs every license generated from Admin > License — it
 * must NEVER be committed or baked into the Docker image (only the public
 * key is, see Dockerfile), so `keys/license-private.pem` only exists on a
 * dev machine. Production instead supplies it via the `LICENSE_PRIVATE_KEY`
 * env var (set once in the server's own `.env`, never in git), falling back
 * to the local file for dev convenience. Accepts the PEM with literal
 * newlines or with escaped "\n", since most .env tooling can't hold a real
 * multi-line value.
 */
function readPrivateKey(): string {
  const fromEnv = process.env.LICENSE_PRIVATE_KEY
  if (fromEnv?.trim()) {
    return fromEnv.includes("\\n") ? fromEnv.replace(/\\n/g, "\n") : fromEnv
  }
  return fs.readFileSync(PRIVATE_KEY_PATH, "utf-8")
}

let cachedPublicKey: string | null = null

function readPublicKey(): string {
  const fromEnv = process.env.LICENSE_PUBLIC_KEY
  if (fromEnv?.trim()) {
    return fromEnv.includes("\\n") ? fromEnv.replace(/\\n/g, "\n") : fromEnv
  }
  if (!cachedPublicKey) {
    cachedPublicKey = fs.readFileSync(PUBLIC_KEY_PATH, "utf-8")
  }
  return cachedPublicKey
}

export interface LicensePayload {
  sub: string       // customer ID
  name: string      // customer name
  email?: string
  org?: string
  type: "enterprise" | "partner" | "trial"
  features: string[]
  /** Pooled storage grant in GB at issuance time (account-level licenses
   *  only) — see EnterpriseLicense.storageGb for the admin-adjustable
   *  current value this is a fallback for. */
  storageGb?: number
  /** AI credit grant at issuance time (account-level licenses only) — see
   *  EnterpriseLicense.aiCredits for the admin-adjustable current value. */
  aiCredits?: number
  /** Workspace-count entitlement at issuance time (account-level licenses
   *  only) — see EnterpriseLicense.maxWorkspaces for the admin-adjustable
   *  current value. undefined = no workspace entitlement from this license. */
  maxWorkspaces?: number
  iat: number       // issued at (unix)
  exp: number       // expires at (unix)
  jti: string       // unique key ID (for revocation)
}

export interface LicenseResult {
  valid: boolean
  customerName?: string
  customerEmail?: string
  organization?: string
  type?: string
  features?: string[]
  storageGb?: number
  aiCredits?: number
  maxWorkspaces?: number
  expiresAt?: Date
  issuedAt?: Date
  daysRemaining?: number
  status?: "active" | "expired" | "revoked" | "invalid"
  error?: string
  /** True once `expiresAt` has passed but the 7-day grace window (FR-ENT-005)
   *  hasn't ended yet — `valid` stays true through grace so the install keeps
   *  working, but the UI should warn and `daysRemaining` is already 0. */
  inGracePeriod?: boolean
  /** Days left in the grace window before a hard lockout — only set once
   *  the license has actually expired (inGracePeriod or fully locked out). */
  graceDaysRemaining?: number
}

/** FR-ENT-005: an expired license keeps working for 7 days past `expiresAt`
 *  before the self-hosted instance actually locks out (see
 *  api/cron/license-check/route.ts, which reads `valid` to decide the
 *  Redis lockout flag src/proxy.ts enforces). */
export const LICENSE_GRACE_PERIOD_DAYS = 7
const GRACE_PERIOD_MS = LICENSE_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000

/** Computes the grace-aware `valid`/`inGracePeriod`/`graceDaysRemaining`
 *  trio for a license whose hard expiry is `expiresAt`. */
function computeGraceStatus(expiresAt: Date, now: Date = new Date()) {
  const graceEndsAt = new Date(expiresAt.getTime() + GRACE_PERIOD_MS)
  const isExpired = now > expiresAt
  const graceOver = now > graceEndsAt
  return {
    valid: !graceOver,
    inGracePeriod: isExpired && !graceOver,
    graceDaysRemaining: isExpired ? Math.max(0, Math.ceil((graceEndsAt.getTime() - now.getTime()) / 86400000)) : undefined,
  }
}

// ─── LICENSE KEY GENERATION (Admin only) ─────────────────────────────

/**
 * Generate an RSA-signed license key
 * Call this from an admin API endpoint
 */
export function generateLicenseKey(payload: Omit<LicensePayload, "iat" | "jti">): string {
  const fullPayload: LicensePayload = {
    ...payload,
    iat: Math.floor(Date.now() / 1000),
    jti: crypto.randomUUID(),
  }

  const privateKey = readPrivateKey()
  const payloadStr = JSON.stringify(fullPayload)
  const signature = crypto.sign("sha256", Buffer.from(payloadStr), privateKey)

  // Format: SACMS-{base64(payload)}.{base64(signature)}
  const encodedPayload = Buffer.from(payloadStr).toString("base64url")
  const encodedSig = signature.toString("base64url")

  return `SACMS-${encodedPayload}.${encodedSig}`
}

// ─── LICENSE VALIDATION ─────────────────────────────────────────────

/**
 * Parse and verify a license key (offline — RSA signature)
 */
export function parseLicenseKey(licenseKey: string): { payload: LicensePayload | null; error?: string } {
  try {
    // Format: SACMS-{payload}.{signature}
    if (!licenseKey.startsWith("SACMS-")) {
      return { payload: null, error: "Invalid license key format" }
    }

    const keyData = licenseKey.slice(6) // Remove "SACMS-"
    const dotIndex = keyData.lastIndexOf(".")
    if (dotIndex === -1) {
      return { payload: null, error: "Invalid license key format: missing signature" }
    }

    const encodedPayload = keyData.slice(0, dotIndex)
    const encodedSig = keyData.slice(dotIndex + 1)

    const payloadStr = Buffer.from(encodedPayload, "base64url").toString("utf-8")
    const signature = Buffer.from(encodedSig, "base64url")

    // Verify RSA signature using cached public key (supports LICENSE_PUBLIC_KEY env)
    const publicKey = readPublicKey()
    const isValid = crypto.verify("sha256", Buffer.from(payloadStr), publicKey, signature)

    if (!isValid) {
      return { payload: null, error: "Invalid license key signature" }
    }

    const payload: LicensePayload = JSON.parse(payloadStr)
    return { payload }
  } catch {
    return { payload: null, error: "Failed to parse license key" }
  }
}

/**
 * Check if a license is expired
 */
export function isLicenseExpired(payload: LicensePayload): boolean {
  return Date.now() > payload.exp * 1000
}

// ─── DATABASE OPERATIONS ────────────────────────────────────────────

/**
 * Fetch license from DB by key
 */
export async function getLicenseFromDb(licenseKey: string) {
  return db.enterpriseLicense.findUnique({
    where: { licenseKey },
  })
}

/**
 * Update validation timestamp
 */
export async function recordValidation(licenseKey: string) {
  await db.enterpriseLicense.update({
    where: { licenseKey },
    data: {
      lastValidatedAt: new Date(),
      validatedCount: { increment: 1 },
    },
  })
}

// ─── CACHE MANAGEMENT ───────────────────────────────────────────────

/**
 * Upsert the local license cache (per tenant)
 */
export async function upsertLicenseCache(result: LicenseResult, tenantId: string, licenseKey: string) {
  if (!result.valid || !result.expiresAt || !result.issuedAt) return

  await db.licenseCache.upsert({
    where: { id: tenantId },
    update: {
      licenseKey,
      customerName: result.customerName || "",
      customerEmail: result.customerEmail,
      type: result.type || "",
      features: result.features || [],
      storageGb: result.storageGb ?? null,
      aiCredits: result.aiCredits ?? null,
      maxWorkspaces: result.maxWorkspaces ?? null,
      issuedAt: result.issuedAt,
      expiresAt: result.expiresAt,
      lastValidatedAt: new Date(),
      status: result.status || "active",
    },
    create: {
      id: tenantId,
      licenseKey,
      customerName: result.customerName || "",
      customerEmail: result.customerEmail,
      type: result.type || "",
      features: result.features || [],
      storageGb: result.storageGb ?? null,
      aiCredits: result.aiCredits ?? null,
      maxWorkspaces: result.maxWorkspaces ?? null,
      issuedAt: result.issuedAt,
      expiresAt: result.expiresAt,
      lastValidatedAt: new Date(),
      status: result.status || "active",
    },
  })
}

/**
 * Tombstone a revoked license inside LicenseCache immediately so neither
 * getCachedLicense() nor offline RSA fallback can reactivate a revoked key.
 */
async function persistRevokedLicenseCache(
  tenantId: string,
  licenseKey: string,
  meta?: { customerName?: string; customerEmail?: string | null; type?: string },
) {
  try {
    const now = new Date()
    await db.licenseCache?.upsert?.({
      where: { id: tenantId },
      update: {
        licenseKey,
        status: "revoked",
        lastValidatedAt: now,
      },
      create: {
        id: tenantId,
        licenseKey,
        customerName: meta?.customerName || "",
        customerEmail: meta?.customerEmail ?? null,
        type: meta?.type || "enterprise",
        features: [],
        issuedAt: now,
        expiresAt: now,
        lastValidatedAt: now,
        status: "revoked",
      },
    })
  } catch {
    // Non-fatal in minimal unit-test mocks without licenseCache.upsert
  }
}

/**
 * Get cached license info
 */
export async function getCachedLicense(tenantId: string): Promise<LicenseResult | null> {
  try {
    const cached = await db.licenseCache.findUnique({
      where: { id: tenantId },
    })
    if (!cached) return null

    // Authoritative local revocation check: never let a cached "active" row mask a
    // license revoked in EnterpriseLicense during the 24h cache window.
    if (cached.status !== "revoked" && cached.licenseKey) {
      const dbRecord = await getLicenseFromDb(cached.licenseKey).catch(() => null)
      if (dbRecord?.status === "revoked") {
        await persistRevokedLicenseCache(tenantId, cached.licenseKey, dbRecord)
        return {
          valid: false,
          customerName: cached.customerName,
          customerEmail: cached.customerEmail ?? undefined,
          type: cached.type,
          features: cached.features as string[],
          expiresAt: cached.expiresAt,
          issuedAt: cached.issuedAt,
          daysRemaining: 0,
          status: "revoked",
        }
      }
    }

    // Enforce 24-hour cache TTL so revoked/expired licenses re-validate periodically
    const CACHE_TTL_MS = 24 * 60 * 60 * 1000
    if (cached.status !== "revoked" && cached.lastValidatedAt && Date.now() - cached.lastValidatedAt.getTime() > CACHE_TTL_MS) {
      return null
    }

    // Revocation is immediate, no grace — unlike a plain expiry below.
    if (cached.status === "revoked") {
      return {
        valid: false,
        customerName: cached.customerName,
        customerEmail: cached.customerEmail ?? undefined,
        type: cached.type,
        features: cached.features as string[],
        expiresAt: cached.expiresAt,
        issuedAt: cached.issuedAt,
        daysRemaining: 0,
        status: "revoked",
      }
    }

    const grace = computeGraceStatus(cached.expiresAt)
    return {
      ...grace,
      customerName: cached.customerName,
      customerEmail: cached.customerEmail ?? undefined,
      type: cached.type,
      features: cached.features as string[],
      storageGb: cached.storageGb ?? undefined,
      aiCredits: cached.aiCredits ?? undefined,
      maxWorkspaces: cached.maxWorkspaces ?? undefined,
      expiresAt: cached.expiresAt,
      issuedAt: cached.issuedAt,
      daysRemaining: Math.max(0, Math.floor((cached.expiresAt.getTime() - Date.now()) / 86400000)),
      status: cached.expiresAt < new Date() ? "expired" : "active",
    }
  } catch {
    return null
  }
}

// ─── MAIN VALIDATION FLOW ───────────────────────────────────────────

/**
 * Full license validation pipeline:
 * 1. Check local cache (still valid within 24h window)
 * 2. Online validation via license server
 * 3. Fallback to offline RSA verification
 */
/**
 * LicenseCache key for the instance-wide (self-hosted) license. It never names
 * a real tenant: validateLicense() skips the tenant lookup for it and falls
 * back to the LICENSE_KEY env var.
 */
export const INSTANCE_LICENSE_ID = "globalId"

export async function validateLicense(
  tenantId: string,
  providedKey?: string,
  options?: { forceRefresh?: boolean },
): Promise<LicenseResult> {
  const existingCacheRow = await db.licenseCache?.findUnique?.({
    where: { id: tenantId },
    select: { licenseKey: true, status: true },
  }).catch(() => null)

  let key = providedKey
  if (!key) {
    key = existingCacheRow?.licenseKey || ""
    if (!key && tenantId !== INSTANCE_LICENSE_ID) {
      const tenant = await db.tenant?.findUnique?.({ where: { id: tenantId }, select: { licenseKey: true } }).catch(() => null)
      key = tenant?.licenseKey || ""
    }
    // Only fall back to the instance-wide LICENSE_KEY env var for INSTANCE_LICENSE_ID
    // so free/individual tenant cache rows never inherit the server env key.
    if (!key && tenantId === INSTANCE_LICENSE_ID) {
      key = process.env.LICENSE_KEY || ""
    }
  }
  
  if (!key) {
    return { valid: false, status: "invalid", error: "No license key configured" }
  }

  // Step 0: Check the issuing record for an explicit revoke — authoritative,
  // checked before trusting any cache or offline signature verification.
  const dbRecord = await getLicenseFromDb(key).catch(() => null)
  if (dbRecord?.status === "revoked") {
    await persistRevokedLicenseCache(tenantId, key, dbRecord)
    return {
      valid: false,
      status: "revoked",
      error: "License has been revoked",
      customerName: dbRecord.customerName,
      customerEmail: dbRecord.customerEmail ?? undefined,
      organization: dbRecord.organization ?? undefined,
      type: dbRecord.type,
    }
  }

  // If this exact key was previously tombstoned as revoked (e.g. from online Step 4),
  // never allow offline RSA fallback to reactivate it.
  if (existingCacheRow?.status === "revoked" && existingCacheRow.licenseKey === key) {
    return { valid: false, status: "revoked", error: "License has been revoked" }
  }

  // Step 1: Check cache (unless caller requested a forced fresh validation or passed a different key)
  if (!options?.forceRefresh && (!providedKey || existingCacheRow?.licenseKey === key)) {
    const cached = await getCachedLicense(tenantId)
    if (cached?.valid && cached.status === "active") {
      recordValidation(key).catch(() => {})
      return cached
    }
  }

  // Step 2: Parse & verify offline (RSA signature)
  const { payload, error } = parseLicenseKey(key)
  if (!payload) {
    return { valid: false, status: "invalid", error: error || "Invalid license key" }
  }

  // Step 3: Check expiry (grace-aware — see computeGraceStatus/FR-ENT-005)
  if (isLicenseExpired(payload)) {
    const grace = computeGraceStatus(new Date(payload.exp * 1000))
    return {
      ...grace,
      customerName: payload.name,
      type: payload.type,
      features: payload.features,
      storageGb: dbRecord?.storageGb ?? payload.storageGb,
      aiCredits: dbRecord?.aiCredits ?? payload.aiCredits,
      maxWorkspaces: dbRecord?.maxWorkspaces ?? payload.maxWorkspaces,
      expiresAt: new Date(payload.exp * 1000),
      issuedAt: new Date(payload.iat * 1000),
      daysRemaining: 0,
      status: "expired",
      error: grace.valid ? "License key has expired — in grace period" : "License key has expired",
    }
  }

  // Step 4: Online validation (optional — try license server)
  if (LICENSE_SERVER_URL) {
    try {
      const res = await fetch(`${LICENSE_SERVER_URL}/api/enterprise/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ licenseKey: key }),
        signal: AbortSignal.timeout(5000),
      })

      if (res.ok) {
        const data = await res.json()
        // Check if server says revoked — tombstone immediately so offline fallback cannot reactivate
        if (data.status === "revoked") {
          await persistRevokedLicenseCache(tenantId, key, {
            customerName: data.customerName || payload.name,
            customerEmail: data.customerEmail || payload.email,
            type: data.type || payload.type,
          })
          return { valid: false, status: "revoked", error: "License has been revoked" }
        }

        const isOnlineValid = data.valid !== false
        const parsedExpires = data.expiresAt ? new Date(data.expiresAt) : new Date(payload.exp * 1000)
        const parsedIssued = data.issuedAt ? new Date(data.issuedAt) : new Date(payload.iat * 1000)
        const expiresAt = Number.isFinite(parsedExpires.getTime()) ? parsedExpires : new Date(payload.exp * 1000)
        const issuedAt = Number.isFinite(parsedIssued.getTime()) ? parsedIssued : new Date(payload.iat * 1000)

        const result: LicenseResult = {
          valid: isOnlineValid,
          customerName: data.customerName || payload.name,
          customerEmail: data.customerEmail || payload.email,
          organization: data.organization,
          type: data.type || payload.type,
          features: data.features || payload.features,
          storageGb: dbRecord?.storageGb ?? data.storageGb ?? payload.storageGb,
          aiCredits: dbRecord?.aiCredits ?? data.aiCredits ?? payload.aiCredits,
          maxWorkspaces: dbRecord?.maxWorkspaces ?? data.maxWorkspaces ?? payload.maxWorkspaces,
          expiresAt,
          issuedAt,
          daysRemaining: Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 86400000)),
          status: isOnlineValid ? "active" : (data.status === "expired" ? "expired" : "invalid"),
        }
        await upsertLicenseCache(result, tenantId, key)
        recordValidation(key).catch(() => {})
        return result
      }
    } catch {
      // License server unreachable — fall through to offline validation
    }
  }

  // Step 5: Offline validation result
  const result: LicenseResult = {
    valid: true,
    customerName: payload.name,
    customerEmail: payload.email,
    organization: payload.org,
    type: payload.type,
    features: payload.features,
    // DB value wins when a local EnterpriseLicense row exists (lets an admin
    // adjust the storage grant without reissuing the signed key) — falls
    // back to what was actually signed when there's no local row (e.g. a
    // standalone self-hosted install, which deliberately never gets one).
    storageGb: dbRecord?.storageGb ?? payload.storageGb,
    aiCredits: dbRecord?.aiCredits ?? payload.aiCredits,
    maxWorkspaces: dbRecord?.maxWorkspaces ?? payload.maxWorkspaces,
    expiresAt: new Date(payload.exp * 1000),
    issuedAt: new Date(payload.iat * 1000),
    daysRemaining: Math.max(0, Math.floor((payload.exp * 1000 - Date.now()) / 86400000)),
    status: "active",
  }

  await upsertLicenseCache(result, tenantId, key)
  recordValidation(key).catch(() => {})
  return result
}

// ─── ENTERPRISE MODE CHECK ──────────────────────────────────────────

/**
 * Quick check: is this instance in enterprise mode?
 * Lightweight — reads cache + DB
 */
export async function isEnterpriseTenant(tenantId: string, userId?: string): Promise<boolean> {
  const cached = await getCachedLicense(tenantId)
  if (cached?.valid && cached.type === "enterprise") return true

  const result = await validateLicense(tenantId)
  if (result.valid && result.type === "enterprise") return true

  // Fallback to checking global license
  if (tenantId !== INSTANCE_LICENSE_ID) {
    const globalCached = await getCachedLicense(INSTANCE_LICENSE_ID)
    if (globalCached?.valid && globalCached.type === "enterprise") return true
    
    const globalResult = await validateLicense(INSTANCE_LICENSE_ID)
    if (globalResult.valid && globalResult.type === "enterprise") return true
  }

  // Fallback to checking user's license
  if (userId && tenantId !== userId) {
    const userCached = await getCachedLicense(userId)
    if (userCached?.valid && userCached.type === "enterprise") return true
    
    const userResult = await validateLicense(userId)
    if (userResult.valid && userResult.type === "enterprise") return true
  }

  return false
}

/**
 * Get all current license status (for UI)
 */
export async function getLicenseStatus(tenantId: string): Promise<LicenseResult> {
  const cached = await getCachedLicense(tenantId)
  if (cached) return cached

  return validateLicense(tenantId)
}
