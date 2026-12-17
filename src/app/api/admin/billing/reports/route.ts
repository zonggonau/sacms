import { NextResponse } from "next/server"
import { calculateLiveFinancialReports } from "@/lib/billing/financial-engine"
import { withAdminAuth } from "@/lib/api/route-helpers"
import { db } from "@/lib/database"
import { purchaseCategory, type PurchaseCategory } from "@/lib/billing/purchase-category"

/** Money actually received, split by what was bought. */
async function revenueByCategory() {
  const paid = await db.paymentTransaction.findMany({
    where: { status: "success" },
    select: { orderId: true, amount: true, rawResponse: true },
  })
  const totals: Partial<Record<PurchaseCategory, { count: number; amount: number }>> = {}
  for (const tx of paid) {
    const entry = (totals[purchaseCategory(tx.orderId, tx.rawResponse)] ??= { count: 0, amount: 0 })
    entry.count += 1
    entry.amount += tx.amount
  }
  return totals
}

/**
 * GET /api/admin/billing/reports
 * Comprehensive financial report: P&L, COGS, margins, unit economics, tenant breakdown.
 */
export const GET = withAdminAuth(
  async () => {
    const [report, byCategory] = await Promise.all([calculateLiveFinancialReports(), revenueByCategory()])
    return NextResponse.json({ ...report, revenueByCategory: byCategory }, {
      headers: { "Cache-Control": "no-store" },
    })
  },
  { allowRoles: ["finance"] },
)
