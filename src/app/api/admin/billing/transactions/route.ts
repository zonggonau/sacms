import { NextResponse } from "next/server"
import { db, type Prisma } from "@/lib/database"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit } from "@/lib/audit-log"
import { rateLimit } from "@/lib/rate-limit"
import { resolvePurchaseLabel } from "@/lib/billing/purchase-label"
import { CATEGORY_ORDER_PREFIX, PURCHASE_CATEGORIES, purchaseCategory, type PurchaseCategory } from "@/lib/billing/purchase-category"

const transactionSelect = {
  id: true,
  subscriptionId: true,
  invoiceId: true,
  orderId: true,
  paymentType: true,
  paymentMethod: true,
  amount: true,
  status: true,
  fulfillmentStatus: true,
  transactionId: true,
  transactionTime: true,
  fraudStatus: true,
  createdAt: true,
  updatedAt: true,
  // Used to say what was bought; never sent to the client (it holds payment tokens and contacts).
  rawResponse: true,
  subscription: {
    select: {
      id: true,
      plan: true,
      user: { select: { name: true, email: true } },
      tenant: { select: { name: true, slug: true } },
      tenantNameSnapshot: true,
      tenantSlugSnapshot: true,
      userNameSnapshot: true,
    },
  },
} satisfies Prisma.PaymentTransactionSelect

type Transaction = Prisma.PaymentTransactionGetPayload<{ select: typeof transactionSelect }>

function csvCell(value: string | number | null | undefined): string {
  const text = String(value ?? "")
  const safeText = typeof value === "string" && /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(text) ? "'" + text : text
  return '"' + safeText.replaceAll('"', '""') + '"'
}

/** Adds what was bought and who bought it, and drops the raw provider data. */
async function describeTransactions(rows: Transaction[]) {
  const rawOf = (row: Transaction) => (row.rawResponse ?? {}) as Record<string, unknown>
  // Template and domain orders may have no subscription; their workspace is in the checkout data.
  const missing = [...new Set(rows.filter((r) => !r.subscription?.tenant).map((r) => rawOf(r).tenantId).filter((id): id is string => typeof id === "string"))]
  const tenants = missing.length
    ? await db.tenant.findMany({ where: { id: { in: missing } }, select: { id: true, name: true, slug: true } })
    : []
  const labels = new Map<string, Promise<{ purchasedLabel: string }>>()

  return Promise.all(rows.map(async (row) => {
    const { rawResponse, subscription, ...rest } = row
    const raw = rawOf(row)
    const fallbackPlanSlug = subscription?.plan || "-"
    const key = [row.orderId.split("-")[0], raw.addonId, raw.intendedPlan, raw.templateName, raw.domainName, raw.credits, fallbackPlanSlug].join("|")
    if (!labels.has(key)) labels.set(key, resolvePurchaseLabel({ orderId: row.orderId, rawResponse, fallbackPlanSlug }))
    const found = tenants.find((t) => t.id === raw.tenantId)
    return {
      ...rest,
      category: purchaseCategory(row.orderId, rawResponse),
      productLabel: (await labels.get(key)!).purchasedLabel,
      subscription: subscription || found
        ? {
            tenant: subscription?.tenant ?? (found ? { name: found.name, slug: found.slug } : null),
            tenantNameSnapshot: subscription?.tenantNameSnapshot ?? null,
            userNameSnapshot: subscription?.userNameSnapshot ?? null,
            user: subscription?.user ?? null,
          }
        : null,
    }
  }))
}

type Described = Awaited<ReturnType<typeof describeTransactions>>[number]

async function categoryFilter(category: PurchaseCategory): Promise<Prisma.PaymentTransactionWhereInput> {
  const prefix = CATEGORY_ORDER_PREFIX[category]
  if (!prefix) return {}
  if (category !== "storage" && category !== "addon") return { orderId: { startsWith: prefix } }
  const storage: Prisma.PaymentTransactionWhereInput = { orderId: { startsWith: prefix }, rawResponse: { path: ["quotaType"], equals: "storage" } }
  if (category === "storage") return storage
  const storageIds = (await db.paymentTransaction.findMany({ where: storage, select: { id: true } })).map((r) => r.id)
  return { orderId: { startsWith: prefix }, id: { notIn: storageIds } }
}

function csvRow(row: Described): string {
  return [
    row.orderId,
    PURCHASE_CATEGORIES[row.category],
    row.productLabel,
    row.subscription?.tenant?.slug || "Akun",
    row.subscription?.tenant?.name || row.subscription?.tenantNameSnapshot,
    row.subscription?.user?.name || row.subscription?.userNameSnapshot,
    row.subscription?.user?.email,
    row.paymentType || row.paymentMethod,
    row.amount,
    row.status,
    row.fulfillmentStatus,
    row.createdAt.toISOString(),
  ].map(csvCell).join(",") + "\r\n"
}

function exportTransactions(where: Prisma.PaymentTransactionWhereInput) {
  const encoder = new TextEncoder()
  const batchSize = 500
  const cutoff = new Date()
  let cursor: string | undefined
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("\uFEFFOrder ID,Category,Product,Tenant,Name,Buyer,Email,Payment Method,Amount,Status,Fulfillment,Date\r\n"))
    },
    async pull(controller) {
      const existingCreatedAt =
        where.createdAt && typeof where.createdAt === "object" && !(where.createdAt instanceof Date)
          ? where.createdAt
          : undefined
      const effectiveLte =
        existingCreatedAt?.lte instanceof Date && existingCreatedAt.lte < cutoff
          ? existingCreatedAt.lte
          : cutoff
      const rows = await db.paymentTransaction.findMany({
        where: {
          ...where,
          createdAt: {
            ...(existingCreatedAt ?? {}),
            lte: effectiveLte,
          },
        },
        select: transactionSelect,
        orderBy: { id: "asc" },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take: batchSize,
      })
      if (rows.length) {
        controller.enqueue(encoder.encode((await describeTransactions(rows)).map(csvRow).join("")))
        cursor = rows.at(-1)?.id
      }
      if (rows.length < batchSize) controller.close()
    },
  })
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="transaksi_sacms.csv"',
      "Cache-Control": "no-store",
    },
  })
}

function boundedNumber(value: string | null, fallback: number, max: number) {
  const parsed = Number(value ?? fallback)
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback
}

function parseDateParam(value: string | null, endOfDay: boolean): Date | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  const parsed = new Date(trimmed)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export const GET = withAdminAuth(async (request, _context, { session }) => {
  const { searchParams } = new URL(request.url)
  const limit = boundedNumber(searchParams.get("limit"), 50, 100)
  const page = boundedNumber(searchParams.get("page"), 1, Math.floor(2_147_483_647 / limit))
  const status = searchParams.get("status")
  const search = searchParams.get("search")?.trim().slice(0, 200)
  const fromParam = searchParams.get("from")
  const toParam = searchParams.get("to")
  const fromDate = parseDateParam(fromParam, false)
  const toDate = parseDateParam(toParam, true)
  const where: Prisma.PaymentTransactionWhereInput = {}

  if (status === "needs_review") where.fulfillmentStatus = status
  else if (status && status !== "all") where.status = status
  if (fromDate || toDate) {
    where.createdAt = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {}),
    }
  }
  if (search) {
    const match = { contains: search, mode: "insensitive" } as const
    where.OR = [
      { orderId: match },
      { transactionId: match },
      { subscription: { tenant: { name: match } } },
      { subscription: { tenant: { slug: match } } },
      { subscription: { tenantNameSnapshot: match } },
      { subscription: { tenantSlugSnapshot: match } },
      { subscription: { userNameSnapshot: match } },
      { subscription: { user: { name: match } } },
      { subscription: { user: { email: match } } },
    ]
  }

  const category = searchParams.get("category")
  if (category && category !== "all" && category in PURCHASE_CATEGORIES) {
    where.AND = [await categoryFilter(category as PurchaseCategory)]
  }

  if (searchParams.get("format") === "csv") {
    const rl = await rateLimit(`billing-tx-csv:${session.user.id}`, {
      limit: 5,
      windowSeconds: 60,
    })
    if (!rl.success) {
      return apiError("rate_limited", {
        message: "Terlalu banyak permintaan ekspor CSV. Coba lagi dalam 1 menit.",
      })
    }
    logAudit({
      userId: session.user.id,
      action: "billing.transactions_exported",
      entity: "PaymentTransaction",
      data: {
        status: status || "all",
        hasSearch: Boolean(search),
        from: fromParam || null,
        to: toParam || null,
      },
    })
    return exportTransactions(where)
  }
  const [total, transactions] = await Promise.all([
    db.paymentTransaction.count({ where }),
    db.paymentTransaction.findMany({
      where,
      select: transactionSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ])
  return NextResponse.json({
    transactions: await describeTransactions(transactions),
    pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
  }, {
    headers: { "Cache-Control": "no-store" },
  })
}, { allowRoles: ["finance"] })
