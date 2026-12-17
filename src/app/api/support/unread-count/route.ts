import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { db } from "@/lib/database"
import { getTenantAccess } from "@/lib/tenant-access"

export const dynamic = "force-dynamic"

// GET /api/support/unread-count - Get unread count for current user/tenant or support staff
export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ unreadCount: 0 }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const tenantSlugOrId = searchParams.get("tenant")

    const isSupportStaff =
      session.user.role === "super_admin" || session.user.role === "employee"

    if (isSupportStaff && !tenantSlugOrId) {
      // Support staff global inbox: count unread messages sent by customers
      const count = await db.supportMessage.count({
        where: {
          senderRole: "user",
          isRead: false,
        },
      })
      return NextResponse.json({ unreadCount: count })
    }

    if (tenantSlugOrId) {
      // Strictly verify caller has access to this workspace (prevents cross-tenant IDOR & slug enumeration)
      const access = await getTenantAccess(session, tenantSlugOrId)
      if (!access) {
        return NextResponse.json({ error: "Forbidden", unreadCount: 0 }, { status: 403 })
      }

      const count = await db.supportMessage.count({
        where: {
          ticket: { tenantId: access.tenantId },
          senderRole: "admin",
          isRead: false,
        },
      })

      return NextResponse.json({ unreadCount: count })
    }

    // Default user unread tickets
    const count = await db.supportMessage.count({
      where: {
        ticket: { userId: session.user.id },
        senderRole: "admin",
        isRead: false,
      },
    })

    return NextResponse.json({ unreadCount: count })
  } catch {
    return NextResponse.json({ unreadCount: 0 })
  }
}
