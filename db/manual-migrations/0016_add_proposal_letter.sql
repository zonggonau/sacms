-- Formal offer letter: contents of the offer, a permanent letter number, the
-- date it was issued and how often it was revised.
--
-- Landed here ahead of `prisma db push` because Prisma flags any new unique
-- constraint as possible data loss and the deploy pipeline deliberately runs
-- without `--accept-data-loss`. Safe: only new columns are added, and every
-- existing offer starts with letterNumber = NULL, which a unique index allows.
ALTER TABLE "proposals"
  ADD COLUMN IF NOT EXISTS "offer" JSONB,
  ADD COLUMN IF NOT EXISTS "letterNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "issuedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS "proposals_letterNumber_key" ON "proposals" ("letterNumber");
