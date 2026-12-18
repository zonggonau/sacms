import { WORKSPACE_MCP_VERSION } from "@/lib/mcp/workspace-guidance"
import { isToolInProfile, type WorkspaceMcpProfile } from "@/lib/mcp/workspace/tool-profiles"
import { WORKSPACE_TOOL_SCOPES } from "@/lib/mcp/workspace/tool-scopes"
import type { Scope } from "@/lib/mcp/workspace/context"

export { WORKSPACE_MCP_VERSION }
export type { WorkspaceMcpProfile, Scope }

export type ToolCategory =
  | "planning"
  | "schema"
  | "content"
  | "media"
  | "sandbox"
  | "release"
  | "hosting"
  | "webhooks"
  | "platform"

export interface WorkspaceToolDoc {
  name: string
  category: ToolCategory
  scope: Scope
  hint: "read-only" | "write" | "destructive" | "external"
  summary: string
  args?: string[]
  profiles: WorkspaceMcpProfile[]
}

export const TOOL_CATEGORIES: { id: ToolCategory | "all"; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "planning", label: "Planning & Design" },
  { id: "schema", label: "Schema & Groups" },
  { id: "content", label: "Content & Seed" },
  { id: "media", label: "Media Library" },
  { id: "sandbox", label: "Sandbox Preview" },
  { id: "release", label: "Release & Upgrade" },
  { id: "hosting", label: "Hosting & Env" },
  { id: "webhooks", label: "Webhooks" },
  { id: "platform", label: "API & Info" },
]

export const WORKSPACE_PROFILE_DOCS: {
  id: WorkspaceMcpProfile
  label: string
  recommendedFor: string
  description: string
}[] = [
  {
    id: "builder",
    label: "Builder",
    recommendedFor: "AI IDE & Chat (Direkomendasikan)",
    description:
      "Fokus bangun & revisi website end-to-end: schema, media, Sandbox preview, audit kualitas, & semantic release.",
  },
  {
    id: "content",
    label: "Content",
    recommendedFor: "Editorial & Seeding",
    description:
      "Fokus kelola konten harian, Single Types, Media Library, dan batch sample content tanpa tool infrastruktur/deploy.",
  },
  {
    id: "ops",
    label: "Ops",
    recommendedFor: "DevOps & Monitoring",
    description:
      "Fokus env vars, domain, build/runtime logs, readiness check, rollback, upstream upgrade, dan webhooks.",
  },
  {
    id: "full",
    label: "Full (Default)",
    recommendedFor: "Akses Penuh Semua Tool",
    description:
      "Memuat seluruh 104 tool Workspace MCP sekaligus — dipakai otomatis bila parameter ?profile tidak disertakan.",
  },
]

export const WORKSPACE_SCOPE_DOCS: { scope: Scope; label: string; description: string }[] = [
  { scope: "read", label: "read", description: "Baca skema, konten, media, status project, log, & audit kualitas." },
  { scope: "write", label: "write", description: "Tulis/ubah konten, upload media, edit Sandbox Preview, simpan revisi & tag release." },
  { scope: "schema", label: "schema", description: "Buat/ubah Content Type, Single Type, Component, & folder grup sidebar." },
  { scope: "delete", label: "delete", description: "Hapus entri, skema, media, webhook, atau hentikan sesi Sandbox." },
  { scope: "webhooks", label: "webhooks", description: "Buat, ubah, dan uji koneksi endpoint webhook CMS." },
  { scope: "env", label: "env", description: "Kelola env var deployment, ambil API key, sinkronisasi .env.local, & call_external_api." },
]

export const WORKSPACE_MCP_RESOURCES = [
  {
    uri: "sacms://workspace/playbook",
    title: "Workspace Agent Playbook",
    mimeType: "text/markdown",
    description: "Alur kerja terurut (Phase 0–4), aturan frontend, dan pedoman keamanan untuk workspace ini.",
  },
  {
    uri: "sacms://workspace/schema",
    title: "Live CMS Schema Snapshot",
    mimeType: "application/json",
    description: "Snapshot langsung seluruh Content Types, Single Types, dan Components di workspace aktif.",
  },
  {
    uri: "sacms://workspace/field-types",
    title: "36 Field Types & Options Reference",
    mimeType: "application/json",
    description: "Katalog resmi 36 tipe field SaCMS beserta bentuk options/relationSlug dan nilai entri yang valid.",
  },
]

export const WORKSPACE_MCP_PROMPTS = [
  {
    name: "build-website",
    title: "Build or Revise Workspace Website",
    args: ["goal?"],
    description: "Memulai pembangunan atau revisi website end-to-end sesuai alur resmi Workspace MCP v5.3.",
  },
  {
    name: "seed-content",
    title: "Plan & Seed Sample Content",
    args: ["topic?"],
    description: "Inspeksi skema, impor foto nyata via URL, rencanakan batch, isi konten sampel, lalu verifikasi.",
  },
  {
    name: "upgrade-system",
    title: "Upgrade Workspace System",
    args: ["targetVersion?", "changes?"],
    description: "Upgrade aman lintas versi (v1.0.0 → v1.1.0/v2.0.0) dengan dry-run migrasi skema & 3-way starter diff.",
  },
]

type RawToolDef = Omit<WorkspaceToolDoc, "scope" | "profiles">

const RAW_TOOLS: RawToolDef[] = [
  // ── Planning, Status & Templates ──
  { name: "begin_website_project", category: "planning", hint: "write", summary: "Entrypoint utama server-driven: daftarkan build run, ringkas skema live, sematkan Agent Skill rules, dan kembalikan panduan _workflow langkah demi langkah.", args: ["brief", "intent?", "industryHint?", "targetVersion?"] },
  { name: "get_agent_playbook", category: "planning", hint: "read-only", summary: "Baca panduan alur kerja resmi (Phase 0–4) saat pertama kali terhubung ke Workspace MCP." },
  { name: "get_project_status", category: "planning", hint: "read-only", summary: "Laporan progres fase project (schema → content → preview → staging → live), daftar blocker, dan 1 tool berikutnya." },
  { name: "get_next_step", category: "planning", hint: "read-only", summary: "Menampilkan langkah tunggal berikutnya beserta tautan halaman dashboard yang relevan." },
  { name: "get_infrastructure_status", category: "planning", hint: "read-only", summary: "Cek kesiapan infrastruktur non-sensitif: mode DB/storage, status hosting, custom domain, env var names, & versi release aktif." },
  { name: "start_website_build", category: "planning", hint: "external", summary: "Entry point untuk tugas build/revisi website: membuat runId resumable dan mendeteksi konflik bila situs sudah live.", args: ["intent?"] },
  { name: "get_build_run", category: "planning", hint: "read-only", summary: "Lanjutkan sesi build yang sempat terputus berdasarkan runId atau idempotencyKey.", args: ["runId?", "idempotencyKey?"] },
  { name: "save_build_plan", category: "planning", hint: "write", summary: "Simpan blueprint arsitektur (sitemap, model akses, rencana skema, designSpec, acceptance criteria) pada build run aktif.", args: ["runId?", "plan"] },
  { name: "get_build_plan", category: "planning", hint: "read-only", summary: "Baca blueprint arsitektur yang tersimpan untuk build run tertentu atau terbaru.", args: ["runId?"] },
  { name: "list_catalog_templates", category: "planning", hint: "read-only", summary: "Telusuri Website Template terpublikasi di katalog SaCMS sebelum menerapkannya ke workspace." },
  { name: "apply_website_template", category: "planning", hint: "external", summary: "Terapkan Website Template (skema + frontend) ke workspace kosong. Selalu jalankan dengan dryRun: true terlebih dahulu.", args: ["templateId", "dryRun?"] },
  { name: "get_operation_status", category: "planning", hint: "read-only", summary: "Pantau status operasi background (apply template atau deploy) di workspace aktif.", args: ["operationId"] },

  // ── Schema, Single Types, Components & Groups ──
  { name: "get_full_schema", category: "schema", hint: "read-only", summary: "Ambil seluruh skema database workspace: Content Types, Single Types, dan Components lengkap beserta field-nya." },
  { name: "list_field_types", category: "schema", hint: "read-only", summary: "Daftar 36 tipe field resmi SaCMS, bentuk options/relationSlug yang valid, dan bentuk nilai entri-nya.", args: ["category?"] },
  { name: "plan_schema_migration", category: "schema", hint: "read-only", summary: "Dry-run perubahan skema untuk mendeteksi breaking change (hapus field, ubah tipe, relasi putus) sebelum mutasi produksi.", args: ["changes"] },
  { name: "list_content_types", category: "schema", hint: "read-only", summary: "Daftar seluruh Content Type (koleksi) beserta skema field dan jumlah entrinya." },
  { name: "get_content_type", category: "schema", hint: "read-only", summary: "Detail lengkap skema field dan metadata satu Content Type berdasarkan slug atau ID.", args: ["slug"] },
  { name: "create_content_type", category: "schema", hint: "write", summary: "Buat Content Type (koleksi) baru lengkap dengan definisi field.", args: ["name", "slug", "fields?", "description?", "showInCms?"] },
  { name: "update_content_type", category: "schema", hint: "write", summary: "Perbarui nama, deskripsi, visibilitas CMS, atau daftar field sebuah Content Type.", args: ["slug", "name?", "description?", "showInCms?", "fields?"] },
  { name: "delete_content_type", category: "schema", hint: "destructive", summary: "Hapus permanen Content Type, skema field-nya, dan seluruh entri konten di dalamnya.", args: ["slug"] },
  { name: "list_content_type_groups", category: "schema", hint: "read-only", summary: "Daftar grup/folder sidebar Content Type dalam bentuk tree bertingkat (maks. 3 level)." },
  { name: "create_content_type_group", category: "schema", hint: "write", summary: "Buat grup folder sidebar Content Type baru (opsional bersarang hingga 3 level).", args: ["name", "parentId?"] },
  { name: "rename_content_type_group", category: "schema", hint: "write", summary: "Ubah nama grup Content Type yang ada.", args: ["id", "name"] },
  { name: "reparent_content_type_group", category: "schema", hint: "write", summary: "Pindahkan grup ke induk lain atau ke level teratas.", args: ["id", "newParentId?"] },
  { name: "reorder_content_type_groups", category: "schema", hint: "write", summary: "Atur ulang urutan tampil seluruh grup sibling pada level induk yang sama.", args: ["parentId?", "orderedIds"] },
  { name: "delete_content_type_group", category: "schema", hint: "destructive", summary: "Hapus grup dan subgrupnya (Content Type di dalamnya tidak ikut terhapus, hanya dilepas dari grup).", args: ["id"] },
  { name: "assign_content_type_to_group", category: "schema", hint: "write", summary: "Masukkan, pindahkan, atau keluarkan (groupId: null) Content Type dari grup sidebar.", args: ["contentTypeId", "groupId?"] },
  { name: "list_single_types", category: "schema", hint: "read-only", summary: "Daftar seluruh Single Type (halaman tunggal seperti Homepage & site-settings)." },
  { name: "get_single_type", category: "schema", hint: "read-only", summary: "Ambil skema field dan nilai konten tersimpan dari satu Single Type.", args: ["singleTypeSlug"] },
  { name: "create_single_type", category: "schema", hint: "write", summary: "Buat Single Type baru beserta definisi field dan data awal opsional.", args: ["name", "slug", "fields?", "initialData?", "description?", "skipSingleTypeCheck?"] },
  { name: "update_single_type", category: "schema", hint: "write", summary: "Perbarui metadata atau definisi skema field dari sebuah Single Type.", args: ["singleTypeSlug", "name?", "description?", "fields?"] },
  { name: "delete_single_type", category: "schema", hint: "destructive", summary: "Hapus permanen sebuah Single Type beserta skema dan datanya.", args: ["singleTypeSlug"] },
  { name: "list_components", category: "schema", hint: "read-only", summary: "Daftar seluruh Component reusable (Hero, FAQ, SEO, dll.) di workspace." },
  { name: "get_component", category: "schema", hint: "read-only", summary: "Ambil skema field dan metadata satu Component berdasarkan slug atau ID.", args: ["componentSlug"] },
  { name: "create_component", category: "schema", hint: "write", summary: "Buat Component reusable baru untuk disematkan pada field component atau repeater.", args: ["name", "slug", "category?", "fields?", "description?"] },
  { name: "update_component", category: "schema", hint: "write", summary: "Perbarui nama, kategori, deskripsi, atau skema field sebuah Component.", args: ["componentSlug", "name?", "category?", "description?", "fields?"] },
  { name: "delete_component", category: "schema", hint: "destructive", summary: "Hapus permanen sebuah Component dan skema field-nya.", args: ["componentSlug"] },
  { name: "list_global_components", category: "schema", hint: "read-only", summary: "Daftar Component global terpublikasi dari katalog SaCMS agar dapat dipakai ulang tanpa desain dari nol." },
  { name: "get_global_component", category: "schema", hint: "read-only", summary: "Ambil definisi field lengkap satu Global Component untuk di-materialize via create_component.", args: ["slug"] },

  // ── Content Entries & Sample Seeding ──
  { name: "query_content", category: "content", hint: "read-only", summary: "Ambil daftar entri konten (PUBLISHED/DRAFT/ALL) dengan pagination, pencarian, dan sorting.", args: ["contentTypeSlug", "page?", "limit?", "status?", "search?", "sortOrder?"] },
  { name: "get_content_entry", category: "content", hint: "read-only", summary: "Ambil seluruh field JSON dan status satu entri konten berdasarkan ID uniknya.", args: ["id"] },
  { name: "create_content_entry", category: "content", hint: "write", summary: "Tambahkan entri konten baru ke sebuah Content Type dengan payload JSON.", args: ["contentTypeSlug", "data", "status?"] },
  { name: "update_content_entry", category: "content", hint: "write", summary: "Perbarui sebagian field JSON (merge) atau status workflow entri konten yang ada.", args: ["id", "data?", "status?"] },
  { name: "delete_content_entry", category: "content", hint: "destructive", summary: "Hapus satu entri konten spesifik berdasarkan ID.", args: ["id"] },
  { name: "update_single_type_content", category: "content", hint: "write", summary: "Simpan atau perbarui nilai konten singleton (mis. site-settings, homepage) tanpa mengubah skema.", args: ["singleTypeSlug", "data"] },
  { name: "get_content_preview_url", category: "content", hint: "read-only", summary: "Dapatkan URL pratinjau dashboard untuk entri atau Single Type (termasuk draft).", args: ["entryId?", "singleTypeSlug?"] },
  { name: "plan_sample_content", category: "content", hint: "read-only", summary: "Dry-run rencana pengisian konten sampel sesuai urutan dependensi relasi sebelum seed_sample_content.", args: ["mediaIds?"] },
  { name: "seed_sample_content", category: "content", hint: "write", summary: "Isi konten sampel realistis secara berurutan (relasi dulu), mendukung mediaIds agar field gambar terisi otomatis.", args: ["mediaIds?", "status?"] },
  { name: "list_sample_batches", category: "content", hint: "read-only", summary: "Daftar riwayat batch konten sampel yang pernah dibuat di workspace beserta jumlah entrinya." },
  { name: "verify_sample_batch", category: "content", hint: "read-only", summary: "Verifikasi setiap entri pada batch sampel masih ada dan tampil di public API bila PUBLISHED.", args: ["batchId"] },
  { name: "clear_sample_batch", category: "content", hint: "destructive", summary: "Bersihkan entri dari satu batch sampel tertentu (soft-delete, wajib confirm: true).", args: ["batchId", "confirm"] },

  // ── Media Library ──
  { name: "list_media", category: "media", hint: "read-only", summary: "Daftar aset media (gambar, PDF, dokumen) di Media Library workspace dengan filter pencarian & MIME.", args: ["search?", "mimeType?", "limit?"] },
  { name: "import_media_from_url", category: "media", hint: "external", summary: "Unduh gambar berlisensi dari URL HTTPS publik langsung ke Media Library (validasi SSRF, auto-WebP, tanpa base64).", args: ["url", "alt?", "filename?"] },
  { name: "upload_media", category: "media", hint: "external", summary: "Unggah file gambar/dokumen (base64 hingga 5 MB) ke storage workspace (termasuk BYOS MinIO bila aktif).", args: ["filename", "mimeType", "base64", "alt?"] },
  { name: "delete_media", category: "media", hint: "destructive", summary: "Hapus permanen aset media berdasarkan ID dari bucket storage dan database Media Library.", args: ["id"] },

  // ── Live Sandbox Preview & Quality Gate ──
  { name: "start_preview", category: "sandbox", hint: "external", summary: "Mulai atau lanjutkan sesi Live Sandbox Preview terhubung ke konten CMS." },
  { name: "get_preview_url", category: "sandbox", hint: "read-only", summary: "Baca status sesi preview, sourceVersion, dan accessUrl tanpa menyalakan Sandbox baru." },
  { name: "list_preview_files", category: "sandbox", hint: "read-only", summary: "Daftar seluruh path file, ukuran, dan zona kunci starter (locked/mergeable/open) di sesi Sandbox aktif." },
  { name: "read_preview_file", category: "sandbox", hint: "read-only", summary: "Baca isi satu file kode di sesi Sandbox Preview aktif.", args: ["path"] },
  { name: "apply_preview_changes", category: "sandbox", hint: "external", summary: "Tulis file baru/perubahan (dan opsional deletedFiles) ke Sandbox aktif; otomatis npm install & restart bila perlu.", args: ["files", "deletedFiles?"] },
  { name: "run_preview_command", category: "sandbox", hint: "external", summary: "Jalankan perintah aman ter-allowlist di Sandbox: typecheck, lint, test, atau build.", args: ["command", "args?"] },
  { name: "get_preview_logs", category: "sandbox", hint: "read-only", summary: "Baca tail log dev-server dan instalasi dependensi Sandbox untuk mendiagnosis error render/compile." },
  { name: "verify_preview_build", category: "sandbox", hint: "read-only", summary: "Jalankan tsc --noEmit, HTTP route smoke test, dan inspeksi kesehatan DOM/visual (CSS, broken image, raw HTML leak)." },
  { name: "audit_website_quality", category: "sandbox", hint: "read-only", summary: "Audit kualitas UI/UX & engineering (Grade A–D, skor 0–100): SEO, sanitasi, & media." },
  { name: "capture_preview_screenshot", category: "sandbox", hint: "read-only", summary: "Ambil screenshot halaman dari Sandbox Preview aktif (desktop atau mobile).", args: ["path?", "viewport?", "fullPage?"] },
  { name: "send_preview_request", category: "sandbox", hint: "write", summary: "Kirim GET/POST atau isi formulir (termasuk Server Action) ke situs di Sandbox Preview, dengan cookie dan laporan redirect.", args: ["path", "method?", "form?", "json?", "cookies?", "expectText?"] },
  { name: "get_typescript_types", category: "sandbox", hint: "read-only", summary: "Buat tipe TypeScript dan SaCMSRegistry dari schema workspace." },
  { name: "get_frontend_scaffold", category: "sandbox", hint: "read-only", summary: "Kerangka minimal yang bisa jalan: Next.js dengan @sacms/sdk/next, atau HTML dan JavaScript biasa.", args: ["framework"] },
  { name: "extend_preview", category: "sandbox", hint: "external", summary: "Perpanjang waktu hidup sesi Sandbox Preview aktif selama 30 menit ke depan." },
  { name: "save_preview_changes", category: "sandbox", hint: "external", summary: "Simpan revisi Sandbox yang telah terverifikasi ke riwayat source snapshot workspace.", args: ["expectedSourceVersion?"] },
  { name: "stop_preview", category: "sandbox", hint: "destructive", summary: "Hentikan sesi Sandbox Preview aktif (perubahan belum tersimpan butuh discardChanges: true).", args: ["discardChanges?"] },

  // ── Semantic Release, Versioning & Upgrades ──
  { name: "tag_system_release", category: "release", hint: "write", summary: "Ikat sourceRevision + snapshot skema + commit starter ke WorkspaceRelease berversi semantik (v1.0.0, v1.1.0, dst.).", args: ["version", "title?", "releaseNotes?", "sourceRevision?"] },
  { name: "list_system_releases", category: "release", hint: "read-only", summary: "Daftar seluruh rilis semantik workspace beserta status kompatibilitasnya terhadap skema aktif." },
  { name: "run_release_readiness_check", category: "release", hint: "read-only", summary: "Audit pra-produksi menyeluruh: kontrak skema, env vars .env.example, leak secret, sanitasi richText, branding, & status hosting." },
  { name: "get_site_source", category: "release", hint: "read-only", summary: "Baca snapshot source terbaru atau sourceVersion tertentu yang tersimpan di workspace.", args: ["sourceVersion?", "paths?", "manifestOnly?"] },
  { name: "list_website_versions", category: "release", hint: "read-only", summary: "Daftar riwayat sourceRevision (deployed & draft) terbaru untuk diff, patch, atau rollback.", args: ["limit?"] },
  { name: "diff_website_versions", category: "release", hint: "read-only", summary: "Bandingkan dua versi rilis atau dua sourceRevision untuk melihat file yang ditambah, diubah, atau dihapus.", args: ["fromVersion", "toVersion"] },
  { name: "check_upstream_updates", category: "release", hint: "read-only", summary: "Cek apakah starter resmi SaCMS atau Website Template induk punya pembaruan versi terbaru." },
  { name: "rollback_website", category: "release", hint: "destructive", summary: "Buat staging deployment baru dari file persis milik sourceRevision sebelumnya.", args: ["sourceRevision"] },

  // ── Hosting, Staging Deploys, Env Vars & Domains ──
  { name: "deploy_to_sacms", category: "hosting", hint: "external", summary: "Build satu-kali ke STAGING candidate (bukan jalur rilis utama; produksi tetap dirilis admin dari Infrastructure → Hosting).", args: ["files", "envVars?", "runId?", "idempotencyKey?"] },
  { name: "deploy_website_patch", category: "hosting", hint: "external", summary: "Build staging candidate dengan mengirim file yang berubah saja terhadap baseSourceRevision.", args: ["baseSourceRevision", "changedFiles", "deletedFiles?", "envVars?"] },
  { name: "deploy_site_version", category: "hosting", hint: "external", summary: "Deploy satu sourceVersion tersimpan ke staging candidate.", args: ["sourceVersion"] },
  { name: "promote_deployment", category: "hosting", hint: "read-only", summary: "Mengembalikan tautan Infrastructure → Hosting agar admin workspace melakukan rilis produksi secara manual." },
  { name: "get_deployment_status", category: "hosting", hint: "read-only", summary: "Cek status build (READY/BUILDING/ERROR) beserta productionUrl dan deploymentUrl.", args: ["deploymentId?"] },
  { name: "get_deployment_source", category: "hosting", hint: "read-only", summary: "Baca kembali file source dari deployment aktif (mendukung paths & manifestOnly).", args: ["deploymentId?", "paths?", "manifestOnly?"] },
  { name: "get_deployment_build_logs", category: "hosting", hint: "read-only", summary: "Baca log proses BUILD saat deployment gagal untuk mendiagnosis error kompilasi/dependensi.", args: ["deploymentId?"] },
  { name: "get_deployment_runtime_logs", category: "hosting", hint: "read-only", summary: "Baca log RUNTIME trafik live/staging untuk mendiagnosis HTTP 500 pada request nyata.", args: ["deploymentId?"] },
  { name: "verify_deployment_url", category: "hosting", hint: "read-only", summary: "Uji HTTP langsung ke domain produksi/staging untuk memastikan halaman & konten nyata ter-render (bukan 404/500/login wall).", args: ["path?", "expectedText?", "checks?", "deploymentId?"] },
  { name: "list_deployment_env", category: "hosting", hint: "read-only", summary: "Daftar NAMA key env var deployment (sistem & kustom) tanpa pernah membuka nilai secret-nya." },
  { name: "add_deployment_env", category: "hosting", hint: "write", summary: "Tambah atau perbarui env var terenkripsi pada proyek hosting workspace (butuh redeploy agar aktif).", args: ["key", "value", "targets?"] },
  { name: "sync_dev_env", category: "hosting", hint: "write", summary: "Hasilkan isi .env.local lengkap untuk development lokal (NEXT_PUBLIC_SACMS_API_URL, TENANT, SACMS_API_KEY, & env kustom)." },
  { name: "call_external_api", category: "hosting", hint: "external", summary: "Panggil API pihak ketiga secara aman dari server dengan substitusi placeholder {{ENV_KEY}} tanpa mengekspos secret ke chat.", args: ["url", "method?", "headers?", "query?", "body?"] },
  { name: "configure_deployment_domain", category: "hosting", hint: "external", summary: "Pasang dan verifikasi custom domain/subdomain pada proyek SaCMS Cloud Hosting lengkap dengan diagnostik DNS.", args: ["projectId", "domain"] },
  { name: "make_deployment_public", category: "hosting", hint: "destructive", summary: "Matikan proteksi login pada link preview deployment (hanya panggil bila diminta eksplisit oleh user).", args: ["projectId?"] },

  // ── Webhooks ──
  { name: "list_webhooks", category: "webhooks", hint: "read-only", summary: "Daftar seluruh webhook workspace beserta URL, event langganan, dan status aktifnya." },
  { name: "get_webhook", category: "webhooks", hint: "read-only", summary: "Detail konfigurasi satu webhook spesifik berdasarkan ID.", args: ["id"] },
  { name: "create_webhook", category: "webhooks", hint: "write", summary: "Daftarkan endpoint webhook baru untuk event CMS (content.published, content.updated, media.uploaded, dll.).", args: ["name", "url", "events", "secret?", "enabled?", "hookType?"] },
  { name: "update_webhook", category: "webhooks", hint: "write", summary: "Perbarui nama, URL, daftar event, secret, atau status aktif webhook.", args: ["id", "name?", "url?", "events?", "enabled?", "secret?"] },
  { name: "delete_webhook", category: "webhooks", hint: "destructive", summary: "Hapus permanen konfigurasi webhook beserta riwayat log-nya.", args: ["id"] },
  { name: "test_webhook", category: "webhooks", hint: "write", summary: "Kirim payload uji ke endpoint webhook dan laporkan delivered (true hanya untuk HTTP 2xx) beserta httpStatus.", args: ["id"] },

  // ── API, Capabilities & Member RBAC ──
  { name: "inspect_api_capabilities", category: "platform", hint: "read-only", summary: "Periksa scope aktif MCP token (read, write, delete, schema, webhooks, env) untuk menentukan operasi yang diizinkan." },
  { name: "inspect_member_roles", category: "platform", hint: "read-only", summary: "Inspeksi daftar Member Role (public, authenticated, custom) dan matriks izin Content Type tanpa mengekspos PII." },
  { name: "request_member_changes", category: "platform", hint: "write", summary: "Mengajukan perubahan field, peran, atau izin Member. Baru berlaku setelah admin workspace menyetujuinya di dashboard; tidak memberi akses ke data pengguna." , args: ["reason", "changes"] },
  { name: "get_api_info", category: "platform", hint: "read-only", summary: "Dokumentasi REST/GraphQL API spesifik workspace ini beserta base URL, sintaks filter, dan contoh kode Next.js.", args: ["baseUrl?"] },

  // ── Multi-AI Agent Team Orchestration (8 Roles) ──
  { name: "start_agent_team_session", category: "planning", hint: "write", summary: "Inisialisasi sesi Tim 8 AI Agent (PM, Architect, Designer, Content, Backend, Frontend, QA, DevOps) dengan phase gates & handoff tervalidasi.", args: ["goal", "mode?", "executionStyle?", "targetSlug?"] },
  { name: "get_agent_team_status", category: "planning", hint: "read-only", summary: "Inspeksi status sesi Tim 8 AI Agent, role yang siap jalan paralel, jumlah iterasi QA, dan handoff artifact.", args: ["sessionId?"] },
  { name: "claim_agent_task", category: "planning", hint: "write", summary: "Klaim satu role agen (pm, architect, designer, content, backend, frontend, qa, devops) dengan penegakan dependensi DAG & QA Gate.", args: ["role", "sessionId?", "agentId?"] },
  { name: "submit_agent_handoff", category: "planning", hint: "write", summary: "Kirim output handoff terstruktur tervalidasi Zod untuk membuka fase berikutnya atau memicu loop perbaikan QA (maks 3 iterasi).", args: ["role", "handoff", "sessionId?"] },
  { name: "reset_or_abort_agent_team", category: "planning", hint: "write", summary: "Batalkan sesi Tim AI Agent aktif atau ulang dari role tertentu tanpa menghapus pekerjaan fase sebelumnya.", args: ["action", "fromRole?", "sessionId?"] },
  { name: "get_openapi_spec", category: "platform", hint: "read-only", summary: "Generate dokumen OpenAPI 3.0.3 langsung dari skema CMS aktual workspace (sama dengan GET /api/public/{tenant}/openapi.json)." },
  { name: "get_or_create_api_key", category: "platform", hint: "write", summary: "Ambil atau buat sekali API Key utama REST/GraphQL untuk runtime frontend workspace." },
  { name: "check_sdk_availability", category: "platform", hint: "read-only", summary: "Cek langsung ketersediaan paket @sacms/sdk di npm dan hasilkan snippet inisialisasi siap pakai untuk workspace ini." },
]

export const WORKSPACE_MCP_TOOLS: WorkspaceToolDoc[] = RAW_TOOLS.map((tool) => {
  const scope = WORKSPACE_TOOL_SCOPES[tool.name] ?? "read"
  const profiles: WorkspaceMcpProfile[] = ["full"]
  if (isToolInProfile(tool.name, "builder")) profiles.push("builder")
  if (isToolInProfile(tool.name, "content")) profiles.push("content")
  if (isToolInProfile(tool.name, "ops")) profiles.push("ops")
  return {
    ...tool,
    scope,
    profiles,
  }
})

export function buildWorkspaceMcpUrl(origin: string, tenantSlug: string, profile: WorkspaceMcpProfile): string {
  const cleanSlug = tenantSlug.trim().replace(/^\/+|\/+$/g, "") || "my-workspace"
  const base = `${origin}/api/mcp/w/${cleanSlug}`
  return profile === "full" ? base : `${base}?profile=${profile}`
}

export interface PlatformSetupConfig {
  id: string
  name: string
  icon: string
  badge: string
  badgeColor: string
  configPath: string
  transport: string
  language: "json" | "toml" | "bash" | "text"
  steps: string[]
  notes?: string[]
  getConfig: (mcpUrl: string) => string
}

export const MCP_CLIENT_PLATFORMS: PlatformSetupConfig[] = [
  {
    id: "antigravity",
    name: "Antigravity (AGY)",
    icon: "⚡",
    badge: "Google DeepMind",
    badgeColor: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    configPath: ".agents/mcp_config.json",
    transport: "Streamable HTTP",
    language: "json",
    steps: [
      "Buat MCP Token di Dashboard Workspace → Developer → MCP (jangan pakai REST API Key).",
      "Buka atau buat file .agents/mcp_config.json di root proyek Anda.",
      "Tempel konfigurasi JSON di bawah lalu ganti YOUR_MCP_TOKEN dengan token Anda.",
      "Mulai prompt: 'Panggil get_agent_playbook dan start_website_build, lalu bangun website dari skema SaCMS ini.'",
    ],
    getConfig: (url) =>
      JSON.stringify(
        {
          mcpServers: {
            sacms: {
              url,
              headers: {
                Authorization: "Bearer YOUR_MCP_TOKEN",
              },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: "cursor",
    name: "Cursor IDE",
    icon: "🖱️",
    badge: "AI IDE Populer",
    badgeColor: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    configPath: ".cursor/mcp.json",
    transport: "Streamable HTTP",
    language: "json",
    steps: [
      "Buka Cursor Settings → Features → MCP → Add New MCP Server, atau buat file .cursor/mcp.json di root proyek.",
      "Tempel konfigurasi JSON di bawah dan isi YOUR_MCP_TOKEN dari Developer → MCP.",
      "Aktifkan Agent Mode di Composer/Chat — seluruh tool SaCMS pada profile terpilih akan otomatis tersedia.",
    ],
    notes: [
      "Gunakan ?profile=builder agar daftar tool tetap ringkas (52 tool) dan akurasi pemilihan tool lebih tinggi.",
    ],
    getConfig: (url) =>
      JSON.stringify(
        {
          mcpServers: {
            sacms: {
              url,
              headers: {
                Authorization: "Bearer YOUR_MCP_TOKEN",
              },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: "vscode",
    name: "VS Code (Copilot)",
    icon: "🐙",
    badge: "GitHub Copilot",
    badgeColor: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    configPath: ".vscode/mcp.json",
    transport: "Streamable HTTP",
    language: "json",
    steps: [
      "Pastikan VS Code 1.99+ dan ekstensi GitHub Copilot Chat aktif.",
      "Buat file .vscode/mcp.json di root proyek lalu tempel konfigurasi di bawah.",
      "Buka Copilot Chat, pindah ke Agent Mode, lalu klik Start pada server 'sacms'.",
    ],
    notes: [
      "VS Code memakai kunci root 'servers' dengan 'type: \"http\"' (berbeda dari Cursor/Claude yang memakai 'mcpServers').",
    ],
    getConfig: (url) =>
      JSON.stringify(
        {
          servers: {
            sacms: {
              type: "http",
              url,
              headers: {
                Authorization: "Bearer YOUR_MCP_TOKEN",
              },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: "claude",
    name: "Claude (Desktop / Code / Web)",
    icon: "🟠",
    badge: "Native MCP + OAuth",
    badgeColor: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20",
    configPath: "claude_desktop_config.json / Connectors",
    transport: "Streamable HTTP / OAuth 2.1",
    language: "json",
    steps: [
      "Claude Desktop / Claude Code: buka Settings → Developer → Edit Config, lalu tempel blok JSON di bawah.",
      "Claude.ai (Web): buka Settings → Connectors → Add custom connector. Isi URL dengan parameter token (?token=YOUR_MCP_TOKEN) atau biarkan Claude login via OAuth 2.1.",
      "Setelah aktif, tool SaCMS dapat dipanggil langsung di percakapan.",
    ],
    notes: [
      "Untuk Claude.ai Web yang tidak menyediakan kolom custom header, tambahkan '&token=YOUR_MCP_TOKEN' (atau '?token=YOUR_MCP_TOKEN' bila tanpa ?profile) pada Server URL.",
    ],
    getConfig: (url) =>
      JSON.stringify(
        {
          mcpServers: {
            sacms: {
              url,
              headers: {
                Authorization: "Bearer YOUR_MCP_TOKEN",
              },
            },
          },
        },
        null,
        2,
      ),
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    icon: "🟢",
    badge: "Developer Mode / OAuth",
    badgeColor: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    configPath: "Settings → Apps & Connectors",
    transport: "HTTPS + Bearer / OAuth 2.1",
    language: "text",
    steps: [
      "Buka ChatGPT → Settings → Apps & Connectors → Advanced settings, lalu aktifkan Developer mode.",
      "Klik Create, beri nama 'SaCMS Workspace', lalu tempel Server URL di bawah (wajib HTTPS).",
      "Pada Authentication, pilih Token lalu masukkan YOUR_MCP_TOKEN (atau pilih OAuth untuk login langsung akun SaCMS).",
      "Sangat disarankan memakai ?profile=builder atau ?profile=content agar daftar tool tetap ringkas di ChatGPT.",
    ],
    notes: [
      "Jangan menempelkan token di dalam URL untuk ChatGPT — gunakan kolom Authentication terpisah.",
      "ChatGPT tidak bisa menjangkau http://localhost; gunakan domain produksi (https://sacms.cloud) atau tunnel HTTPS.",
    ],
    getConfig: (url) => `Server URL: ${url}\nAuthentication: Bearer Token (atau OAuth 2.1)\nToken: YOUR_MCP_TOKEN`,
  },
  {
    id: "inspector",
    name: "MCP Inspector",
    icon: "🔬",
    badge: "Official Debug UI",
    badgeColor: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
    configPath: "Terminal Command",
    transport: "CLI / Interactive UI",
    language: "bash",
    steps: [
      "Jalankan perintah di bawah pada terminal Anda untuk membuka MCP Inspector.",
      "Masukkan header Authorization: Bearer YOUR_MCP_TOKEN di panel koneksi.",
      "Uji pemanggilan tool, inspeksi input schema, resources, dan prompt secara interaktif.",
    ],
    getConfig: (url) => `bunx @modelcontextprotocol/inspector "${url}"`,
  },
  {
    id: "curl",
    name: "cURL / JSON-RPC",
    icon: "💻",
    badge: "Raw HTTP",
    badgeColor: "bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20",
    configPath: "HTTP POST",
    transport: "JSON-RPC 2.0",
    language: "bash",
    steps: [
      "Kirim HTTP POST JSON-RPC 2.0 ke endpoint Workspace MCP.",
      "Sertakan header Authorization: Bearer YOUR_MCP_TOKEN.",
      "Panggil method 'tools/list' atau 'tools/call' sesuai kebutuhan.",
    ],
    getConfig: (url) =>
      `curl -X POST "${url}" \\\n  -H "Authorization: Bearer YOUR_MCP_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -H "Accept: application/json, text/event-stream" \\\n  -d '{\n    "jsonrpc": "2.0",\n    "id": 1,\n    "method": "tools/call",\n    "params": {\n      "name": "get_project_status",\n      "arguments": {}\n    }\n  }'`,
  },
]

export const WORKSPACE_PROMPT_RECIPES = [
  {
    title: "Bangun Website Baru End-to-End (Sandbox + Audit)",
    category: "Website Build",
    prompt:
      "Panggil `get_agent_playbook`, dan `start_website_build`. Rancang website company profile modern untuk klinik gigi di Jakarta, simpan blueprint dengan `save_build_plan`, siapkan skema & foto nyata via `import_media_from_url`, bangun di Sandbox (`start_preview`), verifikasi dengan `verify_preview_build` + `audit_website_quality` sampai Grade A/B, lalu simpan dan tag rilis `1.0.0`.",
  },
  {
    title: "Revisi Website yang Sudah Live di Sandbox",
    category: "Targeted Revision",
    prompt:
      "Cek `get_project_status` lalu buka Sandbox lewat `start_preview`. Ubah section hero di beranda agar menonjolkan promo konsultasi gratis dan tambahkan komponen FAQ accordion. Pastikan `verify_preview_build` bersih sebelum memanggil `save_preview_changes`.",
  },
  {
    title: "Impor Foto Nyata & Seed Konten Sampel",
    category: "Content & Media",
    prompt:
      "Baca `get_full_schema` dan `list_field_types`. Impor 6 foto produk kopi yang relevan via `import_media_from_url`, lalu panggil `plan_sample_content` dan `seed_sample_content` dengan `mediaIds` tersebut. Verifikasi hasilnya memakai `verify_sample_batch`.",
  },
  {
    title: "Evolusi Skema Produksi Tanpa Breaking Change",
    category: "Safe Migration",
    prompt:
      "Cek skema saat ini via `get_full_schema` dan `list_field_types`. Jalankan `plan_schema_migration` terlebih dahulu untuk menambahkan field `author` (relation ke `authors`) dan `seo` pada koleksi `articles`. Hanya terapkan `update_content_type` jika tidak ada breaking change.",
  },
  {
    title: "Bangun Landing Page dari Single Type Homepage",
    category: "UI / UX Frontend",
    prompt:
      "Panggil `get_single_type` dengan `singleTypeSlug: 'homepage'` dan `singleTypeSlug: 'site-settings'`. Gunakan data judul hero, subjudul, warna brand, dan CTA aktual dari CMS untuk membangun halaman beranda Next.js 16 + shadcn/ui tanpa hardcode teks placeholder.",
  },
  {
    title: "Diagnosis Error Deployment & Runtime 500",
    category: "Ops & Debugging",
    prompt:
      "Panggil `get_deployment_status`, `get_deployment_build_logs`, dan `get_deployment_runtime_logs` untuk mencari penyebab error di halaman `/artikel`. Perbaiki di Sandbox (`start_preview` → `apply_preview_changes` → `verify_preview_build`), lalu simpan revisinya.",
  },
]
