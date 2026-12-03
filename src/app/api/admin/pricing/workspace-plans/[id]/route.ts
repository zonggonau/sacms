import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { workspacePlanUpdateSchema } from "@/lib/validations/pricing"
import { toFeaturesJson } from "@/lib/pricing"
import { isPricingRecordUsed, recordPricingChange } from "@/lib/billing/pricing-audit"
import {
  mapPricingPrismaError,
  pricingAuditMeta,
  revalidatePricingPages,
} from "@/lib/billing/pricing-route-helpers"

export const PATCH = withAdminAuth(async (request, context, { session }) => {
  const { id } = await context.params
  const parsed = await readJson(request, workspacePlanUpdateSchema)
  if (!parsed.ok) return parsed.response

  try {
    const res = await db.$transaction(
      async (tx) => {
        const existing = await tx.workspacePlan.findUnique({ where: { id } })
        if (!existing) return apiError("not_found", { message: "Plan tidak ditemukan" })

        if (existing.slug.toLowerCase() === "free" && parsed.data.isActive === false) {
          return apiError("validation", { message: "Paket default \"free\" tidak boleh dinonaktifkan." })
        }

        const effectivePrice = parsed.data.price ?? existing.price
        const effectiveYearly = parsed.data.yearlyPrice !== undefined ? parsed.data.yearlyPrice : existing.yearlyPrice
        if (effectivePrice > 0 && effectiveYearly === 0) {
          return apiError("validation", {
            message: "Harga tahunan tidak boleh 0 untuk paket berbayar. Kosongkan untuk otomatis (10× bulanan).",
          })
        }

        if (parsed.data.slug && parsed.data.slug !== existing.slug) {
          if (await isPricingRecordUsed(tx, "workspacePlan", existing)) {
            return apiError("conflict", { message: "Slug yang sudah digunakan tidak boleh diubah." })
          }
          const slugTaken = await tx.workspacePlan.findUnique({ where: { slug: parsed.data.slug } })
          if (slugTaken) return apiError("conflict", { message: `Plan dengan slug "${parsed.data.slug}" sudah ada` })
        }

        const plan = await tx.workspacePlan.update({
          where: { id },
          data: { ...parsed.data, features: toFeaturesJson(parsed.data.features) },
        })
        await recordPricingChange(tx, session.user.id, "workspacePlan", "updated", plan, existing, pricingAuditMeta(request))
        return NextResponse.json({ plan })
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
        const existing = await tx.workspacePlan.findUnique({ where: { id } })
        if (!existing) return apiError("not_found", { message: "Plan tidak ditemukan" })

        if (await isPricingRecordUsed(tx, "workspacePlan", existing)) {
          return apiError("conflict", {
            message: "Paket sudah digunakan. Nonaktifkan paket untuk menghentikan penjualan baru.",
          })
        }
        await tx.workspacePlan.delete({ where: { id } })
        await recordPricingChange(tx, session.user.id, "workspacePlan", "deleted", existing, undefined, pricingAuditMeta(request))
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
