import { NextResponse } from "next/server"
import { withAdminAuth, apiError } from "@/lib/api/route-helpers"
import { db } from "@/lib/database"
import { refreshTemplatePreview, TemplatePreviewError } from "@/lib/infrastructure/template-preview"

/** Takes a new screenshot of the template's demo ("Perbarui gambar" at /admin/developer/templates). */
export const POST = withAdminAuth(async (_req, context) => {
  const { id } = await context.params
  const template = await db.websiteTemplate.findUnique({ where: { id }, select: { id: true } })
  if (!template) return apiError("not_found", { message: "Website Template tidak ditemukan" })

  try {
    await refreshTemplatePreview(id)
    return NextResponse.json({ success: true })
  } catch (err) {
    console.warn(`[admin/website-templates] Preview capture failed for ${id}:`, err)
    const message = err instanceof TemplatePreviewError ? err.message : "Gagal mengambil gambar. Coba lagi beberapa menit lagi."
    return NextResponse.json({ error: message }, { status: 502 })
  }
})
