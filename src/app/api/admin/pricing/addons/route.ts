import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { addonSchema } from "@/lib/validations/pricing"
import { toFeaturesJson } from "@/lib/pricing"
import { recordPricingChange } from "@/lib/billing/pricing-audit"
import {
  mapPricingPrismaError,
  pricingAuditMeta,
  revalidatePricingPages,
} from "@/lib/billing/pricing-route-helpers"

function serializeAddon(addon: any) {
  return { ...addon, amountUnits: addon.amountUnits === null ? null : Number(addon.amountUnits) }
}

export const GET = withAdminAuth(async () => {
  const addons = await db.addon.findMany({ orderBy: { order: "asc" } })
  return NextResponse.json({ addons: addons.map(serializeAddon) })
}, { allowRoles: ["employee", "finance"] })

export const POST = withAdminAuth(async (request, _context, { session }) => {
  const parsed = await readJson(request, addonSchema)
  if (!parsed.ok) return parsed.response

  try {
    const res = await db.$transaction(async (tx) => {
      const existing = await tx.addon.findUnique({ where: { slug: parsed.data.slug } })
      if (existing) return apiError("conflict", { message: `Addon dengan slug "${parsed.data.slug}" sudah ada` })

      const { amountUnits, features, ...rest } = parsed.data
      const addon = await tx.addon.create({
        data: {
          ...rest,
          amountUnits: amountUnits !== undefined && amountUnits !== null ? BigInt(amountUnits) : null,
          features: toFeaturesJson(features),
        },
      })
      await recordPricingChange(tx, session.user.id, "addon", "created", addon, undefined, pricingAuditMeta(request))
      return NextResponse.json({ addon: serializeAddon(addon) }, { status: 201 })
    })
    if (res.ok) revalidatePricingPages()
    return res
  } catch (err) {
    const mapped = mapPricingPrismaError(err)
    if (mapped) return mapped
    throw err
  }
}, { allowRoles: ["finance"] })
