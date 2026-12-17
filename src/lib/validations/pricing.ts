import { z } from "zod/v4"

const INT4_MAX = 2_147_483_647
const MAX_IDR_PRICE = 1_000_000_000

// Strict non-coercing numeric helpers so empty strings / null / booleans NEVER silently coerce to 0.
const strictInt = (min = 0, max = INT4_MAX) =>
  z.number({ error: "Harus berupa angka bulat yang valid" }).int("Harus berupa bilangan bulat").min(min).max(max)

const strictOptionalInt = (min = 0, max = INT4_MAX) =>
  z.union([strictInt(min, max), z.null()]).optional()

const strictIdrPrice = strictInt(0, MAX_IDR_PRICE)
const strictOptionalIdrPrice = strictOptionalInt(0, MAX_IDR_PRICE)

const safeCtaHrefSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) => {
      if (!val) return true
      if (val.startsWith("/") && !val.startsWith("//")) return true
      try {
        return new URL(val).protocol === "https:"
      } catch {
        return false
      }
    },
    { message: "CTA URL harus berupa path internal (/...) atau URL https://" },
  )
  .optional()
  .nullable()

// Pricing plan slugs are stable identifiers referenced by checkout/billing
// code (Subscription.plan, addon checkout aliases, etc.) and include underscores.
const pricingSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9]+([_-][a-z0-9]+)*$/, "Slug harus huruf kecil, angka, tanda hubung (-) atau garis bawah (_)")

const featuresSchema = z.array(z.string().max(300)).max(50).optional().nullable()

const yearlyPriceConsistency = (
  data: { price?: number | null; yearlyPrice?: number | null },
  ctx: z.RefinementCtx,
) => {
  if (
    typeof data.price === "number" &&
    data.price > 0 &&
    data.yearlyPrice !== undefined &&
    data.yearlyPrice !== null &&
    data.yearlyPrice === 0
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["yearlyPrice"],
      message: "Harga tahunan tidak boleh 0 untuk paket berbayar. Kosongkan untuk otomatis (10× bulanan).",
    })
  }
}

const accountPlanBaseSchema = z.object({
  slug: pricingSlugSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional().nullable(),
  price: strictIdrPrice,
  yearlyPrice: strictOptionalIdrPrice,
  maxWorkspaces: strictInt(0, INT4_MAX),
  features: featuresSchema,
  isPopular: z.boolean().optional(),
  ctaText: z.string().max(100).optional().nullable(),
  ctaHref: safeCtaHrefSchema,
  isActive: z.boolean().optional(),
  order: strictInt(0, 10000).optional(),
})
export const accountPlanSchema = accountPlanBaseSchema.superRefine(yearlyPriceConsistency)
export const accountPlanUpdateSchema = accountPlanBaseSchema.partial().superRefine(yearlyPriceConsistency)
export type AccountPlanInput = z.infer<typeof accountPlanSchema>

const workspacePlanBaseSchema = z.object({
  slug: pricingSlugSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional().nullable(),
  price: strictIdrPrice,
  yearlyPrice: strictOptionalIdrPrice,
  maxContentTypes: strictInt(0, INT4_MAX),
  maxContentEntries: strictInt(0, INT4_MAX),
  maxTeamMembers: strictInt(0, INT4_MAX),
  maxStorageMb: strictInt(0, INT4_MAX),
  maxApiCalls: strictInt(0, INT4_MAX),
  fairUseBandwidthGb: strictOptionalInt(0, INT4_MAX),
  features: featuresSchema,
  isActive: z.boolean().optional(),
  order: strictInt(0, 10000).optional(),
})
export const workspacePlanSchema = workspacePlanBaseSchema.superRefine(yearlyPriceConsistency)
export const workspacePlanUpdateSchema = workspacePlanBaseSchema.partial().superRefine(yearlyPriceConsistency)
export type WorkspacePlanInput = z.infer<typeof workspacePlanSchema>

export const aiCreditPackSchema = z.object({
  slug: pricingSlugSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional().nullable(),
  credits: strictInt(1, INT4_MAX),
  priceUsd: z.number({ error: "Harga USD harus angka valid" }).finite().min(0).max(1_000_000),
  price: strictIdrPrice,
  badge: z.string().max(100).optional().nullable(),
  features: featuresSchema,
  isActive: z.boolean().optional(),
  order: strictInt(0, 10000).optional(),
})
export const aiCreditPackUpdateSchema = aiCreditPackSchema.partial()
export type AiCreditPackInput = z.infer<typeof aiCreditPackSchema>

const addonBaseSchema = z.object({
  slug: pricingSlugSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional().nullable(),
  icon: z.string().max(100).optional().nullable(),
  price: strictOptionalIdrPrice,
  priceLabel: z.string().max(100).optional().nullable(),
  unit: z.string().max(50).optional().nullable(),
  featureKey: z.string().max(100).optional().nullable(),
  checkoutAlias: z.string().trim().max(128).optional().nullable(),
  yearlyPrice: strictOptionalIdrPrice,
  isTopup: z.boolean().optional(),
  quotaType: z.string().max(50).optional().nullable(),
  amountUnits: z
    .union([
      z
        .number({ error: "Jumlah unit harus berupa bilangan bulat" })
        .int("Jumlah unit harus berupa bilangan bulat")
        .min(0)
        .max(Number.MAX_SAFE_INTEGER),
      z.null(),
    ])
    .optional(),
  billingPeriod: z.string().max(50).optional().nullable(),
  features: featuresSchema,
  isActive: z.boolean().optional(),
  order: strictInt(0, 10000).optional(),
})
export const addonSchema = addonBaseSchema.superRefine(yearlyPriceConsistency)
export const addonUpdateSchema = addonBaseSchema.partial().superRefine(yearlyPriceConsistency)
export type AddonInput = z.infer<typeof addonSchema>
