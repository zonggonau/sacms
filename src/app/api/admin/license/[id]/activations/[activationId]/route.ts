import { NextResponse } from "next/server"
import { db } from "@/lib/database"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { logAudit, AuditAction } from "@/lib/audit-log"

/**
 * DELETE /api/admin/license/[id]/activations/[activationId]
 * Releases a bound account slot on an EnterpriseLicense and clears that user's
 * cached license entry so the key can be reassigned to the intended account.
 */
export const DELETE = withAdminAuth(async (_request, context, { session }) => {
  const { id, activationId } = await context.params

  const activation = await db.licenseActivation.findFirst({
    where: { id: activationId, licenseId: id },
    include: {
      license: { select: { id: true, licenseKey: true, customerName: true } },
    },
  })

  if (!activation) {
    return apiError("not_found", { message: "Slot aktivasi tidak ditemukan" })
  }

  await db.$transaction(async (tx) => {
    await tx.licenseActivation.delete({ where: { id: activation.id } })
    await tx.licenseCache.deleteMany({
      where: {
        id: activation.userId,
        licenseKey: activation.license.licenseKey,
      },
    })
  })

  logAudit({
    userId: session.user.id,
    action: AuditAction.LICENSE_ACTIVATION_RELEASED,
    entity: "LicenseActivation",
    entityId: activation.id,
    data: {
      licenseId: id,
      customerName: activation.license.customerName,
      releasedUserId: activation.userId,
      releasedUserEmail: activation.userEmail,
    },
  })

  return NextResponse.json({
    success: true,
    message: `Slot aktivasi untuk ${activation.userEmail || activation.userId} berhasil dilepas.`,
  })
})
