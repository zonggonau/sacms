/**
 * POST /api/enterprise/validate
 * Validates a license key (called by self-hosted instances)
 * This is the LICENSE SERVER endpoint
 */
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { parseLicenseKey, isLicenseExpired } from "@/lib/license"
import { rateLimit } from "@/lib/rate-limit"
import { getClientIp } from "@/lib/client-ip"

export const dynamic = "force-dynamic"

const validateSchema = z.object({
  licenseKey: z.string().trim().min(1, "licenseKey is required").max(8000),
})

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request) || "unknown"
    const rl = await rateLimit(`enterprise:validate:${ip}`, { limit: 60, windowSeconds: 60 })
    if (!rl.success) {
      return NextResponse.json({ valid: false, error: "Too many validation requests" }, { status: 429 })
    }

    const rawBody = await request.json().catch(() => null)
    const parsed = validateSchema.safeParse(rawBody)
    if (!parsed.success) {
      return NextResponse.json({ valid: false, error: "licenseKey is required" }, { status: 400 })
    }
    const { licenseKey } = parsed.data

    // 1. Parse & verify RSA signature
    const { payload, error } = parseLicenseKey(licenseKey)
    if (!payload) {
      return NextResponse.json({ valid: false, error }, { status: 400 })
    }

    // 2. Check DB record
    const license = await db.enterpriseLicense.findUnique({
      where: { licenseKey },
    })

    if (!license) {
      return NextResponse.json(
        {
          valid: false,
          error: "License key not found in our records. Please contact SaCMS support.",
        },
        { status: 404 },
      )
    }

    // 3. Check status
    if (license.status === "revoked") {
      return NextResponse.json({
        valid: false,
        status: "revoked",
        error: "This license has been revoked.",
      })
    }

    // 4. Check expiry (both signed payload exp & authoritative DB expiresAt)
    const now = new Date()
    if (isLicenseExpired(payload) || license.expiresAt < now) {
      return NextResponse.json({
        valid: false,
        status: "expired",
        customerName: license.customerName,
        customerEmail: license.customerEmail,
        organization: license.organization,
        type: license.type,
        features: license.features,
        storageGb: license.storageGb,
        aiCredits: license.aiCredits,
        maxWorkspaces: license.maxWorkspaces,
        expiresAt: license.expiresAt,
        issuedAt: license.issuedAt,
        error: "License has expired. Please renew.",
      })
    }

    // 5. Update validation record
    await db.enterpriseLicense.update({
      where: { id: license.id },
      data: {
        lastValidatedAt: now,
        validatedCount: { increment: 1 },
      },
    })

    return NextResponse.json({
      valid: true,
      customerName: license.customerName,
      customerEmail: license.customerEmail,
      organization: license.organization,
      type: license.type,
      features: license.features,
      storageGb: license.storageGb,
      aiCredits: license.aiCredits,
      maxWorkspaces: license.maxWorkspaces,
      expiresAt: license.expiresAt,
      issuedAt: license.issuedAt,
      status: "active",
    })
  } catch (err) {
    console.error("License validation error:", err)
    return NextResponse.json({ valid: false, error: "Validation failed" }, { status: 500 })
  }
}
