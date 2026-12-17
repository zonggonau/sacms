import { createMcpHandler } from "mcp-handler"
import { z } from "zod"
import { registerWorkspacePreviews } from "@/lib/infrastructure/mcp-preview"
import { WORKSPACE_MCP_INSTRUCTIONS, WORKSPACE_MCP_VERSION, buildWorkspacePlaybook, fitGuidanceToTools } from "@/lib/mcp/workspace-guidance"
import { NextResponse } from "next/server"
import { rateLimit, getTenantRateLimit } from "@/lib/rate-limit"
import { getTenantDb } from "@/lib/database"
import { getFullSchemaForTenant } from "@/lib/cms-introspection"
import { FIELD_TYPES, FIELD_CATEGORIES } from "@/lib/field-types"
import { FIELD_TYPE_GUIDE } from "@/lib/field-type-guide"
import { authContext, resolveToken, hasScope } from "@/lib/mcp/workspace/context"
import { registerSchemaTools } from "@/lib/mcp/workspace/schema-tools"
import { registerContentTools } from "@/lib/mcp/workspace/content-tools"
import { registerSampleContentTools } from "@/lib/mcp/workspace/sample-content-tools"
import { registerSingleTypeAndComponentTools } from "@/lib/mcp/workspace/single-type-component-tools"
import { registerWebhookTools } from "@/lib/mcp/workspace/webhook-tools"
import { registerMediaTools } from "@/lib/mcp/workspace/media-tools"
import { registerPlanningTools } from "@/lib/mcp/workspace/planning-tools"
import { registerReleaseTools } from "@/lib/mcp/workspace/release-tools"
import { registerPlatformTools } from "@/lib/mcp/workspace/platform-tools"
import { registerBuildTools } from "@/lib/mcp/workspace/build-tools"
import { registerDeployTools } from "@/lib/mcp/workspace/deploy-tools"
import { registerAgentTeamTools } from "@/lib/mcp/agent-team/register-tools"
import { publicOrigin } from "@/lib/mcp/oauth/protocol"
import { workspaceScopeError } from "@/lib/mcp/workspace-scope"
import { activeTools, withWorkspaceScopeGate } from "@/lib/mcp/workspace/scope-gate"
import { isToolInProfile, resolveWorkspaceProfile, type WorkspaceMcpProfile } from "@/lib/mcp/workspace/tool-profiles"

type McpHandlerFn = ReturnType<typeof createMcpHandler>
const handlersByProfile = new Map<WorkspaceMcpProfile, McpHandlerFn>()

function getHandlerForProfile(profile: WorkspaceMcpProfile): McpHandlerFn {
  const existing = handlersByProfile.get(profile)
  if (existing) return existing

  const created = createMcpHandler(
  async (server) => {
    const gated = withWorkspaceScopeGate(server, profile)
    registerWorkspacePreviews(gated, () => {
      const auth = authContext.getStore()
      return auth && { tenantId: auth.tenantId, tenantSlug: auth.tenantSlug, canRead: hasScope(auth, "read"), canWrite: hasScope(auth, "write") && auth.isHostingPlanPaid }
    })

    // =========================================================================
    // 1. FULL SCHEMA, PLANNING, CONTENT, MEDIA, DEPLOY & RELEASE TOOLS
    // =========================================================================

    registerSchemaTools(gated)
    registerContentTools(gated)
    registerSampleContentTools(gated)
    registerSingleTypeAndComponentTools(gated)
    registerWebhookTools(gated)
    registerMediaTools(gated)
    registerPlanningTools(gated)
    registerReleaseTools(gated)
    registerPlatformTools(gated)
    registerBuildTools(gated)
    registerDeployTools(gated)
    registerAgentTeamTools(gated, "workspace", () => {
      const auth = authContext.getStore()
      if (!auth) return undefined
      return {
        namespaceKey: auth.tenantId,
        tenantId: auth.tenantId,
        canRead: hasScope(auth, "read"),
        canWrite: hasScope(auth, "write"),
      }
    })

    // ── Resources (MCP Parity with Global MCP) ───────────────────────────────
    server.registerResource(
      "workspace-playbook",
      "sacms://workspace/playbook",
      {
        title: "SaCMS Workspace Agent Playbook",
        description: "Ordered workflow and design/security guidelines for building or revising this workspace's website.",
        mimeType: "text/markdown",
      },
      async (uri: URL) => {
        const auth = authContext.getStore()
        if (!auth) throw new Error("Unauthorized: a valid SaCMS Workspace MCP token is required.")
        return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: fitGuidanceToTools(buildWorkspacePlaybook(auth.tenantName), activeTools(auth)) }] }
      },
    )

    server.registerResource(
      "workspace-schema",
      "sacms://workspace/schema",
      {
        title: "Workspace Live CMS Schema",
        description: "Live snapshot of every Content Type, Single Type, and Component in this workspace.",
        mimeType: "application/json",
      },
      async (uri: URL) => {
        const auth = authContext.getStore()
        if (!auth || !hasScope(auth, "read")) throw new Error("Unauthorized: a valid read-scoped SaCMS Workspace MCP token is required.")
        const tenantDb = await getTenantDb(auth.tenantSlug)
        const schema = await getFullSchemaForTenant(tenantDb, auth.tenantId, {
          id: auth.tenantId,
          name: auth.tenantName,
          slug: auth.tenantSlug,
        })
        return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(schema, null, 2) }] }
      },
    )

    server.registerResource(
      "workspace-field-types",
      "sacms://workspace/field-types",
      {
        title: "SaCMS Field Types & Options Reference",
        description: "Authoritative catalog of SaCMS field types, allowed options, and entry value shapes.",
        mimeType: "application/json",
      },
      async (uri: URL) => {
        const auth = authContext.getStore()
        if (!auth) throw new Error("Unauthorized: a valid SaCMS Workspace MCP token is required.")
        return {
          contents: [{
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({ categories: FIELD_CATEGORIES, fieldTypes: FIELD_TYPES, guide: FIELD_TYPE_GUIDE }, null, 2),
          }],
        }
      },
    )

    // ── Prompts (MCP Parity with Global MCP) ─────────────────────────────────
    server.registerPrompt(
      "build-website",
      {
        title: "Build or Revise Workspace Website",
        description: "Start building or revising this workspace's frontend end-to-end following the SaCMS Workspace playbook.",
        argsSchema: {
          goal: z.string().optional().describe("What to build or change, e.g. 'company profile klinik gigi' or 'ubah warna header & tambah halaman kontak'."),
        },
      },
      async ({ goal }) => ({
        messages: [{
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `${goal ? `Tujuan: "${goal}".\n\n` : ""}` +
              "Ikuti alur resmi SaCMS Workspace MCP (v5.5) agar hasil website berkelas agency:\n" +
              "1. WAJIB mulai dengan memanggil `begin_website_project({ brief })` untuk inisialisasi build run, ringkasan skema aktual, rekomendasi preset OKLCH Light/Dark, aturan Agent Skill, dan panduan `_workflow` langkah demi langkah.\n" +
              "2. Inspeksi skema detail via `get_full_schema` & `list_field_types`, simpan blueprint arsitektur + `designSpec` via `save_build_plan`, validasi perubahan lewat `plan_schema_migration`, lalu sinkronkan `site-settings` (brand, logo, warna hex preset).\n" +
              "3. Impor foto nyata berlisensi via `import_media_from_url` (atau `upload_media`), lalu isi konten realistis via `seed_sample_content(mediaIds: [...])` / `create_content_entry`.\n" +
              "4. Ambil `get_starter_template`, buka Sandbox via `start_preview`, cek struktur via `list_preview_files`, pasang komponen shadcn via `run_preview_command({ action: 'shadcn_add', components: [...] })`, dan terapkan desain bespoke di `apply_preview_changes`.\n" +
              "5. WAJIB jalankan `verify_preview_build` (harus `visualClean: true`, 0 broken images/raw HTML leak) dan `audit_website_quality` (target Grade A/B) sebelum `save_preview_changes`, `tag_system_release`, dan `run_release_readiness_check`.\n" +
              "6. Berikan link pratinjau dan arahkan admin untuk merilis production di Infrastructure → Hosting.",
          },
        }],
      }),
    )

    server.registerPrompt(
      "seed-content",
      {
        title: "Plan & Seed Sample Content",
        description: "Inspect the workspace schema, upload real assets if needed, plan realistic sample content, and seed it cleanly.",
        argsSchema: {
          topic: z.string().optional().describe("Business domain or topic for the sample content, e.g. 'kedai kopi artisan di Bandung'."),
        },
      },
      async ({ topic }) => ({
        messages: [{
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `${topic ? `Topik konten: "${topic}".\n\n` : ""}` +
              "1. Baca `get_full_schema` dan `list_field_types` agar bentuk setiap field akurat.\n" +
              "2. Impor gambar nyata berlisensi lewat `import_media_from_url` (atau `upload_media`) agar setiap entri memiliki foto nyata.\n" +
              "3. Jalankan `plan_sample_content` dengan `mediaIds` untuk merencanakan batch data sampel.\n" +
              "4. Isi konten dengan `seed_sample_content(mediaIds: [...])` dan verifikasi hasilnya lewat `verify_sample_batch`.",
          },
        }],
      }),
    )

    server.registerPrompt(
      "upgrade-system",
      {
        title: "Upgrade Workspace System to Next Version",
        description: "Safely evolve schema, merge upstream starter updates, verify in Sandbox, and tag a new semantic release (e.g. v1.1.0 or v2.0.0).",
        argsSchema: {
          targetVersion: z.string().optional().describe("Target semantic version, e.g. '1.1.0' or '2.0.0'."),
          changes: z.string().optional().describe("Requested new features or upgrades."),
        },
      },
      async ({ targetVersion, changes }) => ({
        messages: [{
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Upgrade sistem workspace${targetVersion ? ` ke v${targetVersion}` : ""}${changes ? `: "${changes}"` : ""}.\n\n` +
              "1. Cek versi saat ini via `list_system_releases`, `get_infrastructure_status`, dan `check_upstream_updates`.\n" +
              "2. Simpan blueprint upgrade via `save_build_plan`.\n" +
              "3. Jika ada perubahan schema, WAJIB jalankan `plan_schema_migration` terlebih dahulu untuk memastikan nol breaking change pada data production.\n" +
              "4. Jika starter punya commit baru, jalankan `plan_system_upgrade` untuk melihat 3-way diff (auto-updatable vs merge conflicts).\n" +
              "5. Terapkan perubahan di Sandbox (`start_preview` → `apply_preview_changes`), verifikasi lewat `verify_preview_build`, simpan via `save_preview_changes`.\n" +
              "6. Tandai versi baru lewat `tag_system_release` dan jalankan `run_release_readiness_check` sebelum admin merilis production.",
          },
        }],
      }),
    )

  },
  {
    serverInfo: { name: "sacms-mcp", version: WORKSPACE_MCP_VERSION },
    instructions: fitGuidanceToTools(WORKSPACE_MCP_INSTRUCTIONS, (tool) => isToolInProfile(tool, profile)),
  }
)
  handlersByProfile.set(profile, created)
  return created
}

// ─── HTTP Request Handlers & Protocol Wrapper ─────────────────────────────────

export async function authenticateRequest(req: Request) {
  let token = ""
  const authHeader = req.headers.get("authorization")
  
  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.replace("Bearer ", "")
  } else {
    const url = new URL(req.url)
    token = url.searchParams.get("token") || ""
  }

  const auth = await resolveToken(token)
  return auth
}

function patchRequestUrl(req: Request): Request {
  const forwardedHost = req.headers.get("x-forwarded-host") || req.headers.get("host")
  const forwardedProto = req.headers.get("x-forwarded-proto") || "https"
  
  if (forwardedHost) {
    try {
      const url = new URL(req.url)
      url.host = forwardedHost
      url.port = ""
      url.protocol = forwardedProto ? `${forwardedProto}:` : "https:"
      const newHeaders = new Headers(req.headers)
      newHeaders.set("host", forwardedHost)

      return new Request(url.toString(), {
        method: req.method,
        headers: newHeaders,
        body: req.body,
        duplex: 'half'
      } as any)
    } catch(e) {
      return req
    }
  }
  return req
}

/**
 * Shared by GET/POST/DELETE — the MCP protocol uses all three on the same
 * endpoint, and every request needs the same auth → rate-limit → dispatch
 * sequence. Two rate limits apply, in order:
 *
 *  1. Per client IP, BEFORE authentication — an invalid-token guess still
 *     costs a DB lookup inside resolveToken(), so brute-forcing tokens must
 *     be throttled before that lookup runs, not after.
 *  2. Per tenant, once authenticated, scaled by plan (reusing the same
 *     getTenantRateLimit() tiers the public content API uses) — so even a
 *     valid token can't hammer expensive tools (deploy_to_sacms) or the DB
 *     without bound.
 */
export async function handleMcpRequest(req: Request, opts: { workspaceSlug?: string } = {}): Promise<Response> {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown"
    const ipLimit = await rateLimit(`mcp_ip:${ip}`, { limit: 120, windowSeconds: 60 })
    if (!ipLimit.success) {
      const retryAfterSeconds = Math.max(1, Math.ceil((ipLimit.resetAt - Date.now()) / 1000))
      return NextResponse.json(
        { error: "Rate limit exceeded. Try again later.", retryAfterSeconds },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSeconds),
            "RateLimit-Limit": String(ipLimit.limit),
            "RateLimit-Remaining": String(Math.max(0, ipLimit.remaining)),
            "RateLimit-Reset": String(retryAfterSeconds),
          },
        },
      )
    }

    const auth = await authenticateRequest(req)
    if (!auth) {
      // RFC 9728: point the client at the protected-resource metadata so it can
      // start the OAuth flow. Clients that already hold a token ignore this.
      const origin = publicOrigin(new URL(req.url).origin)
      return NextResponse.json(
        { error: "Unauthorized: Invalid or missing API token." },
        {
          status: 401,
          headers: {
            "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${opts.workspaceSlug ? `/api/mcp/w/${opts.workspaceSlug}` : "/api/mcp"}"`,
          },
        },
      )
    }
    const scopeError = workspaceScopeError(auth, opts.workspaceSlug)
    if (scopeError) {
      return NextResponse.json({ error: scopeError, code: "WRONG_WORKSPACE" }, { status: 403 })
    }
    if (auth.paymentError) {
      return NextResponse.json({
        error: auth.paymentError,
        code: "PAYMENT_REQUIRED",
        plan: auth.plan,
        upgradeUrl: `/dashboard/${auth.tenantSlug}/subscriptions`
      }, { status: 402 })
    }

    const tenantLimit = await rateLimit(`mcp_tenant:${auth.tenantId}`, getTenantRateLimit(auth.plan))
    if (!tenantLimit.success) {
      const retryAfterSeconds = Math.max(1, Math.ceil((tenantLimit.resetAt - Date.now()) / 1000))
      return NextResponse.json(
        { error: "Rate limit exceeded for this workspace. Try again later.", retryAfterSeconds },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSeconds),
            "RateLimit-Limit": String(tenantLimit.limit),
            "RateLimit-Remaining": String(Math.max(0, tenantLimit.remaining)),
            "RateLimit-Reset": String(retryAfterSeconds),
          },
        },
      )
    }

    const profile = resolveWorkspaceProfile(new URL(req.url).searchParams.get("profile"))
    const activeHandler = getHandlerForProfile(profile)
    const patchedReq = patchRequestUrl(req)
    return await authContext.run({ ...auth, profile }, () => activeHandler(patchedReq))
  } catch (error: any) {
    console.error("MCP Error:", error)
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 })
  }
}

export async function GET(req: Request) {
  return handleMcpRequest(req)
}

export async function POST(req: Request) {
  return handleMcpRequest(req)
}

export async function DELETE(req: Request) {
  return handleMcpRequest(req)
}
