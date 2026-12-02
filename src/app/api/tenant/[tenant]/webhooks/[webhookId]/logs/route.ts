import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"

export const GET = withStaffAuth(
  async (request, context, { access }) => {
    const { webhookId } = await context.params
    const webhook = await db.webhook.findFirst({ where: { id: webhookId, tenantId: access.tenantId } })
    if (!webhook) return apiError("not_found", { message: "Webhook not found" })

    const { searchParams } = new URL(request.url)
    const rawPage = Number.parseInt(searchParams.get("page") || "1", 10)
    const rawPageSize = Number.parseInt(searchParams.get("pageSize") || "50", 10)
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1
    const pageSize = Number.isFinite(rawPageSize) ? Math.min(100, Math.max(1, rawPageSize)) : 50

    const [logs, total] = await Promise.all([
      db.webhookLog.findMany({
        where: { webhookId },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      db.webhookLog.count({ where: { webhookId } }),
    ])
    return NextResponse.json({
      logs,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    })
  },
  { minRole: "admin" },
)
