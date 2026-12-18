import type { AgentTeamRole, AgentTeamScope } from "./types"

export const MAX_QA_ITERATIONS = 3

export interface AgentRoleDefinition {
  role: AgentTeamRole
  title: string
  roadmapRef: string
  phase: 1 | 2 | 3 | 4
  dependsOn: AgentTeamRole[]
  summary: string
  instructions: Record<AgentTeamScope, string>
  recommendedTools: Record<AgentTeamScope, string[]>
}

export const AGENT_ROLE_DEFINITIONS: Record<AgentTeamRole, AgentRoleDefinition> = {
  pm: {
    role: "pm",
    title: "Orchestrator / PM Agent",
    roadmapRef: "Product Manager / Engineering Manager",
    phase: 1,
    dependsOn: [],
    summary: "Memecah brief user menjadi backlog, sitemap, target fitur, dan acceptance criteria.",
    instructions: {
      global:
        "Analisis brief Website Template, tetapkan nama/slug template, daftar halaman (sitemap), fitur utama, dan kriteria penerimaan. Serahkan `backlog` agar Architect & Designer bisa berjalan paralel.",
      workspace:
        "Analisis brief workspace, panggil `get_project_status` / `get_build_plan`, susun sitemap, daftar fitur, dan acceptance criteria. Simpan juga ke `save_build_plan` bila relevan, lalu serahkan `backlog`.",
    },
    recommendedTools: {
      global: ["begin_website_project", "whoami", "get_website_agent_workflow", "get_project_status", "list_schema_templates", "list_website_templates"],
      workspace: ["begin_website_project", "get_agent_playbook", "get_project_status", "start_website_build", "get_build_run", "save_build_plan", "get_build_plan"],
    },
  },
  architect: {
    role: "architect",
    title: "System Architect Agent",
    roadmapRef: "Software Architect",
    phase: 1,
    dependsOn: ["pm"],
    summary: "Merancang struktur CMS (Content Types, Single Types, Components, relasi) dan kontrak skema.",
    instructions: {
      global:
        "Rancang dan buat/perbarui Global Components, Schema Template, dan Website Template (beserta demo workspace). Analisa dulu Single Types dan Components bawaan dan pakai itu; tambah Single Type baru hanya jika analisa menunjukkan yang bawaan tidak mencakupnya. Pastikan field slug, relasi, `site-settings`, dan `homepage` lengkap, lalu serahkan `schema_contract`.",
      workspace:
        "Inspeksi `get_full_schema`, rencanakan perubahan aman dengan `plan_schema_migration`, analisa dulu Single Types dan Components yang sudah ada, isi data awal `site-settings`, app settings, dan `homepage`, baru buat Content Types yang belum ada tanpa menduplikasi model default. Serahkan `schema_contract` berisi exact slug dan field.",
    },
    recommendedTools: {
      global: ["list_field_types", "list_global_components", "create_global_component", "create_schema_template", "update_schema_template", "create_website_template", "get_schema_template"],
      workspace: ["list_field_types", "get_full_schema", "plan_schema_migration", "create_content_type", "update_content_type", "create_single_type", "update_single_type", "create_component", "update_component"],
    },
  },
  designer: {
    role: "designer",
    title: "UI/UX Designer Agent",
    roadmapRef: "UX Design / Design System",
    phase: 1,
    dependsOn: ["pm"],
    summary: "Menentukan arah desain (warna, font, navigasi, susunan halaman).",
    instructions: {
      global:
        "Panggil `get_builder_guide`, tentukan arah visual (ikuti prompt pengguna bila detail), struktur navigasi, dan 5–7 section homepage. Serahkan `design_spec`.",
      workspace:
        "Tentukan framework, palet brand dan font (ikuti prompt pengguna bila detail), struktur navigasi, dan peta section ke model CMS. Serahkan `design_spec`.",
    },
    recommendedTools: {
      global: ["get_builder_guide", "get_schema_template"],
      workspace: ["get_agent_playbook", "get_full_schema"],
    },
  },
  content: {
    role: "content",
    title: "Content & SEO Agent",
    roadmapRef: "Technical Writer / SEO",
    phase: 2,
    dependsOn: ["architect"],
    summary: "Mengimpor media nyata, mengisi data realistis, `site-settings`, metadata SEO, dan microcopy.",
    instructions: {
      global:
        "Impor gambar nyata via `import_demo_media_from_url`, isi dan terbitkan `site-settings` serta semua bagian `homepage` yang dipakai (`update_demo_single_type_entry` dengan `publish: true`), dan seed konten realistis (`seed_demo_sample_content` dengan `mediaIds`). Verifikasi dengan `verify_demo_sample_batch` lalu serahkan `content_manifest`.",
      workspace:
        "Impor gambar nyata via `import_media_from_url`, lengkapi `site-settings` dan semua bagian `homepage` yang dipakai (`update_single_type_content`), dan seed konten realistis (`seed_sample_content` dengan `mediaIds`). Verifikasi dengan `verify_sample_batch` lalu serahkan `content_manifest`.",
    },
    recommendedTools: {
      global: ["get_schema_template", "import_demo_media_from_url", "upload_demo_media", "plan_demo_sample_content", "seed_demo_sample_content", "verify_demo_sample_batch", "save_demo_content_entry", "update_demo_single_type_entry"],
      workspace: ["get_full_schema", "import_media_from_url", "upload_media", "plan_sample_content", "seed_sample_content", "verify_sample_batch", "create_content_entry", "update_content_entry", "update_single_type_content"],
    },
  },
  backend: {
    role: "backend",
    title: "Backend / CMS Integration Agent",
    roadmapRef: "Backend Developer",
    phase: 2,
    dependsOn: ["architect"],
    summary: "Memverifikasi kontrak API publik/GraphQL, environment variables, webhook, dan fetcher tipe data.",
    instructions: {
      global:
        "Verifikasi kontrak field pada demo schema & source frontend (`read_preview_file`), pastikan helper fetcher/tipe data sinkron dengan `schema_contract`.",
      workspace:
        "Verifikasi `get_api_info`, `inspect_api_capabilities`, `list_deployment_env`, siapkan API key / webhook bila dibutuhkan backlog, dan pastikan kontrak fetcher sinkron dengan `schema_contract`. Serahkan `integration_contract`.",
    },
    recommendedTools: {
      global: ["get_schema_template", "list_preview_files", "read_preview_file", "apply_preview_changes"],
      workspace: ["get_full_schema", "get_api_info", "get_openapi_spec", "inspect_member_roles", "request_member_changes", "inspect_api_capabilities", "get_or_create_api_key", "list_deployment_env", "add_deployment_env", "create_webhook", "test_webhook", "read_preview_file"],
    },
  },
  frontend: {
    role: "frontend",
    title: "Frontend Engineer Agent",
    roadmapRef: "Frontend Developer",
    phase: 2,
    dependsOn: ["architect", "designer", "backend"],
    summary: "Membangun UI responsif di Sandbox sesuai design spec & kontrak API.",
    instructions: {
      global:
        "Mulai sandbox (`start_website_template_preview`), baca struktur file (`list_preview_files`), pasang komponen (`run_preview_command`), dan terapkan seluruh halaman/komponen/CSS (`apply_preview_changes`) sesuai `design_spec` & `schema_contract`. Serahkan `frontend_manifest`.",
      workspace:
        "Mulai sandbox (`start_preview`), inspeksi file (`list_preview_files`), pasang komponen (`run_preview_command`), dan bangun seluruh route & komponen UI (`apply_preview_changes`) sesuai `design_spec` & `integration_contract`. Serahkan `frontend_manifest`.",
    },
    recommendedTools: {
      global: ["start_website_template_preview", "get_website_template_preview", "list_preview_files", "read_preview_file", "run_preview_command", "apply_preview_changes", "get_preview_logs", "extend_preview"],
      workspace: ["start_preview", "get_preview_url", "list_preview_files", "read_preview_file", "run_preview_command", "apply_preview_changes", "get_preview_logs", "extend_preview"],
    },
  },
  qa: {
    role: "qa",
    title: "QA & Security Agent",
    roadmapRef: "QA Engineer / Cyber Security",
    phase: 3,
    dependsOn: ["content", "frontend"],
    summary: "Menjalankan verifikasi build, audit visual/kualitas, dan pemeriksaan keamanan sebelum rilis.",
    instructions: {
      global:
        "Jalankan `verify_preview_build`, `audit_website_quality`, dan `verify_demo_sample_batch`. Periksa keamanan dasar (tanpa XSS, tanpa hardcoded secret, tanpa broken link). Serahkan `qa_report` (`PASS` hanya jika `visualClean: true` dan tanpa issue critical).",
      workspace:
        "Jalankan `verify_preview_build`, `audit_website_quality`, `run_release_readiness_check`, dan cek `get_preview_logs`. Periksa keamanan dasar (XSS/injection/broken link). Serahkan `qa_report` (`PASS` hanya jika `visualClean: true` dan tanpa issue critical).",
    },
    recommendedTools: {
      global: ["verify_preview_build", "audit_website_quality", "get_preview_logs", "list_preview_files", "read_preview_file", "verify_demo_sample_batch"],
      workspace: ["verify_preview_build", "audit_website_quality", "get_preview_logs", "list_preview_files", "read_preview_file", "run_release_readiness_check"],
    },
  },
  devops: {
    role: "devops",
    title: "DevOps & Deploy Agent",
    roadmapRef: "DevOps Engineer",
    phase: 4,
    dependsOn: ["qa"],
    summary: "Menyimpan perubahan final sandbox, men-deploy ke cloud, memverifikasi URL aktif, dan menandai rilis.",
    instructions: {
      global:
        "Hanya berjalan setelah `qa` berstatus `PASS`. Jalankan `save_preview_changes`, `redeploy_website_template_demo` / `deploy_to_sacms`, verifikasi `get_website_template_demo_status`, dan serahkan `release_manifest` berisi URL demo aktif.",
      workspace:
        "Hanya berjalan setelah `qa` berstatus `PASS`. Jalankan `save_preview_changes`, pastikan deployment selesai (`get_deployment_status`), verifikasi URL live (`verify_deployment_url`), tandai versi (`tag_system_release`), lalu serahkan `release_manifest`.",
    },
    recommendedTools: {
      global: ["save_preview_changes", "stop_preview", "redeploy_website_template_demo", "get_website_template_demo_status", "deploy_to_sacms", "get_global_operation_status", "get_approval_status"],
      workspace: ["save_preview_changes", "stop_preview", "configure_deployment_domain", "make_deployment_public", "get_deployment_status", "verify_deployment_url", "tag_system_release", "rollback_website"],
    },
  },
}

export function buildAgentTeamOverviewMarkdown(scope: AgentTeamScope): string {
  const header =
    scope === "global"
      ? "# SaCMS Global MCP — Multi-AI Agent Team (8 Roles)\n\nGunakan endpoint `/api/mcp/global-schema?profile=role:<role>` atau prompt `build-with-agent-team`.\n"
      : "# SaCMS Workspace MCP — Multi-AI Agent Team (8 Roles)\n\nGunakan endpoint `/api/mcp/w/<tenant>?profile=role:<role>` atau prompt `build-with-agent-team`.\n"

  const rows = Object.values(AGENT_ROLE_DEFINITIONS).map((def) => {
    const deps = def.dependsOn.length ? def.dependsOn.join(", ") : "—"
    const tools = def.recommendedTools[scope].map((t) => `\`${t}\``).join(", ")
    return `| **${def.title}** (\`role:${def.role}\`) | Fase ${def.phase} | ${deps} | ${def.summary} | ${tools} |`
  })

  return [
    header,
    "| Role | Fase | Dependensi | Tanggung Jawab | Tool Utama |",
    "| :--- | :--- | :--- | :--- | :--- |",
    ...rows,
    "",
    "## Aturan Gate & Anti-Loop",
    `- **Hard Gate QA → DevOps:** \`devops\` tidak dapat di-claim sebelum \`qa\` lulus (\`status: "PASS"\`, \`visualClean: true\`, 0 critical issues).`,
    `- **Batas Iterasi Perbaikan:** Maksimal **${MAX_QA_ITERATIONS} iterasi** siklus \`QA FAIL → Fix\`. Jika melebihi batas, sesi berstatus \`needs_human_review\`.`,
  ].join("\n")
}
