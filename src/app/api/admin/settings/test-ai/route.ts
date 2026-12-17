import { NextResponse } from "next/server"
import { z } from "zod"
import { withAdminAuth, readJson } from "@/lib/api/route-helpers"
import { isUnchangedSecretValue } from "@/lib/settings-secrets"
import { getResolvedAiConfig } from "@/lib/settings"
import { safeFetch, SsrfError } from "@/lib/safe-url"

const testAiSchema = z.object({
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
})

export const POST = withAdminAuth(async (request) => {
  const parsed = await readJson(request, testAiSchema)
  if (!parsed.ok) return parsed.response

  try {
    const { apiKey, baseUrl } = parsed.data

    let resolvedKey = typeof apiKey === "string" ? apiKey.trim() : ""
    let requestedBaseUrl = typeof baseUrl === "string" ? baseUrl.trim() : ""
    const usingStoredKey = !resolvedKey || isUnchangedSecretValue(resolvedKey)
    if (usingStoredKey) {
      const config = await getResolvedAiConfig()
      resolvedKey = config.aiGatewayApiKey?.trim() || ""
      if (requestedBaseUrl && requestedBaseUrl !== config.aiGatewayBaseUrl) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Untuk menguji Base URL baru, masukkan/tampilkan API Key secara eksplisit terlebih dahulu — key tersimpan tidak bisa dikirim ke host yang belum disimpan.",
          },
          { status: 400 }
        )
      }
      requestedBaseUrl = requestedBaseUrl || config.aiGatewayBaseUrl
    }

    if (!resolvedKey) {
      return NextResponse.json({ success: false, message: "API Key tidak boleh kosong." }, { status: 400 })
    }

    // Normalisasi base URL ke endpoint /v1/models
    let endpoint = (requestedBaseUrl || "https://ai-gateway.vercel.sh").trim().replace(/\/$/, "")
    if (endpoint.endsWith("/v4/ai")) {
      endpoint = `${endpoint.slice(0, -"/v4/ai".length)}/v1/models`
    } else if (endpoint.endsWith("/v1")) {
      endpoint = `${endpoint}/models`
    } else if (!endpoint.endsWith("/models")) {
      endpoint = `${endpoint}/v1/models`
    }

    // Validate URL protocol before invoking SSRF-safe fetch
    let parsedEndpoint: URL
    try {
      parsedEndpoint = new URL(endpoint)
    } catch {
      return NextResponse.json({ success: false, message: "Format Gateway Base URL tidak valid." }, { status: 400 })
    }
    if (parsedEndpoint.protocol !== "https:" && parsedEndpoint.protocol !== "http:") {
      return NextResponse.json(
        { success: false, message: "Gateway Base URL harus menggunakan protokol http atau https." },
        { status: 400 }
      )
    }

    const res = await safeFetch(endpoint, {
      headers: {
        Authorization: `Bearer ${resolvedKey}`,
        "ai-gateway-protocol-version": "0.0.1",
      },
      signal: AbortSignal.timeout(10000),
    })

    if (res.ok) {
      const data = await res.json().catch(() => null)
      const count = Array.isArray(data) ? data.length : Array.isArray(data?.data) ? data.data.length : null
      const countMsg = count ? ` (${count} model terdeteksi)` : ""
      return NextResponse.json({
        success: true,
        message: `Koneksi Vercel AI Gateway berhasil diverifikasi!${countMsg} Seluruh model AI siap digunakan.`,
      })
    }

    const err = await res.json().catch(() => ({}))
    const statusText =
      res.status === 401
        ? "API Key ditolak (401 Unauthorized). Pastikan API Key Vercel AI Gateway valid dan masih aktif di Vercel Dashboard."
        : err.error?.message || res.statusText || "Gagal memverifikasi API Key."

    return NextResponse.json(
      {
        success: false,
        message: `Gateway error: ${statusText}`,
      },
      { status: 400 }
    )
  } catch (error: unknown) {
    if (error instanceof SsrfError) {
      return NextResponse.json(
        {
          success: false,
          message: "Gateway Base URL tidak valid: harus mengarah ke host publik, bukan jaringan internal/privat.",
        },
        { status: 400 }
      )
    }
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Gagal menghubungi Vercel AI Gateway.",
      },
      { status: 500 }
    )
  }
})
