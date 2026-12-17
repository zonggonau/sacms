import { getLatestDeploymentSource } from "@/lib/infrastructure/mcp-deployment-source"
import { NextResponse } from "next/server"
import { getWebsiteTemplateRun, websiteTemplateRunKey } from "@/lib/infrastructure/website-template-run"
import { db } from "@/lib/database"
import { hasReadyProduction, addDomainToProject, deleteVercelProject, getDomainConfig, removeDomainFromProject, getLatestDeployment, getDeploymentBuildLogs, getDeploymentStatus } from "@/lib/vercel-client"
import { withStaffAuth, apiError } from "@/lib/api/route-helpers"
import { isTenantPlanPaid } from "@/lib/infrastructure/hosting-plan"
import { deployTenantFrontend, redeployTenantFrontend } from "@/lib/infrastructure/deploy-frontend"
import { auditDependencies } from "@/lib/infrastructure/dependency-audit"
import { assertSchemaEditable } from "@/lib/schema-lock"
import { resetSchemaToStarter } from "@/lib/schema-reset"
import { workspaceLockKey } from "@/lib/infrastructure/starter-template"
import { isDemoWorkspace, listWorkspacePreviews } from "@/lib/infrastructure/workspace-previews"
import {
  startDashboardPreview,
  extendDashboardPreview,
  stopDashboardPreview,
  getDashboardPreviewLogs,
} from "@/lib/infrastructure/mcp-preview"
import { rateLimit } from "@/lib/rate-limit"
import { assertPublicUrl, safeFetch, SsrfError } from "@/lib/safe-url"
import { ROOT_DOMAIN } from "@/lib/portal-urls"
import { isGlobalWorkspace } from "@/lib/global-workspace"

export const maxDuration = 120

function isTrustedDeploymentUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== "https:") return null
    const host = parsed.hostname.toLowerCase()
    if (host.endsWith(".vercel.app") || host.endsWith(`.sites.${ROOT_DOMAIN.toLowerCase()}`)) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

async function assertProjectOwnedByTenant(projectId: string, tenantId: string): Promise<boolean> {
  const otherTenant = await db.tenant.findFirst({
    where: { vercelProjectId: projectId, id: { not: tenantId } },
    select: { id: true },
  })
  if (otherTenant) return false
  const otherSetting = await db.setting.findFirst({
    where: {
      value: projectId,
      tenantId: { not: tenantId },
      key: { endsWith: "_vercelProjectId" },
    },
    select: { id: true },
  })
  return !otherSetting
}

export const GET = withStaffAuth(async (_req, _context, { access, session }) => {
    const tenant = access.tenant
    const tenantId = tenant.id

    const settings = await db.setting.findMany({
        where: {
          tenantId,
          key: {
            in: [
              `${tenantId}_hostingStatus`,
              `${tenantId}_hostingExpiresAt`,
              `${tenantId}_vercelDeploymentUrl`,
              `${tenantId}_vercelProjectId`,
              `${tenantId}_customDomain`,
            ],
          },
        },
      })

    const hostingStatusSetting = settings.find((s) => s.key === `${tenantId}_hostingStatus`)?.value
    const hostingExpiresAtSetting = settings.find((s) => s.key === `${tenantId}_hostingExpiresAt`)?.value
    const rawVercelUrl = (tenant as any).vercelDeploymentUrl || settings.find((s) => s.key === `${tenantId}_vercelDeploymentUrl`)?.value || null
    const rawVercelProjectId = (tenant as any).vercelProjectId || settings.find((s) => s.key === `${tenantId}_vercelProjectId`)?.value || null
    const customDomain = (tenant as any).customDomain || settings.find((s) => s.key === `${tenantId}_customDomain`)?.value || null

    // Confirm the Vercel project is actually still there before reporting it
    // as deployed — a project deleted directly on vercel.com otherwise keeps
    // showing as "Live" forever in the Hosting tab, since nothing else ever
    // re-checks it. A confirmed deletion self-heals the stale DB fields too.
    const { resolveTenantHostingStatus } = await import("@/lib/infrastructure/hosting-status")
    const subdomainTokenRow = await db.tenant.findUnique({ where: { id: tenantId }, select: { publicSubdomainToken: true } })
    const vercelStatus = await resolveTenantHostingStatus(tenantId, rawVercelUrl, rawVercelProjectId, db, subdomainTokenRow?.publicSubdomainToken || tenant.slug)
    const vercelUrl = vercelStatus.url
    const vercelProjectId = vercelStatus.projectId

    const hostingStatus = (tenant as any).hostingStatus || hostingStatusSetting || "trial"
    const hostingExpiresAt = (tenant as any).hostingExpiresAt || (hostingExpiresAtSetting ? new Date(hostingExpiresAtSetting) : null)

    const isPaid = isTenantPlanPaid(tenant.plan) || session.user.role === "super_admin"
    const isEnterprise = Boolean(tenant.plan?.toLowerCase().includes("enterprise") || session.user.role === "super_admin")
    const isHostingActive = isEnterprise || Boolean(hostingStatus === "active" && hostingExpiresAt && new Date(hostingExpiresAt) > new Date())

    const [latestSource, releases, recentSources] = await Promise.all([
      db.mcpDeploymentSource.findFirst({ where: { tenantId }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } }),
      db.workspaceRelease
        .findMany({
          where: { tenantId },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: { id: true, version: true, title: true, releaseNotes: true, sourceRevisionId: true, status: true, createdAt: true, deployedAt: true },
        })
        .catch(() => []),
      db.mcpDeploymentSource
        .findMany({
          where: { tenantId },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, createdAt: true },
        })
        .catch(() => []),
    ])

    return NextResponse.json({
      tenantSlug: tenant.slug,
      hostingStatus,
      hostingExpiresAt,
      isHostingActive,
      sourceRevision: latestSource?.id ?? null,
      sourceUpdatedAt: latestSource?.createdAt?.toISOString() ?? null,
      hasProduction: vercelProjectId ? (await hasReadyProduction(vercelProjectId)) ?? Boolean(vercelUrl) : false,
      vercelDeploymentUrl: vercelUrl,
      vercelProjectId,
      customDomain,
      plan: tenant.plan,
      releases: releases.map((r) => ({
        id: r.id,
        version: r.version,
        changelog: r.releaseNotes || r.title || null,
        sourceRevision: r.sourceRevisionId,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        deployedAt: r.deployedAt?.toISOString() ?? null,
      })),
      recentSources: recentSources.map((s) => ({
        id: s.id,
        createdAt: s.createdAt.toISOString(),
      })),
      ...(await listWorkspacePreviews(tenantId, tenant.slug)),
      dnsTemplate: {
        apex: { type: "A", name: "@", value: "76.76.21.21", description: "A-Record untuk root domain (@)" },
        cname: { type: "CNAME", name: "www", value: "cname.vercel-dns.com", description: "CNAME Record untuk subdomain" },
        txt: { type: "TXT", name: "_vercel", value: "vc-domain-verify", description: "TXT Record untuk verifikasi domain" },
      },
    })
}, { minRole: "admin" })

export const POST = withStaffAuth(
  async (req, _context, { access, session }) => {
    const body = await req.json().catch(() => ({}))
    const { action, domain } = body

    const tenant = access.tenant
    const tenantId = tenant.id
    const tenantSlug = tenant.slug

    // ── ACTION: LIVE HEALTH PING MONITORING ──────────────────────────────────
    if (action === "ping") {
      const targetUrl = body.url?.trim() || (tenant as any).vercelDeploymentUrl || ""
      if (!targetUrl) {
        return NextResponse.json(
          {
            success: false,
            error: "Belum ada URL deployment aktif untuk diperiksa.",
            status: 0,
            statusText: "Belum Di-deploy",
            latencyMs: 0,
            checkedAt: new Date().toISOString(),
          },
          { status: 400 },
        )
      }
      const formattedUrl = targetUrl.startsWith("http") ? targetUrl : `https://${targetUrl}`
      const startTime = performance.now()

      try {
        await assertPublicUrl(formattedUrl, { allowHttp: false })
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 8000)

        const res = await safeFetch(formattedUrl, {
          method: "HEAD",
          headers: { "User-Agent": "SaCMS-Deploy-Monitor/1.0" },
          signal: controller.signal,
          allowHttp: false,
        })
        clearTimeout(timeoutId)

        const latencyMs = Math.round(performance.now() - startTime)
        const vercelId = res.headers.get("x-vercel-id") || null
        const server = res.headers.get("server") || "SaCMS Cloud Hosting"
        const regionCode = vercelId ? vercelId.split("::")[0] : null

        return NextResponse.json({
          success: true,
          status: res.status,
          statusText: res.statusText || (res.status === 200 ? "OK" : "Active"),
          latencyMs,
          vercelId,
          regionCode,
          server,
          ssl: formattedUrl.startsWith("https"),
          checkedAt: new Date().toISOString(),
        })
      } catch (err: any) {
        if (err instanceof SsrfError) {
          return NextResponse.json(
            { success: false, error: `URL tidak diizinkan: ${err.message}`, status: 0 },
            { status: 400 },
          )
        }
        const latencyMs = Math.round(performance.now() - startTime)
        return NextResponse.json({
          success: false,
          error: err.name === "AbortError" ? "Timeout (server tidak merespons dalam 8 detik)" : (err.message || "Gagal menghubungi server"),
          latencyMs,
          status: 0,
          statusText: "Offline / Timeout",
          checkedAt: new Date().toISOString(),
        })
      }
    }

    // ── ACTION: READ DEPLOYMENT STATUS / BUILD LOGS ──────────────────────────
    if (action === "deploy-status" || action === "build-logs") {
      const existingProjectId = await db.setting.findUnique({ where: { key: `${tenantId}_vercelProjectId` } })
      const projectId = existingProjectId?.value || (tenant as any).vercelProjectId || null
      const requestedId = typeof body.deploymentId === "string" && body.deploymentId.trim() ? body.deploymentId.trim() : null

      if (!projectId) {
        return NextResponse.json({ success: false, error: "Belum ada project deployment untuk dibaca log-nya." }, { status: 404 })
      }
      if (requestedId && !/^dpl_[a-zA-Z0-9]+$/.test(requestedId)) {
        return apiError("validation", { message: "Format deploymentId tidak valid." })
      }

      try {
        let deploymentId = requestedId
        let state = "UNKNOWN"
        let url: string | null = null

        if (deploymentId) {
          const st = await getDeploymentStatus(deploymentId)
          if (!st.simulated && (!st.projectId || st.projectId !== projectId)) {
            return apiError("forbidden", { message: "Deployment ini bukan milik workspace Anda." })
          }
          state = st.state || "UNKNOWN"
          url = st.productionUrl || st.deploymentUrl || null
        } else {
          const latest = await getLatestDeployment(projectId)
          if (!latest) {
            return NextResponse.json({ success: true, deploymentId: null, state: "NONE", url: null, logs: [] })
          }
          deploymentId = latest.id
          state = latest.state || "UNKNOWN"
          url = latest.productionUrl || latest.deploymentUrl || null
        }

        if (action === "deploy-status") {
          return NextResponse.json({ success: true, deploymentId, state, url })
        }

        const logResult = deploymentId ? await getDeploymentBuildLogs(deploymentId) : { lines: [], errorLines: [] }
        const errorSet = new Set(logResult.errorLines)
        const logs = logResult.lines.map((line) => ({
          type: errorSet.has(line) ? "stderr" : "stdout",
          text: line,
        }))
        return NextResponse.json({ success: true, deploymentId, state, url, logs })
      } catch (err: any) {
        return NextResponse.json({ success: false, error: err?.message || "Gagal mengambil status/log deployment." }, { status: 500 })
      }
    }

    // ── ACTION: LIVE SANDBOX PREVIEW LIFECYCLE (Start / Extend / Stop / Logs) ──
    if (
      action === "preview-start" ||
      action === "preview-extend" ||
      action === "preview-stop" ||
      action === "preview-logs"
    ) {
      const websiteTemplateId =
        typeof body.websiteTemplateId === "string" && body.websiteTemplateId.trim()
          ? body.websiteTemplateId.trim()
          : null

      try {
        if (action === "preview-start") {
          const rl = await rateLimit(`preview-start:${tenantId}`, {
            limit: 6,
            windowSeconds: 15 * 60,
          })
          if (!rl.success) {
            return NextResponse.json(
              { success: false, error: "Terlalu banyak permintaan memulai preview. Coba lagi dalam beberapa menit." },
              { status: 429 },
            )
          }
          const previewSession = await startDashboardPreview(tenantId, tenantSlug, websiteTemplateId)
          const previewSummary = await listWorkspacePreviews(tenantId, tenantSlug)
          return NextResponse.json({
            success: true,
            session: previewSession,
            ...previewSummary,
          })
        }

        if (action === "preview-extend") {
          const previewSession = await extendDashboardPreview(tenantId, tenantSlug, websiteTemplateId)
          const previewSummary = await listWorkspacePreviews(tenantId, tenantSlug)
          return NextResponse.json({
            success: true,
            session: previewSession,
            ...previewSummary,
          })
        }

        if (action === "preview-stop") {
          const discardChanges = body.discardChanges === true
          const previewSession = await stopDashboardPreview(tenantId, tenantSlug, {
            websiteTemplateId,
            discardChanges,
          })
          const previewSummary = await listWorkspacePreviews(tenantId, tenantSlug)
          const blockedByUnsavedChanges =
            previewSession.status === "ready" && previewSession.hasUnsavedChanges && !discardChanges
          return NextResponse.json({
            success: true,
            blockedByUnsavedChanges,
            session: previewSession,
            ...previewSummary,
          })
        }

        // action === "preview-logs"
        const logs = await getDashboardPreviewLogs(tenantId, tenantSlug, websiteTemplateId)
        return NextResponse.json({
          success: true,
          ...logs,
        })
      } catch (err: any) {
        const message = err?.message || "Gagal memproses aksi Live Preview."
        const status =
          /tidak terdaftar|not found/i.test(message)
            ? 404
            : /CONFLICT|busy/i.test(message)
              ? 409
              : /not ready|Import existing site source/i.test(message)
                ? 400
                : 500
        return NextResponse.json({ success: false, error: message }, { status })
      }
    }

    // ── BILLING GATE: deploying to production requires a paid plan ──────────
    const isPaid = isTenantPlanPaid(tenant.plan) || session.user.role === "super_admin"
    if ((action === "deploy-production" || action === "deploy" || action === "redeploy" || action === "domain" || action === "link") && !isPaid) {
      return apiError("plan_limit", {
        message: "Deploy ke hosting produksi memerlukan paket berbayar. Upgrade paket Anda untuk melanjutkan.",
        details: { redirectTo: `/dashboard/${tenantSlug}/subscriptions`, plan: tenant.plan },
      })
    }

    // A demo workspace only backs catalog Website Templates; its demo is
    // released by the global MCP, never as a production site from Hosting.
    if ((action === "deploy-production" || action === "deploy" || action === "redeploy") && (await isDemoWorkspace(tenantId))) {
      return apiError("forbidden", { message: "Workspace demo tidak dapat di-deploy ke production. Demo katalog dirilis lewat MCP Global." })
    }

    // ── ACTION: REDEPLOY (re-run the existing project, no new files) ───────
    if (action === "deploy-production") {
      try {
        const source = await getLatestDeploymentSource(tenantId)
        if ((source?.id ?? null) !== body.sourceRevision) return NextResponse.json({ error: "Versi source berubah. Refresh Hosting sebelum merilis." }, { status: 409 })
        if (!source && !(await db.tenant.findUnique({ where: { id: tenantId }, select: { vercelDeploymentUrl: true } }))?.vercelDeploymentUrl) return NextResponse.json({ error: "Simpan source website sebelum deploy production." }, { status: 400 })
        const audit = source ? await auditDependencies(source.files) : null
        if (audit?.status === "fail") return NextResponse.json({ error: "Rilis ditahan. " + audit.detail }, { status: 409 })
        const { resolveApiOrigin } = await import("@/lib/infrastructure/frontend-env")
        const deployResult = source
          ? await deployTenantFrontend(tenantId, tenantSlug, resolveApiOrigin(), source.files)
          : await redeployTenantFrontend(tenantId, tenantSlug)
        if (source && deployResult.deploymentId) {
          const key = tenantId + "_productionSource_" + deployResult.deploymentId
          await db.setting.upsert({ where: { key }, create: { key, tenantId, value: source.id }, update: { value: source.id } })
        }
        return NextResponse.json({
          success: true,
          ...deployResult,
          sourceVersion: source?.id ?? null,
          hostType: deployResult.simulated ? "simulation" : "vercel",
        })
      } catch (err: any) {
        return NextResponse.json({ error: err.message || "Gagal melakukan redeploy" }, { status: 400 })
      }
    }

    // ── ACTION: DELETE PROJECT (irreversible — wipes the Vercel project and
    // every deployment under it, so the workspace can redeploy clean later) ─
    if (action === "delete-project") {
      const existingProjectId = await db.setting.findUnique({ where: { key: `${tenantId}_vercelProjectId` } })
      const projectId = existingProjectId?.value || (tenant as any).vercelProjectId

      if (!projectId) {
        return NextResponse.json({ error: "Tidak ada project Vercel untuk dihapus" }, { status: 400 })
      }

      if (!(await assertProjectOwnedByTenant(projectId, tenantId))) {
        return apiError("forbidden", { message: "Project Vercel ini terdaftar pada workspace lain." })
      }

      const result = await deleteVercelProject(projectId)
      if (!result.ok) {
        return NextResponse.json({ error: result.error || "Gagal menghapus project di Vercel" }, { status: 400 })
      }

      await Promise.all([
        db.tenant.update({
          where: { id: tenantId },
          data: { vercelDeploymentUrl: null, vercelProjectId: null, customDomain: null },
        }).catch((err) => console.warn("Failed to clear tenant vercel fields after delete:", err)),
        db.setting.deleteMany({
          where: {
            key: {
              in: [`${tenantId}_vercelDeploymentUrl`, `${tenantId}_vercelProjectId`, `${tenantId}_customDomain`],
            },
          },
        }).catch(() => null),
      ])

      return NextResponse.json({ success: true })
    }

    // ── ACTION: RESET WEBSITE (delete-project + wipe schema + clear
    // sourceWebsiteTemplateId in one action) — lets a tenant cleanly "start
    // over" and apply a different Website Template, instead of the two
    // disconnected manual steps (Hapus Project + Hapus Semua Schema) this
    // replaces. Vercel deletion runs first since it's the one step that can
    // fail against an external system — on failure nothing is written to
    // the DB yet, so a retry is always safe. ──────────────────────────────
    if (action === "reset-website") {
      if (await isGlobalWorkspace(access.tenant)) {
        return apiError("forbidden", { message: "Reset website tidak tersedia untuk workspace SaCMS Global." })
      }
      const lockError = await assertSchemaEditable(tenantId)
      if (lockError) return apiError("forbidden", { message: lockError.error })
      const applying = await getWebsiteTemplateRun(tenantId)
      if (applying && applying.expiresAt > Date.now()) {
        return apiError("conflict", { message: "Tunggu sampai penerapan Website Template selesai sebelum mereset workspace." })
      }

      const existingProjectId = await db.setting.findUnique({ where: { key: `${tenantId}_vercelProjectId` } })
      const projectId = existingProjectId?.value || (tenant as any).vercelProjectId

      if (projectId) {
        if (!(await assertProjectOwnedByTenant(projectId, tenantId))) {
          return apiError("forbidden", { message: "Project Vercel ini terdaftar pada workspace lain." })
        }
        const result = await deleteVercelProject(projectId)
        if (!result.ok) {
          return NextResponse.json(
            { error: result.error || "Gagal menghapus project di Vercel — reset dibatalkan, schema tidak disentuh." },
            { status: 400 },
          )
        }
      }

      await Promise.all([
        db.tenant.update({
          where: { id: tenantId },
          data: { vercelDeploymentUrl: null, vercelProjectId: null, customDomain: null, sourceWebsiteTemplateId: null },
        }).catch((err) => console.warn("Failed to clear tenant fields during reset-website:", err)),
        db.setting.deleteMany({
          where: { key: { in: [`${tenantId}_vercelDeploymentUrl`, `${tenantId}_vercelProjectId`, `${tenantId}_customDomain`] } },
        }).catch(() => null),
      ])

      // The starter lock belongs to the source that was just discarded.
      await db.setting.deleteMany({ where: { key: workspaceLockKey(tenantId) } })
      const deletedSchema = await resetSchemaToStarter(tenantId, tenantSlug)
      await db.setting.deleteMany({ where: { key: websiteTemplateRunKey(tenantId) } })

      return NextResponse.json({ success: true, deletedSchema })
    }

    // ── ACTION: LINK / UPDATE VERCEL DEPLOYMENT URL ─────────────────────────
    if (action === "link") {
      const deployUrl = body.url?.trim()
      const requestedProjectId = typeof body.projectId === "string" ? body.projectId.trim() : ""
      if (!deployUrl) {
        return NextResponse.json({ error: "URL deployment diperlukan" }, { status: 400 })
      }

      const formattedUrl = deployUrl.startsWith("http") ? deployUrl : `https://${deployUrl}`
      const trusted = isTrustedDeploymentUrl(formattedUrl)
      if (!trusted) {
        return NextResponse.json(
          { error: `URL deployment harus menggunakan HTTPS ke domain hosting tepercaya (*.vercel.app atau *.sites.${ROOT_DOMAIN}).` },
          { status: 400 },
        )
      }

      // Only super_admin may manually bind an arbitrary vercelProjectId, and never one owned by another tenant.
      let vercelProjectId: string | undefined
      if (requestedProjectId) {
        if (session.user.role !== "super_admin") {
          return apiError("forbidden", { message: "Hanya Super Admin yang dapat menautkan vercelProjectId secara manual." })
        }
        if (!(await assertProjectOwnedByTenant(requestedProjectId, tenantId))) {
          return apiError("conflict", { message: "vercelProjectId sudah tertaut pada workspace lain." })
        }
        vercelProjectId = requestedProjectId
      }

      const normalizedUrl = trusted.origin

      await Promise.all([
        db.tenant.update({
          where: { id: tenantId },
          data: {
            vercelDeploymentUrl: normalizedUrl,
            vercelProjectId: vercelProjectId || undefined,
          }
        }).catch((err) => console.warn("Failed to update tenant vercel URL:", err)),
        db.setting.upsert({
          where: { key: `${tenantId}_vercelDeploymentUrl` },
          update: { value: normalizedUrl },
          create: { tenantId, key: `${tenantId}_vercelDeploymentUrl`, value: normalizedUrl }
        }),
        ...(vercelProjectId ? [
          db.setting.upsert({
            where: { key: `${tenantId}_vercelProjectId` },
            update: { value: vercelProjectId },
            create: { tenantId, key: `${tenantId}_vercelProjectId`, value: vercelProjectId }
          })
        ] : []),
      ])

      return NextResponse.json({
        success: true,
        url: normalizedUrl,
        projectId: vercelProjectId,
      })
    }

    // ── ACTION 1: ADD / CONFIGURE CUSTOM DOMAIN FOR VERCEL ──────────────────
    if (action === "domain") {
      if (!domain) {
        return NextResponse.json({ error: "Domain name is required" }, { status: 400 })
      }

      const cleanDomain = domain.toLowerCase().trim()

      const existingProjectId = await db.setting.findUnique({
        where: { key: `${tenantId}_vercelProjectId` }
      })

      // Never trust client-supplied body.projectId; always use this tenant's own stored projectId.
      const projectId = existingProjectId?.value || (tenant as any).vercelProjectId
      if (!projectId) {
        return NextResponse.json(
          { error: "Belum ada deployment untuk workspace ini. Deploy terlebih dahulu lewat deploy_to_sacms sebelum mengatur domain." },
          { status: 400 },
        )
      }
      if (!(await assertProjectOwnedByTenant(projectId, tenantId))) {
        return apiError("forbidden", { message: "Project Vercel ini terdaftar pada workspace lain." })
      }

      // Changing to a different domain — detach the old one from the Vercel
      // project first (best-effort) so it doesn't keep sitting there forever;
      // Tenant.customDomain only ever tracks ONE "current" domain per workspace.
      const previousDomain = (tenant as any).customDomain as string | null
      if (previousDomain && previousDomain !== cleanDomain) {
        await removeDomainFromProject(projectId, previousDomain).catch((err) =>
          console.warn("[deploy] Failed to detach previous custom domain from Vercel:", err),
        )
      }

      const [domainResult, dnsConfig] = await Promise.all([
        addDomainToProject(projectId, cleanDomain).catch((err) => ({
          name: cleanDomain,
          verified: false,
          verificationRequired: true,
          verificationRecords: [{ type: "TXT", domain: `_vercel.${cleanDomain}`, value: "vc-domain-verify" }],
          error: err.message,
        })),
        getDomainConfig(cleanDomain).catch((err) => ({
          cname: "cname.vercel-dns.com",
          aRecord: "76.76.21.21",
          configured: false,
          error: err.message,
        })),
      ])

      await Promise.all([
        db.tenant.update({
          where: { id: tenantId },
          data: { customDomain: cleanDomain }
        }).catch(() => null),
        db.setting.upsert({
          where: { key: `${tenantId}_customDomain` },
          update: { value: cleanDomain },
          create: { tenantId, key: `${tenantId}_customDomain`, value: cleanDomain }
        })
      ])

      return NextResponse.json({
        success: true,
        domain: domainResult,
        dns: dnsConfig,
      })
    }

    // ── ACTION: VERIFY DOMAIN DNS STATUS ────────────────────────────────────
    if (action === "verify-domain") {
      const targetDomain = (domain || (tenant as any).customDomain || "").toLowerCase().trim()
      if (!targetDomain) {
        return NextResponse.json({ error: "Domain belum ditentukan" }, { status: 400 })
      }

      const dnsConfig = await getDomainConfig(targetDomain).catch((err) => ({
        cname: "cname.vercel-dns.com",
        aRecord: "76.76.21.21",
        configured: false,
        error: err.message,
      }))

      return NextResponse.json({
        success: true,
        domain: targetDomain,
        dns: dnsConfig,
        verified: (dnsConfig as any).configured ?? false,
      })
    }

    // ── ACTION: REMOVE CUSTOM DOMAIN ────────────────────────────────────────
    if (action === "remove-domain") {
      const existingProjectId = await db.setting.findUnique({ where: { key: `${tenantId}_vercelProjectId` } })
      const projectId = existingProjectId?.value || (tenant as any).vercelProjectId
      const currentDomain = (tenant as any).customDomain as string | null

      if (projectId && currentDomain) {
        await removeDomainFromProject(projectId, currentDomain).catch((err) =>
          console.warn("[deploy] Failed to detach custom domain from Vercel:", err),
        )
      }

      await Promise.all([
        db.tenant.update({
          where: { id: tenantId },
          data: { customDomain: null }
        }).catch(() => null),
        db.setting.deleteMany({
          where: { key: `${tenantId}_customDomain` }
        }).catch(() => null)
      ])

      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: "Gunakan Deploy Production di Infrastruktur → Hosting." }, { status: 400 })
  },
  { minRole: "admin" },
)
