---
name: sacms-workspace-website
description: Bangun, desain ulang, atau upgrade website pelanggan melalui SaCMS Workspace MCP (/api/mcp/w/<tenant>?profile=builder) mengikuti server-driven workflow dari analisa brief & skema hingga Next.js starter, Sandbox QA, dan rilis versi.
---

# SaCMS Workspace Website Agent (Thin Trigger)

Server **SaCMS Workspace MCP** (`/api/mcp/w/<tenant>?profile=builder`) adalah *Single Source of Truth* untuk alur kerja, kontrak skema, dan aturan kualitas website pelanggan agar perilaku agen identik di **Claude, ChatGPT, Antigravity, dan VS Code**.

## Langkah Eksekusi Wajib

1. **Panggil `begin_website_project` terlebih dahulu** dengan `brief` dari user (serta `intent: "create" | "update"` dan `industryHint` bila relevan).
   - Tool ini otomatis mendaftarkan build run, merangkum skema live workspace, merekomendasikan preset OKLCH Light/Dark, menyertakan `embeddedSkillRules`, dan mengembalikan `workflow.nextRequiredTools`.
2. **Ikuti setiap `_workflow.nextRequiredTools` secara berurutan:**
   - Inspeksi skema aktual (`get_full_schema` + `list_field_types`), simpan blueprint via `save_build_plan`, dan validasi perubahan lewat `plan_schema_migration`.
   - Impor foto nyata (`import_media_from_url`), sinkronkan `site-settings`, dan isi konten realistis (`seed_sample_content(mediaIds: [...])`).
   - Ambil `get_starter_template`, bangun UI **Next.js 16 + TypeScript + Tailwind v4 + shadcn/ui** di Sandbox (`start_preview` → `list_preview_files` → `run_preview_command(shadcn_add)` → `apply_preview_changes`).
   - WAJIB lulus `verify_preview_build` (`visualClean: true`) dan `audit_website_quality` (target Grade A/B) sebelum `save_preview_changes`, `tag_system_release`, dan `run_release_readiness_check`.
3. Jangan pernah memanggil `promote_deployment` sendiri — serahkan tautan **Infrastructure → Hosting** kepada administrator workspace untuk rilis production.
