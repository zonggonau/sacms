# Manual migrations

`prisma db push` in the deploy pipeline runs **without** `--accept-data-loss`.
That means any destructive schema change (dropping a table or column, narrowing a
type) makes the push abort and fails the deploy on purpose — nobody's data gets
dropped by an unattended pipeline.

When a destructive change really is intended, land the SQL here as a numbered,
idempotent file. The deploy applies every `*.sql` in this directory (sorted)
*before* `prisma db push`, so by the time the push runs the schema already
matches and it has nothing destructive left to do.

## Rules for files here

- **Idempotent.** Use `DROP TABLE IF EXISTS`, `ALTER TABLE ... DROP COLUMN IF
  EXISTS`, `... ADD COLUMN IF NOT EXISTS`. The pipeline re-runs every file on
  every deploy.
- **Numbered prefix** for ordering: `0001_drop_tenant_roles.sql`.
- **One concern per file**, with a comment explaining why it's safe.
- Once applied in production, keep the file (it stays idempotent) — don't delete
  it, or a fresh environment would miss the step.

## Applied

| File | What | Why safe |
|------|------|----------|
| `0001_drop_tenant_roles.sql` | `DROP TABLE tenant_roles` | The `TenantRole` model + all `roles/*` / `system-roles/*` routes and `actions/roles.ts` were deleted in the RBAC consolidation (commit `18c3696`). Zero runtime readers; the table only ever held seed data. |
| `0002_drop_user_vps_services.sql` | `DROP TABLE user_vps_services` | The bring-your-own-VPS feature (Contabo provisioning, VPS catalog/ordering, Cloud Server page, Infrastructure tab VPS lifecycle UI) was removed entirely — every workspace now uses SaCMS's own managed infrastructure (ManagedInfraService/BYODB + StorageAddon) instead. Zero runtime readers left after the code removal. |
| `0003_drop_site_builder_tables.sql` | `DROP TABLE sites, site_files, site_versions, site_deployments, site_conversations, site_messages` | Abandoned multi-file "AI Website Builder" pipeline (chat-driven, real Vercel deploy) that no UI ever called — superseded by the single-file `TenantStaticSite` pipeline (Developer Portal > AI Website Builder, served at `/site/[tenant]`). Zero runtime readers left after the code removal. |
| `0004_drop_static_site_tables.sql` | `DROP TABLE tenant_static_sites, tenant_static_site_versions` | The single-file AI Website Builder itself was then removed too — SaCMS no longer offers an in-dashboard AI website generator; frontend development is done in an IDE connected via MCP instead. Zero runtime readers left after the code removal. |
| `0005_drop_tenant_schema_finalized_at.sql` | `ALTER TABLE tenants DROP COLUMN schemaFinalizedAt` | The CMS schema finalization gate (draft/final toggle blocking schema edits and requiring final before AI Site would generate) was removed entirely — it made AI Site's results worse, not safer. Zero runtime readers left after the code removal (`src/lib/schema-lock.ts` and friends deleted). |
| `0006_drop_ai_site_tables.sql` | `DROP TABLE ai_site_chat_messages, ai_site_chats, ai_site_files, ai_site_projects` | The AI Site feature itself (in-dashboard chat-driven website builder, `/developer/aisite`) was removed too, for the same reason `0004` gave the first time: frontend development happens in an IDE or an external AI agent connected via MCP/REST, not an in-dashboard generator. The MCP servers, OpenAPI spec, AI Schema Generator, and deploy infrastructure all stay — only the chat builder and its storage are gone. Zero runtime readers left after the code removal. |
| `0007_drop_owner_api_tokens.sql` | `DROP TABLE owner_api_tokens` | The account-level "Owner MCP Server" (`/dashboard/mcp`) was removed — reverted to the original model where every owner connects MCP per-workspace from that workspace's own Developer > MCP page. Zero runtime readers left after the code removal. |
| `0008_drop_vps_and_managed_infra_tables.sql` | `DROP TABLE vps_instances, vps_offerings, managed_infra_payments, managed_infra_services` | The VPS-selling feature (Biznet Gio NEO Lite) and every form of BYODB/BYOS (self-service connect forms + the paid "Database & Storage Sendiri" IT-assisted product) were removed — every tenant now uses SaCMS's own shared database/storage, except Enterprise accounts, which keep the pre-existing auto-provisioned dedicated database (untouched). Zero runtime readers left after the code removal. |
| `0009_merge_karyawan_into_employee.sql` | `UPDATE "users" SET role='employee' WHERE role='karyawan'` | Not a destructive schema change (no table/column dropped) — landed here anyway purely to reuse this directory's "runs once per environment, before the app's first request" guarantee. Part of the platform-role RBAC redesign that also retired the `admin` role and added `finance` (Bendahara); see `src/lib/platform-roles.ts`. |
| `0010_add_mcp_build_run_idempotency_key.sql` | `ALTER TABLE mcp_build_runs ADD COLUMN idempotencyKey` + its unique index on `(tenantId, idempotencyKey)` | Not destructive on its own (an added nullable column), but Prisma's diff flags ANY new unique constraint as possible data loss regardless — landed here so `prisma db push` sees the column/index already in place and has nothing left to warn about. Backs `deploy_to_sacms`/`deploy_website_patch`'s new idempotency-key support (chatgpt2.md). |
| `0011_add_website_template_idempotency_key.sql` | `ALTER TABLE website_templates ADD COLUMN idempotencyKey` + its unique index | Same reasoning as 0010 — an added nullable column, but Prisma's diff flags the new unique constraint regardless. Backs the SaCMS Global MCP server's `create_website_template` idempotency-key support (chatgpt7.md). |
| `0016_add_proposal_letter.sql` | `ALTER TABLE proposals ADD COLUMN offer, letterNumber, issuedAt, revision` + a unique index on `letterNumber` | Same reasoning as 0010: only added columns, but Prisma flags the new unique constraint regardless. Existing offers start with a NULL number. Backs the formal offer letters in `/admin/proposals`. |
