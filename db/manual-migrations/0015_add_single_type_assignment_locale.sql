-- TenantSingleTypeAssignment.locale (multi-locale Single Types) + compound
-- unique index on (tenantId, singleTypeId, locale).
--
-- Landed here ahead of `prisma db push` because Prisma flags any new unique
-- constraint as possible data loss and the deploy pipeline deliberately runs
-- `prisma db push` without `--accept-data-loss`. Safe: existing rows were
-- already unique on (tenantId, singleTypeId), so adding `locale` with
-- DEFAULT 'id' preserves uniqueness across all existing rows with zero loss.
ALTER TABLE "tenant_single_type_assignments"
  ADD COLUMN IF NOT EXISTS "locale" TEXT NOT NULL DEFAULT 'id';

ALTER TABLE "tenant_single_type_assignments"
  DROP CONSTRAINT IF EXISTS "tenant_single_type_assignments_tenantId_singleTypeId_key";

DROP INDEX IF EXISTS "tenant_single_type_assignments_tenantId_singleTypeId_key";

CREATE UNIQUE INDEX IF NOT EXISTS "tenant_single_type_assignments_tenantId_singleTypeId_locale_key"
  ON "tenant_single_type_assignments" ("tenantId", "singleTypeId", "locale");

CREATE INDEX IF NOT EXISTS "tenant_single_type_assignments_tenantId_singleTypeId_idx"
  ON "tenant_single_type_assignments" ("tenantId", "singleTypeId");
