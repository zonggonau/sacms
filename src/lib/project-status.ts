// Read-only project status for an agent: which phase a build is in, what is blocking it, and the one
// tool call that moves it forward. Pure: the MCP tools load the facts (project-status-facts.ts) and
// call these functions, so the workspace and global servers derive status the same way and tests can
// cover every branch without a database.
import { z } from "zod"

export type PhaseStatus = "done" | "in_progress" | "pending" | "blocked"

/** Raw zod shape for registerTool's outputSchema; both MCP servers return a ProjectStatus. */
export const projectStatusOutputSchema = {
  scope: z.enum(["workspace", "global"]),
  phases: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      status: z.enum(["done", "in_progress", "pending", "blocked"]),
      evidence: z.array(z.string()),
    }),
  ),
  currentPhase: z.string().nullable(),
  blockers: z.array(
    z.object({
      code: z.string(),
      phase: z.string(),
      severity: z.enum(["blocking", "constraint"]),
      message: z.string(),
      fix: z.string(),
    }),
  ),
  next: z
    .object({
      tool: z.string(),
      arguments: z.record(z.string(), z.unknown()),
      reason: z.string(),
    })
    .nullable(),
}

export interface ProjectPhase {
  id: string
  title: string
  status: PhaseStatus
  /** Plain facts behind the status, so an agent can explain it without another call. */
  evidence: string[]
}

export interface ProjectBlocker {
  code: string
  phase: string
  /** "blocking" stops the next step. "constraint" limits how the next step may be done. */
  severity: "blocking" | "constraint"
  message: string
  fix: string
}

export interface ProjectNext {
  tool: string
  arguments: Record<string, unknown>
  reason: string
}

export interface ProjectStatus {
  scope: "workspace" | "global"
  phases: ProjectPhase[]
  /** Id of the first phase that is not done, or null when every phase is done. */
  currentPhase: string | null
  blockers: ProjectBlocker[]
  next: ProjectNext | null
}

const PHASE_TITLES = {
  schema: "Schema",
  content: "Konten",
  template_or_starter: "Frontend dasar",
  preview: "Preview",
  staging: "Staging",
  promote: "Promosi ke produksi",
  live: "Live",
  brief: "Brief",
  frontend: "Frontend",
  demo_deploy: "Deploy demo",
  publish: "Publikasi",
} as const

/**
 * First phase still open, ignoring optional ones. Preview is never required: a build can go straight
 * to staging. Callers add their own skips (workspace content is moot once a site is live).
 */
function firstOpenPhase(phases: ProjectPhase[], skip: string[] = []): string | null {
  return phases.find((p) => p.status !== "done" && p.id !== "preview" && !skip.includes(p.id))?.id ?? null
}

// ── Workspace ───────────────────────────────────────────────────────────────

export interface WorkspaceProjectFacts {
  contentTypeCount: number
  singleTypeCount: number
  componentCount: number
  entryCount: number
  /** True when a deployment URL is recorded for the workspace. */
  hasSite: boolean
  /** Tenant.schemaFinalizedAt is set: the dashboard treats the schema as Final. */
  schemaFinalized: boolean
  /** Tenant.sourceWebsiteTemplateId: the Website Template that was applied. */
  appliedTemplateId: string | null
  /** A deployment source snapshot exists, so the frontend can be round-tripped with get_deployment_source. */
  hasDeploymentSource: boolean
  /** The workspace's most recent build run, or null when none exists. */
  run: { id: string; stage: string; lastError: string | null } | null
  /** The workspace's preview session, or null when none exists. */
  preview: { active: boolean; expired: boolean; dirty: boolean } | null
  /** The homepage Single Type exists but has no published content. */
  homepageEmpty?: boolean
}

function homepageBlocker(phase: string, tool: string): ProjectBlocker {
  return {
    code: "HOMEPAGE_EMPTY",
    phase,
    severity: "blocking",
    message: "Single Type 'homepage' (Beranda) belum berisi data asli yang terbit, jadi halaman depan akan kosong.",
    fix: `Baca field-nya, isi semua bagian yang dipakai lewat ${tool}, lalu pastikan halaman depan membacanya.`,
  }
}

export function deriveWorkspaceProjectStatus(facts: WorkspaceProjectFacts): ProjectStatus {
  const hasSchema = facts.contentTypeCount + facts.singleTypeCount + facts.componentCount > 0
  const hasBase = Boolean(facts.appliedTemplateId) || facts.hasDeploymentSource
  const stage = facts.run?.stage ?? null
  const inFlight = stage === "deploying" || stage === "verifying"

  const phases: ProjectPhase[] = [
    {
      id: "schema",
      title: PHASE_TITLES.schema,
      status: hasSchema ? "done" : "pending",
      evidence: [`${facts.contentTypeCount} Content Type, ${facts.singleTypeCount} Single Type, ${facts.componentCount} Component`],
    },
    {
      id: "content",
      title: PHASE_TITLES.content,
      status: facts.entryCount > 0 ? "done" : "pending",
      evidence: [`${facts.entryCount} entri konten`],
    },
    {
      id: "template_or_starter",
      title: PHASE_TITLES.template_or_starter,
      status: hasBase ? "done" : "pending",
      evidence: [
        facts.appliedTemplateId ? `Website Template diterapkan: ${facts.appliedTemplateId}` : "Belum ada Website Template yang diterapkan",
        facts.hasDeploymentSource ? "Ada snapshot deploy yang bisa diambil lagi" : "Belum ada snapshot deploy",
      ],
    },
    {
      id: "preview",
      title: PHASE_TITLES.preview,
      status: !facts.preview
        ? "pending"
        : facts.preview.expired && facts.preview.dirty
          ? "blocked"
          : facts.preview.active || facts.preview.dirty
            ? "in_progress"
            : "done",
      evidence: facts.preview
        ? [facts.preview.active ? "Sesi preview aktif" : facts.preview.expired ? "Sesi preview sudah berakhir" : "Sesi preview tidak aktif", facts.preview.dirty ? "Ada perubahan belum disimpan" : "Tidak ada perubahan belum disimpan"]
        : ["Belum ada sesi preview"],
    },
    {
      id: "staging",
      title: PHASE_TITLES.staging,
      status: stage === "staged" || stage === "done" || stage === "verifying" ? "done" : stage === "failed" ? "blocked" : stage === "deploying" ? "in_progress" : facts.hasSite ? "done" : "pending",
      evidence: [facts.run ? `Build run ${facts.run.id}: tahap ${facts.run.stage}` : "Belum ada build run"],
    },
    {
      id: "promote",
      title: PHASE_TITLES.promote,
      status: stage === "done" || (facts.hasSite && !inFlight && stage !== "staged" && stage !== "failed") ? "done" : stage === "staged" ? "in_progress" : "pending",
      evidence: [facts.hasSite ? "Site produksi tercatat" : "Site produksi belum tercatat"],
    },
    {
      id: "live",
      title: PHASE_TITLES.live,
      status: facts.hasSite ? "done" : "pending",
      evidence: [facts.hasSite ? "Ada URL site" : "Belum ada URL site"],
    },
  ]

  const blockers: ProjectBlocker[] = []
  if (facts.homepageEmpty && !facts.hasSite) blockers.push(homepageBlocker("content", "update_single_type_content"))
  if (facts.schemaFinalized) {
    blockers.push({
      code: "SCHEMA_FINALIZED",
      phase: "schema",
      severity: "constraint",
      message: "Schema ditandai Final di dashboard.",
      fix: "Tool MCP tetap bisa mengubah schema. Untuk mengubahnya lewat dashboard, pakai Kembalikan ke Draft di /developer/schema.",
    })
  }
  if (facts.preview?.expired && facts.preview.dirty) {
    blockers.push({
      code: "PREVIEW_EXPIRED",
      phase: "preview",
      severity: "constraint",
      message: "Sesi preview habis dengan perubahan yang belum disimpan.",
      fix: "Panggil start_preview untuk melanjutkan sesi, lalu save_preview_changes sebelum sesi berakhir.",
    })
  }
  if (stage === "released" && !facts.hasSite) {
    blockers.push({
      code: "HOSTING_PENDING",
      phase: "promote",
      severity: "constraint",
      message: "Versi sudah diberi tag, tetapi belum ada URL produksi.",
      fix: "Tidak ada yang perlu ditunggu dari sisi agen. Minta administrator merilis dari Infrastructure → Hosting.",
    })
  }
  if (stage === "failed") {
    blockers.push({
      code: "BUILD_FAILED",
      phase: "staging",
      severity: "blocking",
      message: facts.run?.lastError ? `Build terakhir gagal: ${facts.run.lastError}` : "Build terakhir gagal.",
      fix: "Panggil get_build_run dengan runId untuk melihat penyebabnya, lalu start_website_build untuk melanjutkan atau membuat ulang build.",
    })
  }

  return {
    scope: "workspace",
    phases,
    currentPhase: firstOpenPhase(phases, facts.hasSite ? ["content"] : []),
    blockers,
    next: nextWorkspaceStep(facts, { hasSchema, hasBase, stage }),
  }
}

function nextWorkspaceStep(facts: WorkspaceProjectFacts, s: { hasSchema: boolean; hasBase: boolean; stage: string | null }): ProjectNext | null {
  if (!s.hasSchema) {
    return {
      tool: "apply_website_template",
      arguments: { dryRun: true },
      reason: "Workspace belum punya schema. Terapkan Website Template: kirim templateId (dari dashboard) lalu panggil lagi tanpa dryRun. Dry run dulu untuk melihat rencananya.",
    }
  }
  if (facts.homepageEmpty && !facts.hasSite) {
    return {
      tool: "get_single_type",
      arguments: { singleTypeSlug: "homepage" },
      reason: "Beranda masih kosong. Baca field-nya, lalu isi lewat update_single_type_content sebelum menambah model atau konten lain.",
    }
  }
  if (facts.entryCount === 0 && !facts.hasSite) {
    return {
      tool: "plan_sample_content",
      arguments: {},
      reason: "Schema sudah ada tetapi belum ada konten. Rencanakan data contoh dengan plan_sample_content, lalu seed_sample_content.",
    }
  }
  if (!s.hasBase) {
    return {
      tool: "start_website_build",
      arguments: { intent: facts.hasSite ? "update" : "create" },
      reason: "Belum ada frontend dasar. start_website_build memulai build yang bisa dilanjutkan.",
    }
  }
  if (s.stage === "failed") {
    return {
      tool: "get_build_run",
      arguments: facts.run ? { runId: facts.run.id } : {},
      reason: "Build terakhir gagal. Cek penyebabnya di get_build_run, lalu lanjutkan dengan start_website_build.",
    }
  }
  if (s.stage === "discover" && facts.preview?.dirty) {
    return { tool: "save_preview_changes", arguments: {}, reason: "Ada perubahan preview yang belum disimpan." }
  }
  if (s.stage === "saved") {
    return { tool: "tag_system_release", arguments: {}, reason: "Source sudah disimpan. Beri tag versi, lalu serahkan ke administrator untuk rilis." }
  }
  if (s.stage === "released") return null
  if (s.stage === "discover" && !facts.hasSite) {
    return { tool: "start_preview", arguments: {}, reason: "Belum ada build yang berjalan di server. Lanjutkan di preview, lalu save_preview_changes dan tag_system_release." }
  }
  if (s.stage === "deploying" || s.stage === "verifying") {
    return {
      tool: "get_build_run",
      arguments: facts.run ? { runId: facts.run.id } : {},
      reason: "Build sedang berjalan. Pantau dengan get_build_run sampai tahap berikutnya.",
    }
  }
  if (s.stage === "staged") {
    return {
      tool: "promote_deployment",
      arguments: {},
      reason: "Deploy sudah di staging dan siap dipromosikan ke produksi.",
    }
  }
  if (!facts.hasSite) {
    return {
      tool: "start_website_build",
      arguments: { intent: "create" },
      reason: "Frontend dasar sudah ada, tetapi belum ada site. Mulai build dan deploy lewat start_website_build.",
    }
  }
  return null
}

// ── Global (Website Template) ───────────────────────────────────────────────

export interface GlobalProjectFacts {
  /** The Website Template, or null when no live template matches the id. */
  template: {
    id: string
    slug: string
    published: boolean
    description: string | null
    /** ISO timestamp of the last change to files or schema. */
    sourceVersion: string
    demoUrl: string | null
    /** ISO timestamp of the source the live demo was built from, or null. */
    demoSourceVersion: string | null
  } | null
  schemaCounts: { contentTypes: number; singleTypes: number; components: number }
  fileCount: number
  hasPackageJson: boolean
  /** The template's preview session, or null when none exists. */
  preview: { active: boolean; expired: boolean; dirty: boolean; sourceVersion: string } | null
  /** A publish request that is still waiting for an admin, or null. */
  pendingApproval: { id: string; status: string } | null
  schemaTemplateId?: string
  /** The demo's homepage Single Type exists but has no published content. */
  homepageEmpty?: boolean
}

export function deriveGlobalProjectStatus(facts: GlobalProjectFacts, websiteTemplateId: string): ProjectStatus {
  const t = facts.template
  const schemaCount = facts.schemaCounts.contentTypes + facts.schemaCounts.singleTypes + facts.schemaCounts.components
  const demoCurrent = Boolean(t?.demoUrl && t.demoSourceVersion && t.demoSourceVersion >= t.sourceVersion)

  const phases: ProjectPhase[] = [
    {
      id: "brief",
      title: PHASE_TITLES.brief,
      status: !t ? "pending" : t.description ? "done" : "in_progress",
      evidence: t ? [`Template ${t.slug}`, t.description ? "Deskripsi sudah diisi" : "Deskripsi belum diisi"] : ["Template tidak ditemukan"],
    },
    {
      id: "schema",
      title: PHASE_TITLES.schema,
      status: schemaCount > 0 ? "done" : "pending",
      evidence: [`${facts.schemaCounts.contentTypes} Content Type, ${facts.schemaCounts.singleTypes} Single Type, ${facts.schemaCounts.components} Component`],
    },
    {
      id: "frontend",
      title: PHASE_TITLES.frontend,
      status: facts.fileCount > 0 && facts.hasPackageJson ? "done" : facts.fileCount > 0 ? "in_progress" : "pending",
      evidence: [`${facts.fileCount} berkas`, facts.hasPackageJson ? "Ada package.json" : "Belum ada package.json"],
    },
    {
      id: "preview",
      title: PHASE_TITLES.preview,
      status: !facts.preview
        ? "pending"
        : facts.preview.expired && facts.preview.dirty
          ? "blocked"
          : facts.preview.active || facts.preview.dirty
            ? "in_progress"
            : facts.preview.sourceVersion === t?.sourceVersion
              ? "done"
              : "in_progress",
      evidence: facts.preview ? [facts.preview.active ? "Sesi preview aktif" : "Sesi preview tidak aktif", facts.preview.dirty ? "Ada perubahan belum disimpan" : "Tidak ada perubahan belum disimpan"] : ["Belum ada sesi preview"],
    },
    {
      id: "demo_deploy",
      title: PHASE_TITLES.demo_deploy,
      status: demoCurrent ? "done" : t?.demoUrl ? "in_progress" : "pending",
      evidence: t?.demoUrl
        ? [`Demo: ${t.demoUrl}`, demoCurrent ? "Demo sesuai source terbaru" : "Demo tertinggal dari source terbaru"]
        : ["Belum ada demo"],
    },
    {
      id: "publish",
      title: PHASE_TITLES.publish,
      status: t?.published ? "done" : facts.pendingApproval ? "in_progress" : "pending",
      evidence: [t?.published ? "Sudah dipublikasikan" : "Belum dipublikasikan", facts.pendingApproval ? `Permintaan persetujuan ${facts.pendingApproval.id} (${facts.pendingApproval.status})` : "Tidak ada permintaan persetujuan yang menunggu"],
    },
  ]

  const blockers: ProjectBlocker[] = []
  if (!t) {
    blockers.push({
      code: "TEMPLATE_NOT_FOUND",
      phase: "brief",
      severity: "blocking",
      message: `Website Template '${websiteTemplateId}' tidak ditemukan.`,
      fix: "Periksa id atau slug, atau buat template baru dengan create_website_template.",
    })
  }
  const homepageEmpty = Boolean(t && !t.published && facts.homepageEmpty)
  if (homepageEmpty) blockers.push(homepageBlocker("schema", "update_demo_single_type_entry dengan publish: true"))
  if (facts.preview?.expired && facts.preview.dirty) {
    blockers.push({
      code: "PREVIEW_EXPIRED",
      phase: "preview",
      severity: "constraint",
      message: "Sesi preview habis dengan perubahan yang belum disimpan.",
      fix: "Panggil start_website_template_preview untuk melanjutkan sesi, lalu save_preview_changes sebelum sesi berakhir.",
    })
  }
  if (facts.pendingApproval) {
    blockers.push({
      code: "APPROVAL_PENDING",
      phase: "publish",
      severity: "blocking",
      message: "Permintaan publikasi menunggu persetujuan admin.",
      fix: "Panggil get_approval_status dengan approvalId untuk melihat statusnya. Persetujuan dilakukan di /admin/developer/approvals.",
    })
  }

  let next: ProjectNext | null = null
  if (!t) {
    next = { tool: "create_website_template", arguments: {}, reason: "Template belum ada. Buat dengan create_website_template: sertakan schema, files, dan deskripsi." }
  } else if (schemaCount === 0) {
    next = { tool: "update_website_template", arguments: { id: t.id }, reason: "Template belum punya schema. Tambahkan schema lewat update_website_template (list_field_types dulu untuk tipe field)." }
  } else if (homepageEmpty && facts.schemaTemplateId) {
    next = { tool: "get_demo_single_type_entry", arguments: { schemaTemplateId: facts.schemaTemplateId, singleTypeSlug: "homepage" }, reason: "Beranda demo masih kosong. Baca field-nya, lalu isi lewat update_demo_single_type_entry dengan publish: true." }
  } else if (facts.fileCount === 0) {
    next = { tool: "update_website_template", arguments: { id: t.id }, reason: "Template belum punya frontend. Tulis frontend-nya (framework bebas, pakai @sacms/sdk), lalu kirim files lewat update_website_template." }
  } else if (!t.description) {
    next = { tool: "update_website_template", arguments: { id: t.id }, reason: "Lengkapi deskripsi template lewat update_website_template." }
  } else if (!demoCurrent) {
    next = t.demoUrl
      ? { tool: "redeploy_website_template_demo", arguments: { id: t.id }, reason: "Demo tertinggal dari source terbaru. Deploy ulang demo." }
      : { tool: "deploy_to_sacms", arguments: { id: t.id }, reason: "Source sudah siap, tetapi belum ada demo. Deploy ke demo lewat deploy_to_sacms." }
  } else if (!t.published) {
    next = facts.pendingApproval
      ? { tool: "get_approval_status", arguments: { approvalId: facts.pendingApproval.id }, reason: "Permintaan publikasi masih menunggu persetujuan admin." }
      : { tool: "update_website_template", arguments: { id: t.id, published: true }, reason: "Demo sudah sesuai. Ajukan publikasi dengan published: true; admin menyetujuinya di dashboard." }
  }

  return { scope: "global", phases, currentPhase: firstOpenPhase(phases), blockers, next }
}
