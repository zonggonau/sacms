import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { addonUpdateSchema } from "@/lib/validations/pricing"
import { toFeaturesJson } from "@/lib/pricing"
import { isPricingRecordUsed, recordPricingChange } from "@/lib/billing/pricing-audit"
import {
  mapPricingPrismaError,
  pricingAuditMeta,
  revalidatePricingPages,
} from "@/lib/billing/pricing-route-helpers"

function serializeAddon(addon: any) {
  return { ...addon, amountUnits: addon.amountUnits === null ? null : Number(addon.amountUnits) }
}

export const PATCH = withAdminAuth(async (request, context, { session }) => {
  const { id } = await context.params
  const parsed = await readJson(request, addonUpdateSchema)
  if (!parsed.ok) return parsed.response

  try {
    const res = await db.$transaction(
      async (tx) => {
        const existing = await tx.addon.findUnique({ where: { id } })
        if (!existing) return apiError("not_found", { message: "Addon tidak ditemukan" })

        const effectivePrice = parsed.data.price !== undefined ? parsed.data.price : existing.price
        const effectiveYearly = parsed.data.yearlyPrice !== undefined ? parsed.data.yearlyPrice : existing.yearlyPrice
        if (typeof effectivePrice === "number" && effectivePrice > 0 && effectiveYearly === 0) {
          return apiError("validation", {
            message: "Harga tahunan tidak boleh 0 untuk addon berbayar. Kosongkan untuk otomatis (10× bulanan).",
          })
        }

        const slugChanged = Boolean(parsed.data.slug && parsed.data.slug !== existing.slug)
        const aliasChanged =
          parsed.data.checkoutAlias !== undefined && parsed.data.checkoutAlias !== existing.checkoutAlias

        if ((slugChanged || aliasChanged) && (await isPricingRecordUsed(tx, "addon", existing))) {
          return apiError("conflict", { message: "Slug atau checkout alias yang sudah digunakan tidak boleh diubah." })
        }

        if (slugChanged && parsed.data.slug) {
          const slugTaken = await tx.addon.findUnique({ where: { slug: parsed.data.slug } })
          if (slugTaken) return apiError("conflict", { message: `Addon dengan slug "${parsed.data.slug}" sudah ada` })
        }

        const { amountUnits, features, ...rest } = parsed.data
        const addon = await tx.addon.update({
          where: { id },
          data: {
            ...rest,
            ...(amountUnits !== undefined ? { amountUnits: amountUnits === null ? null : BigInt(amountUnits) } : {}),
            features: toFeaturesJson(features),
          },
        })
        await recordPricingChange(tx, session.user.id, "addon", "updated", addon, existing, pricingAuditMeta(request))
        return NextResponse.json({ addon: serializeAddon(addon) })
      },
      { isolationLevel: "Serializable" },
    )
    if (res.ok) revalidatePricingPages()
    return res
  } catch (err) {
    const mapped = mapPricingPrismaError(err)
    if (mapped) return mapped
    throw err
  }
}, { allowRoles: ["finance"] })

export const DELETE = withAdminAuth(async (request, context, { session }) => {
  const { id } = await context.params
  try {
    const res = await db.$transaction(
      async (tx) => {
        const existing = await tx.addon.findUnique({ where: { id } })
        if (!existing) return apiError("not_found", { message: "Addon tidak ditemukan" })

        if (await isPricingRecordUsed(tx, "addon", existing)) {
          return apiError("conflict", {
            message: "Paket sudah digunakan. Nonaktifkan paket untuk menghentikan penjualan baru.",
          })
        }
        await tx.addon.delete({ where: { id } })
        await recordPricingChange(tx, session.user.id, "addon", "deleted", existing, undefined, pricingAuditMeta(request))
        return NextResponse.json({ success: true })
      },
      { isolationLevel: "Serializable" },
    )
    if (res.ok) revalidatePricingPages()
    return res
  } catch (err) {
    const mapped = mapPricingPrismaError(err)
    if (mapped) return mapped
    throw err
  }
}, { allowRoles: ["finance"] })
