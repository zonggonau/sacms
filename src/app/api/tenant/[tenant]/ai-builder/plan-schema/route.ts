import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { generateSystemSchema } from "@/lib/ai-schema-generator"
import { withStaffAuth, readJson, apiError } from "@/lib/api/route-helpers"
import { isAllowedSchemaModel, DEFAULT_SCHEMA_MODEL } from "@/lib/ai/schema-models"
import { loadGlobalSchemaCatalog } from "@/lib/ai/global-schema-catalog"

const planSchemaBody = z.object({
  prompt: z.string().trim().min(1, "Prompt wajib diisi").max(30000, "Prompt maksimal 30.000 karakter"),
  model: z.string().max(120).optional(),
  documentPlaceholders: z.array(z.string().max(120)).max(100).optional(),
})

export const POST = withStaffAuth(async (req, _context, { access, session }) => {
    const parsed = await readJson(req, planSchemaBody)
    if (!parsed.ok) return parsed.response
    const { prompt, model, documentPlaceholders } = parsed.data
    const tenant = access.tenant
    const placeholderKeys = documentPlaceholders

    // The dropdown only ever offers SCHEMA_MODEL_OPTIONS — reject anything
    // else server-side too, since all tenants share one Vercel AI Gateway
    // key and an unlisted model id would bill that shared key for whatever
    // the request asked for, outside the curated price/provider spread.
    if (model !== undefined && !isAllowedSchemaModel(model)) {
      return apiError("validation", { message: "Model AI tidak dikenal. Pilih salah satu dari daftar yang tersedia." })
    }

    // The SaCMS Global workspace's default Components and Single Types. The
    // generator reuses them instead of inventing duplicates. If Global cannot
    // be read, generation still runs without that context and the log says why.
    const globalCatalog = await loadGlobalSchemaCatalog().catch((err) => {
      console.warn("[AI Schema] Could not read the SaCMS Global schema for reuse:", err?.message)
      return undefined
    })

    const { schema } = await generateSystemSchema(
      prompt,
      tenant.id,
      session.user.id,
      model || DEFAULT_SCHEMA_MODEL,
      undefined,
      placeholderKeys,
      globalCatalog,
    )

    const totalFields = schema.contentTypes.reduce((acc, ct) => acc + (ct.fields?.length || 0), 0) +
      schema.singleTypes.reduce((acc, st) => acc + (st.fields?.length || 0), 0)

    return NextResponse.json({
      success: true,
      isPrebaked: false,
      plan: {
        domain: "Custom Architecture",
        title: "Perencanaan Skema AI",
        summary: `Rencana arsitektur dengan ${schema.contentTypes.length} Koleksi, ${schema.singleTypes.length} Single Type, dan ${totalFields} Total Fields`,
        contentTypes: schema.contentTypes,
        singleTypes: schema.singleTypes,
        components: schema.components || [],
        frontendPrompt: prompt,
        // Matches the flat creditsCost the generator actually reserves — see
        // ai-schema-generator.ts. A failed call throws (and refunds) instead
        // of reaching this response at all, so getting here always means a
        // real, billed AI generation succeeded.
        estimatedCredits: 5,
      }
    })
}, { minRole: "admin" })
