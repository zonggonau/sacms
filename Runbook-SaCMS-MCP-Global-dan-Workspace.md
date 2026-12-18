# Runbook SaCMS MCP Global & Workspace (v2.0)

Inventaris lengkap dan SOP operasional resmi untuk **SaCMS Global MCP (`v2.1.0` — 56 tools)** dan **SaCMS Workspace MCP (`v5.3.0` — 104 tools)**, disinkronkan 100% dengan `docs/mcp/tool-manifest.json`.

> **Catatan Koneksi ChatGPT / Claude.ai vs IDE:**
> - **Gunakan Tool Profile di ChatGPT/Web Chat** untuk menghindari *context bloat* (160 tool sekaligus) dan bentrokan 20 nama tool antar server:
>   - Workspace Builder (rekomendasi ChatGPT): `https://<origin>/api/mcp/w/<slug>?profile=builder`
>   - Workspace Content / Redaksi: `https://<origin>/api/mcp/w/<slug>?profile=content`
>   - Workspace DevOps / Hosting: `https://<origin>/api/mcp/w/<slug>?profile=ops`
>   - Global Builder (rekomendasi ChatGPT): `https://<origin>/api/mcp/global-schema?profile=builder`
>   - Global Catalog / Full (IDE Expert): `https://<origin>/api/mcp/global-schema?profile=catalog` atau tanpa query (`full`)
> - **Scope OAuth vs Token Manual:** Koneksi OAuth (ChatGPT, Claude.ai) memiliki access token 4 jam (otomatis refresh dengan 60 detik grace window untuk panggilan paralel) dan **sengaja tidak diberi scope `env`** demi melindungi secret. Atur env var tambahan di **Infrastructure → Environment** atau gunakan token MCP manual ber-scope `env` di IDE lokal.
> - **Peringatan Keamanan `sync_dev_env`:** Tool `sync_dev_env` mengembalikan live `SACMS_API_KEY` dan secret workspace. **KHUSUS IDE lokal (`.env.local`) — JANGAN pernah dipanggil di ChatGPT/chat web.**
> - **Sinkronisasi Daftar Tool:** Setelah upgrade versi server SaCMS, tekan **Refresh / Reconnect** pada konektor MCP di ChatGPT agar definisi `tools/list` terbaru (56 Global / 104 Workspace) termuat penuh.

---

## Pilih jalur berdasarkan tujuan

| Tujuan | Jalur |
| :--- | :--- |
| Membuat template produk untuk banyak workspace | Global (`?profile=builder`) → starter, `get_design_presets`, schema template, media & demo, Sandbox + `verify_preview_build` + `audit_website_quality`, versi katalog → Workspace → `apply_website_template` (workspace kosong) → rilis |
| Membuat situs khusus satu workspace | Workspace (`?profile=builder`) → `start_website_build` → `get_design_presets` + `save_build_plan` → evolusi skema (`plan_schema_migration`) → `import_media_from_url` + konten → Sandbox + Quality Gate → `tag_system_release` → `run_release_readiness_check` → Admin Deploy Production |
| Revisi situs yang sudah berjalan | Workspace → `get_build_run` / `get_project_status` → `start_preview` → `list_preview_files` / `read_preview_file` → `apply_preview_changes` → `verify_preview_build` + `audit_website_quality` → `save_preview_changes` → `tag_system_release` → Admin Redeploy Production |
| Upgrade sistem / starter antar versi (`v1.0.0` → `v1.1.0`) | Workspace → `list_system_releases` + `check_upstream_updates` + `plan_system_upgrade` (3-way diff) + `plan_schema_migration` → iterasi Sandbox → `diff_website_versions` → `tag_system_release` → `run_release_readiness_check` → Admin Deploy |

---

## Urutan end-to-end

1. **Tentukan target & arah desain.** Catat nama sistem, audiens, rute, model, batas akses (`public` vs `member_authenticated`), dan target rilis. Di Global jalankan `whoami`, `get_website_agent_workflow`, `get_builder_guide`, `get_design_presets`, lalu cek katalog (`list_website_templates`, `list_schema_templates`, `list_global_components`, `list_field_types`). Di Workspace panggil `start_website_build` (simpan `runId`), cek `get_infrastructure_status` + `get_project_status`, pilih palet/font/ritme lewat `get_design_presets`, lalu simpan blueprint + `designSpec` via `save_build_plan`.
2. **Siapkan base Starter / Template (Zone-Based Lock).** Panggil `get_starter_template` (Global atau Workspace) atau `list_catalog_templates` (Workspace). Starter menerapkan **zone-based lock**: *hanya* file bridge & keamanan inti SaCMS (`src/lib/sacms.ts`, `src/lib/sacms/(client|webhook|cache).ts`, `src/lib/sanitize.ts`, `src/app/api/revalidate/route.ts`, `src/instrumentation.ts`, `tsconfig.json`) yang terkunci (`locked`); seluruh UI, layout, header/footer, `globals.css`, `package.json`, dan `next.config.*` bebas dikustomisasi penuh. Untuk proyek Global baru, buat lewat `create_schema_template` (tanpa `schema`) atau `create_website_template` (`starter: true`, tanpa `schema`), lalu verifikasi dengan `get_schema_template({ includeDemoSchema: true })`.
3. **Rancang & validasi kontrak skema.** Selalu baca `list_field_types` sebelum menulis opsi field dan `inspect_member_roles` (Workspace) untuk hak akses Member. Susun Component (rekomendasi cek `list_global_components` dulu) dan target relasi sebelum model yang memakainya. Di Workspace produksi, **WAJIB** jalankan `plan_schema_migration` sebelum mengubah skema aktif agar nol *breaking change*. Di Global untuk template terhubung, uji lewat `update_website_template({ dryRun: true })`; untuk skema mandiri gunakan `update_schema_template` dengan `expectedVersion` (`sourceVersion`).
4. **Impor foto nyata, isi branding & konten.** Impor foto berlisensi langsung dari URL HTTPS publik lewat `import_demo_media_from_url` (Global) atau `import_media_from_url` (Workspace) — aman SSRF, otomatis optimasi WebP, tanpa overhead base64 — atau unggah manual via `upload_demo_media` / `upload_media`. Sinkronkan hex warna preset ke Single Type `site-settings` (`update_demo_single_type_entry` / `update_single_type_content`). **Isi dan terbitkan juga Single Type bawaan `homepage` (Beranda)**: di Global kirim `publish: true`, karena simpan bawaan hanya draft. Beranda yang kosong menahan `create_website_template` dan deploy demo pertama, serta menggagalkan `audit_website_quality`. Single Type baru dibuat hanya jika yang bawaan tidak mencakupnya. Jalankan `plan_*_sample_content` → `seed_*_sample_content(mediaIds: [...])` → `verify_*_sample_batch` agar seluruh field `media`/`mediaMultiple` terisi gambar nyata.
5. **Bangun & audit frontend di Sandbox (Global & Workspace).**
   - Global: `start_website_template_preview` → `list_preview_files` → `read_preview_file` → `run_preview_command({ command: "shadcn_add", args: [...] })` → `apply_preview_changes` (mendukung `deletedFiles` dan otomatis `npm install` + restart server saat `package.json` / `next.config.*` berubah).
   - Workspace: `start_preview` (otomatis bootstrap Next.js 16 + TypeScript + Tailwind v4 + shadcn/ui + OKLCH bila kosong) → `list_preview_files` → `read_preview_file` → `run_preview_command` → `apply_preview_changes`.
   - **Quality Gate Wajib:** Jalankan `verify_preview_build` (TypeScript + HTTP smoke test + inspeksi DOM/visual: stylesheet termuat, `<header>`/`<main>`/`<footer>`, jumlah section, 0 raw HTML leak, 0 placeholder, 0 broken image → harus `visualClean: true`) **DAN** `audit_website_quality` (target **Grade A atau B**, 0 blocker). Cek `get_preview_logs` jika error dan `extend_preview` sebelum `expiresAt`.
   - Simpan dengan `save_preview_changes` (`expectedSourceVersion`). Di Global, publikasi katalog memerlukan approval super admin (`/admin/developer/approvals`, cek via `get_approval_status`).
6. **Serahkan & terapkan template ke Workspace.** Bawa ID/slug template terbit dari Global ke Workspace. Jalankan `get_full_schema` dan `apply_website_template({ templateId, dryRun: true })` terlebih dahulu. **`apply_website_template` HANYA bekerja pada workspace kosong** (selain default `site-settings`); workspace yang sudah memiliki skema/data **ditolak dengan `WORKSPACE_NOT_EMPTY`** sehingga data lama tidak terhapus secara tidak sengaja. Untuk workspace aktif yang sudah berisi data, migrasikan perubahan lewat `plan_schema_migration` + CRUD skema + iterasi Sandbox.
7. **Tandai versi semantik & lolos Release Readiness Gate (Workspace).** Setelah `save_preview_changes`, tandai rilis semantik (`1.0.0`, `1.1.0`, dst.) dengan changelog lewat `tag_system_release`, lalu jalankan `run_release_readiness_check` untuk memverifikasi kontrak skema, kualitas UI/UX, env var `.env.example`, keamanan sanitasi, `site-settings`, dan status plan hosting.
8. **Rilis produksi & staging opsional.** Jalur rilis kanonik: serahkan link **Infrastructure → Hosting** agar administrator mengklik **Deploy Production / Redeploy Production** (agen **tidak boleh** memanggil `promote_deployment`). Tool `deploy_site_version`, `deploy_website_patch`, dan `deploy_to_sacms` menghasilkan **staging candidate** saja — gunakan hanya bila pengguna secara eksplisit meminta build staging. Pantau dengan `get_deployment_status`, `get_deployment_build_logs`, `get_deployment_runtime_logs`, dan verifikasi live lewat `verify_deployment_url`. Atur domain kustom melalui `configure_deployment_domain` jika diminta.
9. **Pelihara, upgrade, dan pulihkan.** Catat `runId`, `sourceRevision`, `batchId`, dan versi rilis. Gunakan `get_project_status` / `get_next_step` untuk melanjutkan sesi. Untuk upgrade versi mendatang, jalankan `list_system_releases`, `diff_website_versions`, `check_upstream_updates`, dan `plan_system_upgrade`. Untuk rollback kode, pilih revisi baik dari `list_website_versions` lalu jalankan `rollback_website` (catatan: rollback sumber tidak mengembalikan skema/isi CMS). Gunakan `clear_*_sample_batch` untuk membersihkan data sampel uji.

---

## Aturan cabang

- `CONFLICT` → baca ulang `sourceVersion` / `expectedRevision` dan rekonsiliasi perubahan.
- `HAS_DEPENDENTS` → cek template/relasi terdampak sebelum konfirmasi perubahan bersama.
- `WORKSPACE_NOT_EMPTY` → jangan memaksa `apply_website_template`; gunakan `plan_schema_migration` + CRUD skema + Sandbox.
- `FORBIDDEN_SCOPE` (terutama `env` pada koneksi OAuth) → arahkan admin mengatur variabel di **Infrastructure → Environment** atau gunakan token manual IDE.
- Approval / operasi asinkron → pantau `get_approval_status` / `get_global_operation_status` / `get_operation_status` sebelum mengulang.
- Preview error / kosong → baca `get_preview_logs` sebelum patch.

---

## Inventaris Lengkap & Urutan Penggunaan (56 Global + 104 Workspace)

### MCP Global (62 Tools)

#### 1. Identitas, panduan, desain, katalog, dan orkestrasi tim agen (17 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `whoami` | Menampilkan identitas token Global aktif, scope (`read`/`demo`/`write`/`delete`/`publish`), versi MCP, profil aktif, dan kedaluwarsa. Panggil saat terjadi `FORBIDDEN_SCOPE`. |
| `start_agent_team_session` | Memulai sesi Tim 8 AI Agent (PM, Architect, Designer, Content, Backend, Frontend, QA, DevOps) dengan phase gates & handoff tervalidasi. |
| `get_agent_team_status` | Memantau status sesi Tim 8 AI Agent, role yang siap berjalan paralel, jumlah iterasi QA, dan handoff artifact. |
| `claim_agent_task` | Mengklaim tugas role tertentu dengan penegakan dependensi DAG dan QA-to-DevOps Gate. |
| `submit_agent_handoff` | Mengirim output handoff tervalidasi Zod untuk membuka fase berikutnya atau memicu loop perbaikan QA (maks 3 iterasi). |
| `reset_or_abort_agent_team` | Membatalkan sesi Tim AI Agent atau mengulang dari role tertentu. |
| `get_website_agent_workflow` | Membaca alur kerja agen website SaCMS Global dari brief, skema demo, desain, frontend, keamanan, hingga verifikasi pratinjau. |
| `begin_website_project` | Entrypoint utama Global MCP: analisis brief, cek template katalog eksisting, rekomendasi preset OKLCH, embedded Agent Skill rules, dan `_workflow` langkah demi langkah. |
| `get_builder_guide` | Panduan teknis penuh kontrak Global MCP: urutan build, zone-based starter lock, dry-run, binary base64 assets, approvals, dan kode error. |
| `list_field_types` | Daftar 36 tipe field SaCMS dengan bentuk `options`/`relationSlug`, `entryValueShape`, opsi yang diabaikan, dan `contentApiContract`. |
| `list_schema_templates` | Daftar seluruh Schema Template di katalog (draf & terbit) tanpa blob skema lengkap. |
| `get_schema_template` | Detail lengkap satu Schema Template beserta skema dan (dengan `includeDemoSchema: true`) skema aktual workspace demo-nya. |
| `list_website_templates` | Daftar seluruh Website Template di katalog (metadata saja) untuk mencegah duplikasi dan memeriksa dependensi Schema Template. |
| `get_website_template` | Detail lengkap satu Website Template beserta file sumber (atau `listPathsOnly` + sha256) dan status demo deployment. |
| `list_global_components` | Daftar Global Component yang dapat dipakai ulang lintas template dan workspace. |
| `get_global_component` | Detail lengkap array `fields` satu Global Component untuk dimasukkan ke Schema Template atau workspace. |

#### 2. Komponen global, templat draf, operasi & approval (8 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `create_global_component` | Membuat Global Component baru (mis. Testimonial, Pricing Tier) yang bisa dipakai ulang setelah dipublikasikan. |
| `update_global_component` | Memperbarui metadata, seluruh array `fields`, atau mengajukan publikasi Global Component. |
| `create_schema_template` | Membuat Schema Template baru sekaligus langsung mem-provision workspace demo internal (kosongkan `schema` untuk memuat starter). |
| `update_schema_template` | Memperbarui metadata, mengganti blob `schema` (dengan `expectedVersion`), atau mengajukan publikasi/`isDefault`. |
| `create_website_template` | Membuat Website Template baru (kode Next.js + aset biner base64 opsional maks 1 MB/file) + skema; wajib uji `dryRun: true` dulu (dan `verifyBuild: true` bila perlu). |
| `update_website_template` | Memperbarui Website Template via patch (`changedFiles`/`deletedFiles`), skema, atau `restoreFromVersion` dengan `expectedVersion`. |
| `get_global_operation_status` | Memantau operasi latar belakang (`background: true` atau `dryRun + verifyBuild: true`) sampai `succeeded`/`failed`. |
| `get_approval_status` | Memeriksa status persetujuan super admin untuk permintaan `published: true`, `isDefault: true`, atau cascade delete. |

#### 3. Media dan konten demo (10 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `import_demo_media_from_url` | Mengunduh foto nyata dari URL HTTPS publik langsung ke Media Library demo (aman SSRF, blokir SVG/HTML, optimasi WebP, deduplikasi SHA-256). |
| `upload_demo_media` | Mengunggah gambar (PNG/JPEG/WebP/GIF, base64 maks 2 MB) ke Media Library demo. |
| `plan_demo_sample_content` | Read-only: merencanakan entri sampel demo sesuai urutan dependensi relasi; kirim `mediaIds` agar field `media`/`mediaMultiple` ikut direncanakan. |
| `seed_demo_sample_content` | Mengisi data sampel demo secara idempoten (default `PUBLISHED`), mendukung `mediaIds` untuk mengisi gambar otomatis. |
| `verify_demo_sample_batch` | Read-only: memverifikasi seluruh entri dari satu batch sampel demo masih ada dan terbit di API demo. |
| `list_demo_sample_batches` | Menampilkan daftar batch sampel yang pernah di-seed di workspace demo. |
| `list_demo_content_entries` | Membaca daftar entri aktual suatu Content Type di workspace demo beserta status dan versi. |
| `get_demo_single_type_entry` | Membaca nilai editor, nilai publik, status terbit, dan versi dari Single Type demo (mis. `site-settings`, `homepage`). |
| `save_demo_content_entry` | Membuat atau mem-patch satu entri Content Type di workspace demo (dukung `expectedVersion` dan `status`). |
| `update_demo_single_type_entry` | Mem-patch nilai Single Type di workspace demo (draf default, atau `publish: true`). |

#### 4. Sandbox, pengujian kualitas, dan riwayat versi (17 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `start_website_template_preview` | Memulai atau melanjutkan Sandbox preview untuk Website Template (direkomendasikan pada profile `builder` agar tidak bentrok dengan Workspace). |
| `start_preview` | Alias `start_website_template_preview` (tersedia di profile `full`). |
| `get_website_template_preview` | Membaca status sesi, `sourceVersion`, `previewUrl`, dan `accessUrl` tanpa menyalakan Sandbox baru. |
| `get_preview_url` | Alias `get_website_template_preview` (tersedia di profile `full`). |
| `list_preview_files` | Mendaftar seluruh file, ukuran byte, di sesi Sandbox aktif. |
| `read_preview_file` | Membaca isi satu file dari revisi Sandbox aktif. |
| `run_preview_command` | Menjalankan perintah allowlist aman di Sandbox: `typecheck`, `lint`, `test`, atau `build`. |
| `apply_preview_changes` | Menulis perubahan file dan menghapus file usang (`deletedFiles`) di Sandbox; otomatis `npm install` + restart Next.js saat `package.json`/`next.config.*` berubah. |
| `get_preview_logs` | Membaca ekor log dev server (compile/runtime error) dan log instalasi dependensi Sandbox. |
| `extend_preview` | Memperpanjang masa aktif Sandbox 30 menit ke depan sebelum `expiresAt`. |
| `capture_preview_screenshot` | Screenshot halaman dari Sandbox aktif (desktop/mobile). Server Global juga bisa `source: "demo"`. |
| `send_preview_request` | Kirim GET/POST atau isi formulir (termasuk Server Action) ke situs di Sandbox, dari dalam Sandbox. Cookie dibawa antar panggilan, redirect dilaporkan. Untuk uji pendaftaran, pengaduan, dan login member. |
| `get_typescript_types` | Tipe TypeScript dan `SaCMSRegistry` dari schema. |
| `get_frontend_scaffold` | Kerangka minimal (`next` dengan `@sacms/sdk/next`, atau `html`). |
| `verify_preview_build` | Menjalankan `tsc --noEmit`, HTTP smoke test rute, dan inspeksi DOM/visual (CSS termuat, landmark, jumlah section, raw HTML leak, placeholder, broken image). |
| `audit_website_quality` | Gerbang kualitas UI/UX & engineering otomatis (Grade A–D, skor 0–100) atas source Sandbox/saved template + branding & cakupan media demo. |
| `save_preview_changes` | Menyimpan revisi Sandbox ke riwayat sumber Website Template dengan `expectedSourceVersion`. |
| `list_template_versions` | Mendaftar riwayat versi Website Template (maks 30 versi) beserta ringkasan diff file & skema. |
| `get_template_version` | Membaca snapshot satu versi katalog (manifest sha256 atau isi file tertentu lewat `paths`). |
| `stop_preview` | Menghentikan Sandbox aktif (`discardChanges: true` jika ada edit belum disimpan). |
| `sync_dev_env` | **SENSITIF (KHUSUS IDE LOKAL):** Mengembalikan live API key workspace demo untuk menulis `.env.local`. Jangan dipanggil di ChatGPT. |

#### 5. Status & hosting demo (4 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `get_project_status` | Laporan progres tiap fase Website Template (`brief` → `schema` → `frontend` → `preview` → `demo_deploy` → `publish`), blocker, dan tool `next`. |
| `get_website_template_demo_status` | Mengecek status build demo terakhir + fresh HTTP check beranda & rute `sitemap.xml` + log build/runtime tanpa memicu redeploy. |
| `redeploy_website_template_demo` | Melakukan deploy ulang demo dari file tersimpan sambil mempertahankan data konten demo. |
| `deploy_to_sacms` | Deploy langsung Website Template ke SaCMS Cloud Hosting (jalur staging/demo langsung bila diminta). |

#### 6. Pembersihan dan penghapusan (5 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `clear_demo_sample_batch` | Menghapus entri yang dibuat oleh satu batch sampel demo (butuh `confirm: true`). |
| `reset_demo_content` | Mengganti seluruh konten demo dengan data sampel template sambil mempertahankan skema & media (butuh `confirmReset: true`). |
| `delete_website_template` | Soft-delete Website Template dari katalog (memerlukan scope `delete`). |
| `delete_schema_template` | Soft-delete Schema Template dari katalog (menolak `HAS_DEPENDENTS` kecuali `confirmCascade: true` + approval). |
| `delete_global_component` | Menghapus permanen Global Component dari katalog (tidak memengaruhi Component yang sudah disalin ke tenant). |

---

### MCP Workspace (110 Tools)

#### 7. Identitas, perencanaan, desain, penemuan sistem, dan tim agen (25 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `begin_website_project` | Entrypoint utama Workspace MCP: inisialisasi build run, ringkasan skema live, rekomendasi preset OKLCH, embedded Agent Skill rules, dan `_workflow` langkah demi langkah. |
| `get_agent_playbook` | Baca PERTAMA kali saat terhubung ke Workspace MCP; berisi alur resmi 5 fase (v5.4) termasuk Quality Gate & Semantic Versioning. |
| `start_agent_team_session` | Memulai sesi Tim 8 AI Agent (PM, Architect, Designer, Content, Backend, Frontend, QA, DevOps) dengan phase gates & handoff tervalidasi. |
| `get_agent_team_status` | Memantau status sesi Tim 8 AI Agent, role yang siap berjalan paralel, jumlah iterasi QA, dan handoff artifact. |
| `claim_agent_task` | Mengklaim tugas role tertentu dengan penegakan dependensi DAG dan QA-to-DevOps Gate. |
| `submit_agent_handoff` | Mengirim output handoff tervalidasi Zod untuk membuka fase berikutnya atau memicu loop perbaikan QA (maks 3 iterasi). |
| `reset_or_abort_agent_team` | Membatalkan sesi Tim AI Agent atau mengulang dari role tertentu. |
| `start_website_build` | Titik masuk wajib untuk permintaan build/revisi website — mencatat `runId` yang dapat dilanjutkan lintas percakapan. |
| `get_build_run` | Membaca status sesi build sebelumnya (`runId`) saat melanjutkan pekerjaan lintas chat. |
| `save_build_plan` | Menyimpan blueprint arsitektur terstruktur (tujuan, sitemap, akses, rencana skema, `designSpec`, integrasi, kriteria penerimaan) ke `runId`. |
| `get_build_plan` | Membaca kembali blueprint arsitektur dan `designSpec` yang tersimpan pada `runId` aktif. |
| `get_project_status` | Laporan status fase proyek workspace (`schema` → `content` → `frontend` → `preview` → `staging` → `promote` → `live`), blocker, dan tool berikutnya. |
| `get_next_step` | Menunjukkan langkah berikutnya dan tautan halaman dashboard workspace yang relevan. |
| `get_infrastructure_status` | Memeriksa kesiapan non-sensitif workspace: mode DB (shared/BYODB), storage (platform/BYOS), hosting plan, domain, env key names, versi MCP, scope izin, starter lock, dan rilis aktif. |
| `list_catalog_templates` | Menjelajahi katalog Website Template terbit langsung dari Workspace MCP sebelum memanggil `apply_website_template`. |
| `inspect_member_roles` | Memeriksa konfigurasi registrasi Member dan matriks RBAC izin baca/tulis Member per Content Type, serta status pengajuan perubahan. |
| `request_member_changes` | Mengajukan perubahan field, peran, peran bawaan, atau izin Member. Baru berlaku setelah admin workspace menyetujuinya di halaman Peran & Perizinan. |
| `get_full_schema` | Mengambil skema lengkap workspace: seluruh Content Type, Single Type, dan Component beserta field-nya. |
| `list_field_types` | Daftar 36 tipe field SaCMS lengkap dengan `options`, `relationSlug`, dan `entryValueShape`. |
| `get_api_info` | Dokumentasi REST/GraphQL API workspace dengan base URL otomatis, sintaks filter/populate, dan contoh kode Next.js. |
| `inspect_api_capabilities` | Mengecek izin token aktif (`read`, `write`, `delete`, `schema`, `webhooks`, `env`) untuk menentukan fitur yang bisa dijalankan. |
| `get_openapi_spec` | Menghasilkan dokumen OpenAPI 3.0 langsung dari skema aktual workspace. |
| `check_sdk_availability` | Mengecek publikasi paket `@sacms/sdk` secara live dan memberi snippet inisialisasi siap pakai. |
| `get_or_create_api_key` | Mengambil atau membuat sekali API key REST/GraphQL workspace (memerlukan scope `env` — tidak tersedia pada OAuth). |
| `get_operation_status` | Memantau operasi latar belakang (`apply_website_template` / deploy) di workspace aktif. |

#### 8. Pasang templat, keselamatan migrasi & susun skema lokal (22 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `apply_website_template` | Menerapkan Website Template terbit ke workspace **kosong** (menolak `WORKSPACE_NOT_EMPTY` jika sudah ada skema selain `site-settings`); wajib jalankan `dryRun: true` dulu. |
| `plan_schema_migration` | Dry-run evolusi skema sebelum mutasi produksi: mendeteksi *breaking change* (hapus field, ubah tipe, relasi putus, drift kontrak frontend). |
| `list_global_components` | Daftar Global Component terbit dari katalog platform untuk diadaptasi ke workspace. |
| `get_global_component` | Mengambil definisi `fields` satu Global Component siap diteruskan ke `create_component`. |
| `list_components` | Daftar seluruh Component di workspace ini. |
| `get_component` | Detail field dan metadata satu Component. |
| `create_component` | Membuat Component baru yang dapat disematkan di Content Type atau Single Type. |
| `update_component` | Memperbarui nama, kategori, deskripsi, atau field Component. |
| `list_content_type_groups` | Daftar folder/grup sidebar Content Type (pohon bertingkat hingga 3 level). |
| `create_content_type_group` | Membuat folder/grup sidebar Content Type baru. |
| `rename_content_type_group` | Mengganti nama folder/grup Content Type. |
| `reorder_content_type_groups` | Mengatur urutan seluruh grup bersaudara (wajib kirim semua ID saudara). |
| `reparent_content_type_group` | Memindahkan grup ke induk lain atau ke tingkat atas (maks 3 level). |
| `list_content_types` | Daftar seluruh Content Type beserta skema field dan jumlah entri. |
| `get_content_type` | Detail lengkap skema field dan metadata satu Content Type. |
| `create_content_type` | Membuat koleksi Content Type baru beserta field-nya. |
| `update_content_type` | Memperbarui nama, deskripsi, atau field Content Type (jalankan `plan_schema_migration` dulu di produksi). |
| `assign_content_type_to_group` | Menempatkan atau memindahkan Content Type ke dalam grup sidebar (atau `null` untuk melepas). |
| `list_single_types` | Daftar seluruh Single Type (mis. `site-settings`, `homepage`, `about`). |
| `get_single_type` | Membaca definisi field dan data tersimpan dari satu Single Type. |
| `create_single_type` | Membuat Single Type baru beserta field dan data awal opsional. |
| `update_single_type` | Memperbarui metadata atau skema field Single Type. |

#### 9. Konten, media library, data uji, dan integrasi (21 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `list_media` | Mendaftar aset gambar/dokumen di Media Library workspace dengan filter pencarian & prefix MIME. |
| `import_media_from_url` | Mengunduh foto nyata berlisensi dari URL HTTPS publik ke storage workspace (aman SSRF, blokir SVG/HTML, optimasi WebP) — ideal untuk ChatGPT & IDE. |
| `upload_media` | Mengunggah file base64 (maks 5 MB) ke storage workspace (mendukung R2/MinIO/BYOS) dan mencatatnya di Media Library. |
| `query_content` | Membaca entri terbit/draf suatu Content Type dengan paginasi, pencarian, dan pengurutan. |
| `get_content_entry` | Membaca detail satu entri konten berdasarkan ID. |
| `create_content_entry` | Membuat entri konten baru sesuai bentuk `entryValueShape` dari `list_field_types`. |
| `update_content_entry` | Memperbarui data atau status satu entri konten. |
| `update_single_type_content` | Menyimpan atau memperbarui isi Single Type (mis. branding `site-settings` atau konten `homepage`). |
| `get_content_preview_url` | Membuka tampilan pratinjau field CMS tersimpan (termasuk draf) di dashboard workspace. |
| `plan_sample_content` | Read-only: merencanakan batch data sampel sesuai urutan relasi; kirim `mediaIds` agar field `media`/`mediaMultiple` ikut diisi. |
| `seed_sample_content` | Mengisi data sampel sesuai skema workspace secara idempoten; mendukung `mediaIds` untuk melampirkan gambar nyata. |
| `verify_sample_batch` | Read-only: memeriksa entri dari batch sampel masih ada dan tampil di Public API jika `PUBLISHED`. |
| `list_sample_batches` | Mendaftar riwayat batch sampel yang pernah dibuat di workspace. |
| `list_deployment_env` | Mendaftar **nama key** environment variable (sistem & kustom) yang sudah terkonfigurasi tanpa membocorkan nilainya. |
| `add_deployment_env` | Menambah/memperbarui environment variable proyek hosting workspace (butuh scope `env` + plan berbayar). |
| `call_external_api` | Memanggil API pihak ketiga dengan substitusi secret `{{ENV_KEY}}` di server (butuh scope `env`). |
| `list_webhooks` | Daftar seluruh webhook workspace beserta event dan statusnya. |
| `get_webhook` | Detail satu webhook (secret selalu disensor). |
| `create_webhook` | Mendaftarkan endpoint webhook baru untuk event CMS (`content.*`, `media.uploaded`). |
| `update_webhook` | Memperbarui URL, event, atau status aktif webhook. |
| `test_webhook` | Mengirim payload uji ke endpoint webhook untuk memverifikasi konektivitas. |

#### 10. Sandbox preview, quality gate & riwayat sumber (15 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `get_site_source` | Membaca snapshot source tersimpan terbaru atau versi tertentu milik workspace. |
| `start_preview` | Memulai/melanjutkan Sandbox live preview (otomatis bootstrap Next.js 16 + Tailwind v4 + shadcn/ui + OKLCH jika kosong). |
| `get_preview_url` | Membaca status sesi, `sourceVersion`, `previewUrl`, dan `accessUrl` tanpa menyalakan Sandbox baru. |
| `list_preview_files` | Mendaftar seluruh file, ukuran byte, di sesi Sandbox aktif. |
| `read_preview_file` | Membaca isi satu file dari revisi Sandbox aktif. |
| `run_preview_command` | Menjalankan perintah allowlist aman di Sandbox: `typecheck`, `lint`, `test`, atau `build`. |
| `apply_preview_changes` | Menulis patch file & menghapus file usang (`deletedFiles`) di Sandbox; otomatis `npm install` + restart server bila `package.json`/`next.config.*` berubah. |
| `get_preview_logs` | Membaca ekor log dev server dan instalasi dependensi Sandbox. |
| `extend_preview` | Memperpanjang sesi Sandbox 30 menit ke depan sebelum `expiresAt`. |
| `capture_preview_screenshot` | Screenshot halaman dari Sandbox aktif (desktop/mobile). Server Global juga bisa `source: "demo"`. |
| `send_preview_request` | Kirim GET/POST atau isi formulir (termasuk Server Action) ke situs di Sandbox, dari dalam Sandbox. Cookie dibawa antar panggilan, redirect dilaporkan. Untuk uji pendaftaran, pengaduan, dan login member. |
| `get_typescript_types` | Tipe TypeScript dan `SaCMSRegistry` dari schema. |
| `get_frontend_scaffold` | Kerangka minimal (`next` dengan `@sacms/sdk/next`, atau `html`). |
| `verify_preview_build` | Menjalankan `tsc --noEmit`, HTTP smoke test rute, dan inspeksi DOM/visual runtime (`visualClean`, `visualIssues`, broken images, raw HTML leak). |
| `audit_website_quality` | Gerbang kualitas UI/UX & engineering otomatis (Grade A–D, skor 0–100) atas Sandbox/saved source + `site-settings` & cakupan media. |
| `save_preview_changes` | Menyimpan revisi Sandbox ke riwayat sumber workspace (`expectedSourceVersion`). |
| `list_website_versions` | Mendaftar riwayat snapshot sumber tersimpan di workspace, terbaru lebih dulu. |
| `stop_preview` | Menghentikan Sandbox aktif (`discardChanges: true` jika membuang edit belum disimpan). |
| `sync_dev_env` | **SENSITIF (KHUSUS IDE LOKAL, scope `env`):** Mengembalikan live API key & custom secrets untuk `.env.local`. Jangan dipanggil di ChatGPT. |

#### 11. Readiness, semantic versioning, upgrade, staging & diagnostik (18 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `tag_system_release` | Menandai snapshot tersimpan dengan versi semantik (`1.0.0`, `1.1.0`, `2.0.0`) beserta catatan changelog. |
| `list_system_releases` | Mendaftar riwayat rilis semantik workspace beserta `sourceRevision`, changelog, dan waktu rilis. |
| `diff_website_versions` | Membandingkan diff file tingkat baris/ringkasan antar dua revisi/versi sumber workspace. |
| `check_upstream_updates` | Mengecek apakah Starter resmi SaCMS memiliki commit baru di upstream dibandingkan baseline workspace. |
| `run_release_readiness_check` | Gerbang kelayakan pra-produksi lengkap: kontrak skema, kualitas UI/UX, env `.env.example`, scan keamanan, branding `site-settings`, dan plan hosting. |
| `deploy_site_version` | Opsional staging: men-deploy `sourceVersion` tersimpan tertentu ke staging candidate. |
| `deploy_website_patch` | Opsional staging: membuat staging candidate dengan mem-patch `sourceRevision` tersimpan. |
| `deploy_to_sacms` | Opsional staging one-shot: men-deploy bundel sumber ke staging (bukan jalur rilis utama). |
| `get_deployment_status` | Mengecek progres build dan status `READY`/`ERROR` suatu deployment SaCMS Cloud Hosting. |
| `get_deployment_source` | Membaca kembali file aktual dari deployment aktif (untuk revisi terarah jika belum ada snapshot lokal). |
| `get_deployment_build_logs` | Membaca log build saat `get_deployment_status` melaporkan kegagalan kompilasi/dependensi. |
| `get_deployment_runtime_logs` | Membaca log runtime (HTTP 500/error request) dari deployment yang sudah berjalan. |
| `verify_deployment_url` | Memverifikasi HTTP live pada URL deployment agar dipastikan terbuka dan merender konten nyata. |
| `promote_deployment` | **JANGAN dipanggil agen** — rilis produksi dilakukan administrator melalui **Infrastructure → Hosting → Deploy Production**. |
| `configure_deployment_domain` | Menautkan dan memverifikasi apex domain atau subdomain kustom beserta diagnostik DNS. |
| `make_deployment_public` | Menonaktifkan proteksi login pada URL preview/deployment proyek (hanya bila diminta eksplisit). |
| `rollback_website` | Men-deploy ulang file persis dari `sourceRevision` terdahulu yang diketahui stabil (tidak mengembalikan skema/data CMS). |

#### 12. Pembersihan dan penghapusan (8 tools)

| Tool | Kegunaan dan kondisi |
| :--- | :--- |
| `clear_sample_batch` | Menghapus entri yang dibuat oleh satu batch sampel workspace (`confirm: true`). |
| `delete_media` | Menghapus permanen satu aset media dari storage bucket dan database Media Library (scope `delete`). |
| `delete_webhook` | Menghapus permanen konfigurasi webhook dan riwayat log-nya (scope `delete`). |
| `delete_content_entry` | Menghapus satu entri konten berdasarkan ID (scope `delete`). |
| `delete_single_type` | Menghapus permanen Single Type, field skema, dan data kontennya (scope `delete`). |
| `delete_content_type` | Menghapus permanen Content Type, field skema, dan seluruh entrinya (scope `delete`). |
| `delete_component` | Menghapus permanen Component dan field skemanya (scope `delete`). |
| `delete_content_type_group` | Menghapus permanen grup dan subgrupnya (Content Type di dalamnya tetap aman dan menjadi tidak terkelompok). |
