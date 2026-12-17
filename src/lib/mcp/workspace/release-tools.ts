// Workspace MCP — Semantic Versioning, Diff & System Upgrade Engine
// (tag_system_release, list_system_releases, diff_website_versions, check_upstream_updates, plan_system_upgrade).
import { markBuildRunProgress } from "@/lib/infrastructure/mcp-build-run"
import { z } from "zod"
import { db } from "@/lib/database"
import { activeSchema, compareSchema } from "@/lib/infrastructure/site-schema-contract"
import { getLatestDeploymentSource, getDeploymentSourceByRevision } from "@/lib/infrastructure/mcp-deployment-source"
import {
  loadStarterSnapshot,
  readStarterLock,
  workspaceLockKey,
  computeStarterUpgradePlan,
} from "@/lib/infrastructure/starter-template"
import { fileSha256 } from "@/lib/infrastructure/template-versions"
import { authContext, hasScope, permissionDenied, UNAUTHORIZED, type McpServer } from "./context"

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

type SavedFile = { name?: string; path?: string; content: string; encoding?: "utf-8" | "base64" }

function normalizeFiles(raw: unknown): Array<{ path: string; content: string; encoding?: "utf-8" | "base64" }> {
  if (!Array.isArray(raw)) return []
  return (raw as SavedFile[])
    .filter((f) => f && typeof f.content === "string" && (typeof f.path === "string" || typeof f.name === "string"))
    .map((f) => ({
      path: (f.path ?? f.name) as string,
      content: f.content,
      encoding: f.encoding,
    }))
}

async function resolveRevisionOrVersion(tenantId: string, ref: string) {
  if (SEMVER_RE.test(ref)) {
    const rel = await db.workspaceRelease.findUnique({
      where: { tenantId_version: { tenantId, version: ref } },
    })
    if (!rel) return null
    const snap = await getDeploymentSourceByRevision(tenantId, rel.sourceRevisionId)
    return snap ? { label: `v${rel.version}`, revisionId: snap.id, files: normalizeFiles(snap.files), schemaSnapshot: rel.schemaSnapshot } : null
  }
  const snap = await getDeploymentSourceByRevision(tenantId, ref)
  return snap ? { label: snap.id, revisionId: snap.id, files: normalizeFiles(snap.files), schemaSnapshot: snap.schemaSnapshot } : null
}

export function registerReleaseTools(server: McpServer) {
  // ── tag_system_release ───────────────────────────────────────────────────
  server.registerTool(
    "tag_system_release",
    {
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      title: "Tag Semantic System Release (v1.0.0 / v1.1.0 / v2.0.0)",
      description:
        "Bind a saved frontend sourceRevision together with the workspace's live schema snapshot and upstream starter/template commit into a semantic-versioned WorkspaceRelease (e.g. '1.0.0', '1.1.0', '2.0.0') with changelog notes for safe future upgrades and rollbacks.",
      inputSchema: {
        version: z.string().regex(SEMVER_RE, "Versi harus mengikuti format SemVer, mis. 1.0.0 atau 1.1.0").describe("Semantic version string, e.g. '1.0.0' or '1.1.0'."),
        title: z.string().trim().min(1).max(120).describe("Short release title, e.g. 'Initial Launch' or 'Add Booking Module'."),
        releaseNotes: z.string().trim().min(1).max(4000).describe("Markdown changelog describing schema, UI, and feature changes in this version."),
        sourceRevisionId: z.string().optional().describe("Saved sourceRevision ID to tag; defaults to the latest saved revision."),
        status: z.enum(["draft", "staging", "production"]).default("staging").describe("Release lifecycle status."),
      },
      outputSchema: {
        release: z.object({
          id: z.string(),
          version: z.string(),
          title: z.string(),
          releaseNotes: z.string(),
          sourceRevisionId: z.string(),
          starterRepo: z.string().nullable(),
          starterCommit: z.string().nullable(),
          sourceTemplateId: z.string().nullable(),
          sourceTemplateVersion: z.number().nullable(),
          status: z.string(),
          createdAt: z.string(),
        }),
      },
    },
    async ({ version, title, releaseNotes, sourceRevisionId, status }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "write")) return permissionDenied("write")

      const [existingVersion, snapshot, schemaSnap, lock, tenant] = await Promise.all([
        db.workspaceRelease.findUnique({ where: { tenantId_version: { tenantId: auth.tenantId, version } } }),
        sourceRevisionId
          ? db.mcpDeploymentSource.findFirst({ where: { id: sourceRevisionId, tenantId: auth.tenantId } })
          : getLatestDeploymentSource(auth.tenantId),
        activeSchema(auth.tenantId, auth.tenantSlug),
        readStarterLock(workspaceLockKey(auth.tenantId)),
        db.tenant.findUnique({ where: { id: auth.tenantId }, select: { sourceWebsiteTemplateId: true } }),
      ])

      if (existingVersion) {
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "VERSION_EXISTS", message: `Versi '${version}' sudah ada. Gunakan versi baru (mis. bump minor/patch).` },
          content: [{ type: "text" as const, text: `❌ Versi '${version}' sudah terdaftar di workspace ini. Naikkan nomor versi SemVer.` }],
        }
      }

      if (!snapshot) {
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "NO_SOURCE_REVISION", message: "Belum ada revisi frontend tersimpan. Jalankan save_preview_changes terlebih dahulu." },
          content: [{ type: "text" as const, text: "❌ Belum ada sourceRevision tersimpan. Simpan perubahan preview terlebih dahulu." }],
        }
      }

      let sourceTemplateVersion: number | null = null
      if (tenant?.sourceWebsiteTemplateId) {
        const latestTplVer = await db.websiteTemplateVersion.findFirst({
          where: { websiteTemplateId: tenant.sourceWebsiteTemplateId },
          orderBy: { version: "desc" },
          select: { version: true },
        })
        sourceTemplateVersion = latestTplVer?.version ?? null
      }

      const created = await db.workspaceRelease.create({
        data: {
          tenantId: auth.tenantId,
          version,
          title,
          releaseNotes,
          sourceRevisionId: snapshot.id,
          schemaSnapshot: schemaSnap as unknown as object,
          starterRepo: lock?.repo ?? null,
          starterCommit: lock?.commit ?? null,
          sourceTemplateId: tenant?.sourceWebsiteTemplateId ?? null,
          sourceTemplateVersion,
          status,
          deployedAt: status === "production" ? new Date() : null,
        },
      })

      const release = {
        id: created.id,
        version: created.version,
        title: created.title,
        releaseNotes: created.releaseNotes,
        sourceRevisionId: created.sourceRevisionId,
        starterRepo: created.starterRepo,
        starterCommit: created.starterCommit,
        sourceTemplateId: created.sourceTemplateId,
        sourceTemplateVersion: created.sourceTemplateVersion,
        status: created.status,
        createdAt: created.createdAt.toISOString(),
      }

      await markBuildRunProgress(auth.tenantId, "released")

      return {
        structuredContent: { release },
        content: [{ type: "text" as const, text: JSON.stringify({ release }, null, 2) }],
      }
    }
  )

  // ── list_system_releases ─────────────────────────────────────────────────
  server.registerTool(
    "list_system_releases",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "List Workspace System Releases",
      description:
        "List semantic-versioned releases (v1.0.0, v1.1.0, ...) for this workspace along with live schema compatibility status so you know which versions are safe to deploy or roll back to.",
      inputSchema: {
        limit: z.number().int().min(1).max(50).default(20),
      },
      outputSchema: {
        releases: z.array(
          z.object({
            id: z.string(),
            version: z.string(),
            title: z.string(),
            releaseNotes: z.string(),
            sourceRevisionId: z.string(),
            starterCommit: z.string().nullable(),
            sourceTemplateId: z.string().nullable(),
            sourceTemplateVersion: z.number().nullable(),
            status: z.string(),
            schemaCompatibility: z.enum(["matches_snapshot", "schema_changed", "unknown"]),
            schemaIssues: z.array(z.string()),
            createdAt: z.string(),
          })
        ),
        total: z.number(),
      },
    },
    async ({ limit }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const [rows, currentSchema] = await Promise.all([
        db.workspaceRelease.findMany({
          where: { tenantId: auth.tenantId },
          orderBy: { createdAt: "desc" },
          take: limit,
        }),
        activeSchema(auth.tenantId, auth.tenantSlug),
      ])

      const releases = rows.map((r) => {
        const cmp = compareSchema(r.schemaSnapshot, currentSchema)
        return {
          id: r.id,
          version: r.version,
          title: r.title,
          releaseNotes: r.releaseNotes,
          sourceRevisionId: r.sourceRevisionId,
          starterCommit: r.starterCommit,
          sourceTemplateId: r.sourceTemplateId,
          sourceTemplateVersion: r.sourceTemplateVersion,
          status: r.status,
          schemaCompatibility: cmp.status as "matches_snapshot" | "schema_changed" | "unknown",
          schemaIssues: cmp.issues ?? [],
          createdAt: r.createdAt.toISOString(),
        }
      })

      const structured = { releases, total: releases.length }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── diff_website_versions ────────────────────────────────────────────────
  server.registerTool(
    "diff_website_versions",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      title: "Diff Two Website Revisions or Semantic Releases",
      description:
        "Compare two saved website revisions or semantic release versions (e.g. '1.0.0' vs '1.1.0', or two sourceRevision IDs) to inspect added, modified, and removed files without downloading full project payloads.",
      inputSchema: {
        fromVersion: z.string().min(1).describe("Baseline semantic version (e.g. '1.0.0') or sourceRevision ID."),
        toVersion: z.string().optional().describe("Target semantic version or sourceRevision ID; defaults to the latest saved revision."),
      },
      outputSchema: {
        from: z.string(),
        to: z.string(),
        summary: z.object({ added: z.number(), changed: z.number(), removed: z.number() }),
        addedFiles: z.array(z.string()),
        changedFiles: z.array(z.string()),
        removedFiles: z.array(z.string()),
      },
    },
    async ({ fromVersion, toVersion }) => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const base = await resolveRevisionOrVersion(auth.tenantId, fromVersion)
      if (!base) {
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "NOT_FOUND", message: `Versi/revisi asal '${fromVersion}' tidak ditemukan.` },
          content: [{ type: "text" as const, text: `❌ Versi atau revisi '${fromVersion}' tidak ditemukan.` }],
        }
      }

      let target = toVersion ? await resolveRevisionOrVersion(auth.tenantId, toVersion) : null
      if (!toVersion) {
        const latest = await getLatestDeploymentSource(auth.tenantId)
        if (latest) {
          target = { label: latest.id, revisionId: latest.id, files: normalizeFiles(latest.files), schemaSnapshot: latest.schemaSnapshot }
        }
      }
      if (!target) {
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "NOT_FOUND", message: `Versi/revisi tujuan '${toVersion || "latest"}' tidak ditemukan.` },
          content: [{ type: "text" as const, text: `❌ Versi atau revisi tujuan tidak ditemukan.` }],
        }
      }

      const beforeMap = new Map(base.files.map((f) => [f.path, fileSha256(f.content, f.encoding)]))
      const afterMap = new Map(target.files.map((f) => [f.path, fileSha256(f.content, f.encoding)]))

      const addedFiles: string[] = []
      const changedFiles: string[] = []
      const removedFiles: string[] = []

      for (const [p, hash] of afterMap) {
        const prev = beforeMap.get(p)
        if (prev === undefined) addedFiles.push(p)
        else if (prev !== hash) changedFiles.push(p)
      }
      for (const p of beforeMap.keys()) {
        if (!afterMap.has(p)) removedFiles.push(p)
      }

      addedFiles.sort()
      changedFiles.sort()
      removedFiles.sort()

      const structured = {
        from: base.label,
        to: target.label,
        summary: { added: addedFiles.length, changed: changedFiles.length, removed: removedFiles.length },
        addedFiles,
        changedFiles,
        removedFiles,
      }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── check_upstream_updates ───────────────────────────────────────────────
  server.registerTool(
    "check_upstream_updates",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      title: "Check Starter & Catalog Template Updates",
      description:
        "Check whether the official SaCMS starter repository or this workspace's parent catalog Website Template has newer versions available for system upgrade.",
      inputSchema: {},
      outputSchema: {
        hasUpdate: z.boolean(),
        starter: z.object({
          linked: z.boolean(),
          repo: z.string().nullable(),
          currentCommit: z.string().nullable(),
          latestCommit: z.string().nullable(),
          updateAvailable: z.boolean(),
        }),
        catalogTemplate: z.object({
          linked: z.boolean(),
          templateId: z.string().nullable(),
          templateName: z.string().nullable(),
          installedVersion: z.number().nullable(),
          latestVersion: z.number().nullable(),
          updateAvailable: z.boolean(),
        }),
      },
    },
    async () => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const [lock, tenant, latestRelease] = await Promise.all([
        readStarterLock(workspaceLockKey(auth.tenantId)),
        db.tenant.findUnique({ where: { id: auth.tenantId }, select: { sourceWebsiteTemplateId: true } }),
        db.workspaceRelease.findFirst({
          where: { tenantId: auth.tenantId },
          orderBy: { createdAt: "desc" },
          select: { sourceTemplateVersion: true },
        }),
      ])

      let latestStarterCommit: string | null = null
      let starterRepo: string | null = lock?.repo ?? null
      try {
        const snap = await loadStarterSnapshot()
        latestStarterCommit = snap.commit
        starterRepo = snap.repo
      } catch {
        // GitHub unreachable; report gracefully without failing the whole call
      }

      const starterUpdate = Boolean(lock && latestStarterCommit && lock.commit !== latestStarterCommit)

      let tplName: string | null = null
      let latestTplVersion: number | null = null
      if (tenant?.sourceWebsiteTemplateId) {
        const [tpl, ver] = await Promise.all([
          db.websiteTemplate.findUnique({ where: { id: tenant.sourceWebsiteTemplateId }, select: { name: true } }),
          db.websiteTemplateVersion.findFirst({
            where: { websiteTemplateId: tenant.sourceWebsiteTemplateId },
            orderBy: { version: "desc" },
            select: { version: true },
          }),
        ])
        tplName = tpl?.name ?? null
        latestTplVersion = ver?.version ?? null
      }

      const installedTplVersion = latestRelease?.sourceTemplateVersion ?? null
      const tplUpdate = Boolean(
        tenant?.sourceWebsiteTemplateId &&
          latestTplVersion !== null &&
          (installedTplVersion === null || latestTplVersion > installedTplVersion)
      )

      const structured = {
        hasUpdate: starterUpdate || tplUpdate,
        starter: {
          linked: Boolean(lock),
          repo: starterRepo,
          currentCommit: lock?.commit ?? null,
          latestCommit: latestStarterCommit,
          updateAvailable: starterUpdate,
        },
        catalogTemplate: {
          linked: Boolean(tenant?.sourceWebsiteTemplateId),
          templateId: tenant?.sourceWebsiteTemplateId ?? null,
          templateName: tplName,
          installedVersion: installedTplVersion,
          latestVersion: latestTplVersion,
          updateAvailable: tplUpdate,
        },
      }

      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )

  // ── plan_system_upgrade ──────────────────────────────────────────────────
  server.registerTool(
    "plan_system_upgrade",
    {
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      title: "Plan 3-Way Starter & System Upgrade",
      description:
        "Compute a safe 3-way upgrade plan between the workspace's installed starter baseline, the latest official SaCMS starter commit, and the workspace's current customized files — separating auto-updatable files from merge conflicts so you can execute a clean upgrade in Sandbox Preview.",
      inputSchema: {},
      outputSchema: {
        upToDate: z.boolean(),
        repo: z.string(),
        currentCommit: z.string().nullable(),
        latestCommit: z.string(),
        autoUpdatable: z.array(z.object({ path: z.string(), zone: z.enum(["locked", "mergeable", "open"]) })),
        addedUpstream: z.array(z.object({ path: z.string(), zone: z.enum(["locked", "mergeable", "open"]) })),
        conflicts: z.array(z.object({ path: z.string(), zone: z.enum(["locked", "mergeable", "open"]), reason: z.string() })),
        removedUpstream: z.array(z.object({ path: z.string(), zone: z.enum(["locked", "mergeable", "open"]) })),
        recommendedSteps: z.array(z.string()),
      },
    },
    async () => {
      const auth = authContext.getStore()
      if (!auth) return UNAUTHORIZED
      if (!hasScope(auth, "read")) return permissionDenied("read")

      const [lock, latestSource] = await Promise.all([
        readStarterLock(workspaceLockKey(auth.tenantId)),
        getLatestDeploymentSource(auth.tenantId),
      ])

      let latestSnapshot
      try {
        latestSnapshot = await loadStarterSnapshot()
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal memuat starter upstream."
        return {
          isError: true as const,
          structuredContent: { ok: false, code: "STARTER_UNAVAILABLE", message: msg },
          content: [{ type: "text" as const, text: `❌ ${msg}` }],
        }
      }

      const workspaceFiles = normalizeFiles(latestSource?.files)
      const plan = computeStarterUpgradePlan(lock, latestSnapshot, workspaceFiles)

      const recommendedSteps = plan.upToDate
        ? ["Starter sudah pada commit terbaru. Lanjutkan pengembangan fitur baru langsung di Sandbox Preview."]
        : [
            "1. Simpan rencana upgrade via `save_build_plan` dengan target semantic version baru.",
            "2. Jalankan `plan_schema_migration` jika versi baru menambah/mengubah Content Type atau Single Type.",
            `3. Buka Sandbox dengan \`start_preview\`, terapkan ${plan.autoUpdatable.length + plan.addedUpstream.length} file aman dan selesaikan ${plan.conflicts.length} konflik merge dengan \`apply_preview_changes\`.`,
            "4. Verifikasi dengan `verify_preview_build`, simpan via `save_preview_changes`, lalu tandai versi baru dengan `tag_system_release`.",
            "5. Jalankan `run_release_readiness_check` sebelum admin merilis production di Infrastructure → Hosting.",
          ]

      const structured = { ...plan, recommendedSteps }
      return {
        structuredContent: structured,
        content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      }
    }
  )
}
