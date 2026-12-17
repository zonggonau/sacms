import { revalidatePath } from "next/cache"
import type { NextRequest } from "next/server"
import { apiError } from "@/lib/api/route-helpers"
import { getClientIp } from "@/lib/client-ip"

export function revalidatePricingPages(): void {
  try {
    revalidatePath("/harga")
    revalidatePath("/")
  } catch {
    // Non-fatal in test environments without Next.js request store
  }
}

export function pricingAuditMeta(request: NextRequest) {
  return {
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent")?.slice(0, 255) ?? null,
  }
}

export function mapPricingPrismaError(err: unknown): Response | null {
  const code = (err as { code?: string })?.code
  if (code === "P2002") {
    return apiError("conflict", { message: "Slug sudah digunakan oleh data lain." })
  }
  if (code === "P2034") {
    return apiError("conflict", { message: "Konflik transaksi bersamaan. Silakan coba simpan ulang." })
  }
  return null
}
