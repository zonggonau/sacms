---
name: sacms-global-website
description: Rencanakan dan bangun Website Template melalui SaCMS Global MCP, dari analisis brief dan workspace demo hingga skema CMS, frontend Next.js TypeScript dengan shadcn/ui, pemeriksaan keamanan, dan verifikasi deploy demo.
---

# SaCMS Global Website Agent (Thin Trigger)

Server **SaCMS Global MCP** (`/api/mcp/global-schema?profile=builder`) adalah *Single Source of Truth* untuk alur kerja, kontrak tool, dan aturan kualitas Website Template agar perilaku agen identik di **Claude, ChatGPT, Antigravity, dan VS Code**.

## Langkah Eksekusi Wajib

1. **Panggil `begin_website_project` terlebih dahulu** dengan `brief` dari user (dan `templateName` / `category` / `mode` bila tersedia).
   - Tool ini otomatis memeriksa katalog template eksisting, merekomendasikan preset OKLCH Light/Dark, menyertakan aturan skill inti (`embeddedSkillRules`), dan mengembalikan langkah berikutnya di `workflow.nextRequiredTools`.
2. **Ikuti setiap `_workflow.nextRequiredTools` secara berurutan** dari setiap respons tool MCP:
   - Analisa skema aktual (`get_schema_template(includeDemoSchema: true)` + `list_field_types`).
   - Impor foto nyata (`import_demo_media_from_url`) dan isi data demo + `site-settings` (`seed_demo_sample_content(mediaIds: [...])`).
   - Ambil `get_starter_template` dan bangun frontend **Next.js 16 + TypeScript + Tailwind v4 + shadcn/ui** di Sandbox (`start_website_template_preview` → `list_preview_files` → `run_preview_command(shadcn_add)` → `apply_preview_changes`).
   - Lulus `verify_preview_build` (`visualClean: true`) dan `audit_website_quality` (target Grade A/B) sebelum `save_preview_changes`.
3. Untuk referensi lengkap, baca [sacms-global-website-workflow.md](../../../src/lib/infrastructure/sacms-global-website-workflow.md) atau panggil `get_website_agent_workflow` / `get_builder_guide`.
