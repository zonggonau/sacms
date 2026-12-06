import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withStaffAuth } from "@/lib/api/route-helpers"
import { getStorageQuota } from "@/lib/plan-enforcement"

export const dynamic = "force-dynamic"

/** GET: the workspace's paid monthly services — storage add-ons still running + live storage quota. */
export const GET = withStaffAuth(
  async (_request, _context, { access }) => {
  const tenantId = access.tenantId
  const [addons, quota] = await Promise.all([
    db.storageAddon.findMany({
      where: { tenantId, expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: "asc" },
    }),
    getStorageQuota(tenantId).catch(() => null),
  ])
  const renewedIds = new Set(addons.map((a) => a.renewsAddonId).filter(Boolean))

    return NextResponse.json(
      {
        storageAddons: addons.map((a) => ({
          id: a.id,
          bytes: Number(a.bytes),
          startsAt: a.startsAt,
          expiresAt: a.expiresAt,
          renewed: renewedIds.has(a.id),
        })),
        storageQuota: quota
          ? {
              usedBytes: quota.usedBytes,
              limitBytes: quota.limitBytes,
              planBytes: quota.planBytes,
              addonBytes: quota.addonBytes,
            }
          : null,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  },
  { minRole: "admin" },
)
