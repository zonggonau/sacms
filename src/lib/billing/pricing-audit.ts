import type { Prisma } from "@prisma/client"

type CatalogModel = "accountPlan" | "workspacePlan" | "addon" | "aiCreditPack"
type CatalogRow = {
  id: string
  slug: string
  name?: string | null
  price: number | null
  yearlyPrice?: number | null
  isActive: boolean
  order?: number | null
  checkoutAlias?: string | null
  credits?: number | null
  priceUsd?: number | null
  amountUnits?: bigint | number | null
  quotaType?: string | null
  isTopup?: boolean | null
  maxWorkspaces?: number | null
  maxContentTypes?: number | null
  maxContentEntries?: number | null
  maxTeamMembers?: number | null
  maxStorageMb?: number | null
  maxApiCalls?: number | null
}

export async function isPricingRecordUsed(tx: Prisma.TransactionClient, model: CatalogModel, row: CatalogRow) {
  if (row.slug.toLowerCase() === "free" && (model === "accountPlan" || model === "workspacePlan")) return true
  if (model === "accountPlan" || model === "workspacePlan") {
    const scope: Prisma.SubscriptionWhereInput =
      model === "accountPlan"
        ? { tenantId: null, tenantSlugSnapshot: null }
        : { OR: [{ tenantId: { not: null } }, { tenantSlugSnapshot: { not: null } }] }
    const [assignment, subscription, checkout] = await Promise.all([
      model === "accountPlan"
        ? tx.user.findFirst({ where: { plan: { equals: row.slug, mode: "insensitive" } }, select: { id: true } })
        : tx.tenant.findFirst({ where: { plan: { equals: row.slug, mode: "insensitive" } }, select: { id: true } }),
      tx.subscription.findFirst({
        where: { ...scope, plan: { equals: row.slug, mode: "insensitive" } },
        select: { id: true },
      }),
      tx.paymentTransaction.findFirst({
        where: { rawResponse: { path: ["intendedPlan"], equals: row.slug }, subscription: scope },
        select: { id: true },
      }),
    ])
    return !!(assignment || subscription || checkout)
  }

  const ids = row.checkoutAlias ? [row.id, row.slug, row.checkoutAlias] : [row.id, row.slug]
  const [purchase, subscription] = await Promise.all([
    tx.paymentTransaction.findFirst({
      where: { OR: ids.map((id) => ({ rawResponse: { path: ["addonId"], equals: id } })) },
      select: { id: true },
    }),
    model === "addon"
      ? tx.subscription.findFirst({ where: { plan: { in: ids } }, select: { id: true } })
      : null,
  ])
  return !!(purchase || subscription)
}

export async function recordPricingChange(
  tx: Prisma.TransactionClient,
  userId: string,
  model: CatalogModel,
  action: "created" | "updated" | "deleted",
  row: CatalogRow,
  previous?: CatalogRow,
  meta?: { ipAddress?: string | null; userAgent?: string | null },
) {
  const snapshot = (record: CatalogRow) => ({
    slug: record.slug,
    name: record.name ?? null,
    price: record.price,
    yearlyPrice: record.yearlyPrice ?? null,
    isActive: record.isActive,
    ...(record.order !== undefined ? { order: record.order } : {}),
    ...(record.credits !== undefined ? { credits: record.credits } : {}),
    ...(record.priceUsd !== undefined ? { priceUsd: record.priceUsd } : {}),
    ...(record.amountUnits !== undefined
      ? { amountUnits: record.amountUnits === null ? null : String(record.amountUnits) }
      : {}),
    ...(record.quotaType !== undefined ? { quotaType: record.quotaType } : {}),
    ...(record.isTopup !== undefined ? { isTopup: record.isTopup } : {}),
    ...(record.checkoutAlias !== undefined ? { checkoutAlias: record.checkoutAlias } : {}),
    ...(record.maxWorkspaces !== undefined ? { maxWorkspaces: record.maxWorkspaces } : {}),
    ...(record.maxContentTypes !== undefined ? { maxContentTypes: record.maxContentTypes } : {}),
    ...(record.maxContentEntries !== undefined ? { maxContentEntries: record.maxContentEntries } : {}),
    ...(record.maxTeamMembers !== undefined ? { maxTeamMembers: record.maxTeamMembers } : {}),
    ...(record.maxStorageMb !== undefined ? { maxStorageMb: record.maxStorageMb } : {}),
    ...(record.maxApiCalls !== undefined ? { maxApiCalls: record.maxApiCalls } : {}),
  })
  await tx.auditLog.create({
    data: {
      userId,
      action: "billing.pricing_" + action,
      entity: model,
      entityId: row.id,
      ipAddress: meta?.ipAddress ?? null,
      userAgent: meta?.userAgent ?? null,
      data: {
        current: action === "deleted" ? null : snapshot(row),
        previous: previous ? snapshot(previous) : action === "deleted" ? snapshot(row) : null,
      },
    },
  })
}
