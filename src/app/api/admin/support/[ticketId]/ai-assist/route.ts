import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { db } from "@/lib/database"
import { withAdminAuth, apiError, readJson } from "@/lib/api/route-helpers"
import { rateLimit } from "@/lib/rate-limit"
import { safeGenerateContent } from "@/lib/ai"
import { logAudit } from "@/lib/audit-log"

const aiAssistSchema = z.object({
  mode: z.enum(["triage", "draft_reply"]),
})

const triageResponseSchema = z.object({
  summaryBullets: z.array(z.string()).default([]),
  sentiment: z.enum(["calm", "frustrated", "urgent"]).default("calm"),
  suggestedCategory: z.enum(["general", "technical", "infrastructure", "domain", "billing"]).default("general"),
  suggestedPriority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  actionItems: z.array(z.string()).default([]),
})

/**
 * POST /api/admin/support/[ticketId]/ai-assist
 * Human-in-the-loop AI copilot for platform support staff:
 * - `triage`: summarizes the ticket, detects customer sentiment, recommends category/priority & action checklist.
 * - `draft_reply`: generates a polite, grounded Indonesian reply draft inserted into the composer (never auto-sent).
 */
export const POST = withAdminAuth(
  async (request, context, { session }) => {
    const rl = await rateLimit(`admin:support:ai:${session.user.id}`, { limit: 20, windowSeconds: 60 })
    if (!rl.success) {
      return apiError("rate_limited", {
        message: "Terlalu banyak permintaan AI Assist. Coba lagi dalam 1 menit.",
      })
    }

    const parsed = await readJson(request, aiAssistSchema)
    if (!parsed.ok) return parsed.response

    const { ticketId } = await context.params
    const ticket = await db.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        user: { select: { name: true, email: true } },
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            plan: true,
            status: true,
            customDomain: true,
            databaseUrl: true,
          },
        },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    })

    if (!ticket) {
      return apiError("not_found", { message: "Tiket tidak ditemukan" })
    }

    // Reverse to chronological order and never expose raw secrets (only boolean hasDedicatedDb)
    const chronologicalMessages = [...ticket.messages].reverse()
    const transcript = chronologicalMessages
      .map((m) => {
        const speaker = m.senderRole === "admin" ? "Tim IT SaCMS" : "Pelanggan"
        const attCount = Array.isArray(m.attachments) ? m.attachments.length : 0
        const attNote = attCount > 0 ? ` [${attCount} lampiran]` : ""
        return `[${speaker}]${attNote}: ${m.message.slice(0, 1500)}`
      })
      .join("\n")

    const contextBlock = [
      `Subjek Tiket: ${ticket.subject}`,
      `Kategori Saat Ini: ${ticket.category}`,
      `Prioritas Saat Ini: ${ticket.priority}`,
      `Status Saat Ini: ${ticket.status}`,
      `Nama Pelanggan: ${ticket.user?.name || "Owner Workspace"}`,
      ticket.tenant
        ? `Workspace: ${ticket.tenant.name} (slug: ${ticket.tenant.slug}, plan: ${ticket.tenant.plan}, status: ${ticket.tenant.status}, customDomain: ${ticket.tenant.customDomain || "-"}, dedicatedDb: ${ticket.tenant.databaseUrl ? "Ya (BYODB)" : "Tidak (Shared)"})`
        : "Workspace: Global",
      "",
      "Riwayat Percakapan:",
      transcript || "(Belum ada pesan)",
    ].join("\n")

    if (parsed.data.mode === "triage") {
      const systemPrompt = [
        "Anda adalah AI Support Triage Assistant untuk platform SaaS Headless CMS bernama SaCMS.",
        "Analisis tiket pelanggan berikut dan kembalikan JSON valid dengan struktur tepat:",
        '{ "summaryBullets": string[], "sentiment": "calm" | "frustrated" | "urgent", "suggestedCategory": "general" | "technical" | "infrastructure" | "domain" | "billing", "suggestedPriority": "low" | "normal" | "high" | "urgent", "actionItems": string[] }',
        "Gunakan Bahasa Indonesia yang ringkas, jelas, dan objektif. Maksimal 4 poin untuk summaryBullets dan actionItems.",
      ].join("\n")

      const result = await safeGenerateContent(systemPrompt, contextBlock, {
        maxTokens: 800,
        temperature: 0.2,
        responseFormat: "json_object",
        action: "support_triage",
      })

      let parsedObj: unknown
      try {
        parsedObj = JSON.parse(result.text)
      } catch {
        return apiError("internal", { message: "AI mengembalikan format triage yang tidak valid. Coba lagi." })
      }

      const validated = triageResponseSchema.safeParse(parsedObj)
      if (!validated.success) {
        return apiError("internal", { message: "Hasil triage AI tidak sesuai skema. Coba lagi." })
      }

      logAudit({
        userId: session.user.id,
        tenantId: ticket.tenantId ?? undefined,
        action: "support.ai_triage",
        entity: "SupportTicket",
        entityId: ticket.id,
        data: { model: result.model, suggestedPriority: validated.data.suggestedPriority },
      })

      return NextResponse.json({
        mode: "triage",
        model: result.model,
        triage: validated.data,
      })
    }

    // mode === "draft_reply"
    const draftSystemPrompt = [
      "Anda adalah Customer Support Engineer senior untuk SaCMS (SaaS Headless CMS berbasis Next.js, PostgreSQL, Custom Domain DNS/SSL, Midtrans Billing, dan BYODB).",
      "Tuliskan draf balasan yang sopan, empatik, ringkas, dan langsung ke solusi dalam Bahasa Indonesia untuk dikirim staf CS ke pelanggan.",
      "Panduan penting:",
      "- Jangan pernah menjanjikan perubahan harga, refund sepihak, atau akses kredensial tanpa verifikasi.",
      "- Untuk custom domain: Apex domain pakai A Record @ -> 161.97.100.1, subdomain pakai CNAME -> cname.sacms.cloud, dan TXT _sacms-challenge.",
      "- Jika info dari pelanggan masih kurang, minta detail spesifik secara sopan dalam poin singkat.",
      "- Kembalikan HANYA teks balasan siap kirim (tanpa pembuka seperti 'Berikut draf balasan:' atau tanda kutip pembungkus).",
    ].join("\n")

    const result = await safeGenerateContent(draftSystemPrompt, contextBlock, {
      maxTokens: 900,
      temperature: 0.4,
      action: "support_draft_reply",
    })

    logAudit({
      userId: session.user.id,
      tenantId: ticket.tenantId ?? undefined,
      action: "support.ai_draft_reply",
      entity: "SupportTicket",
      entityId: ticket.id,
      data: { model: result.model },
    })

    return NextResponse.json({
      mode: "draft_reply",
      model: result.model,
      draftReply: result.text.trim(),
    })
  },
  { allowRoles: ["employee"] },
)
