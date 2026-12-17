import "server-only"
import { getTenantDb } from "@/lib/database"
import { removeMemberGrantsForContentTypes } from "@/lib/member-permission-cleanup"

/**
 * Deletes every tenant-owned ContentType/SingleType/Component row —
 * everything under them (fields, content entries, versions) cascades via
 * the schema's own onDelete: Cascade relations. Shared by the "Hapus Semua
 * Schema" action and the combined reset-website action, so the cascade-
 * delete logic lives in exactly one place.
 */
export async function wipeTenantSchema(
  tenantDb: Awaited<ReturnType<typeof getTenantDb>>,
  tenantId: string,
) {
  const runWipe = async (tx: any) => {
    // Member grants for these Content Types go too, so a future type with the same slug starts clean.
    const types = await tx.contentType.findMany({ where: { tenantId }, select: { slug: true } })
    await removeMemberGrantsForContentTypes(tx, tenantId, types.map((t: { slug: string }) => t.slug))

    const contentTypes = await tx.contentType.deleteMany({ where: { tenantId } })
    const singleTypes = await tx.singleType.deleteMany({ where: { tenantId } })
    const components = await tx.component.deleteMany({ where: { tenantId } })
    if (tx.contentTypeGroup?.deleteMany) {
      await tx.contentTypeGroup.deleteMany({ where: { tenantId } })
    }
    return {
      contentTypes: contentTypes.count,
      singleTypes: singleTypes.count,
      components: components.count,
    }
  }

  // Execute atomically inside a transaction when given a full PrismaClient;
  // callers already inside a TransactionClient execute directly on `tx`.
  if (typeof (tenantDb as { $transaction?: unknown }).$transaction === "function") {
    return (tenantDb as { $transaction: <T>(fn: (tx: unknown) => Promise<T>) => Promise<T> }).$transaction(runWipe)
  }
  return runWipe(tenantDb)
}
