-- Formal offer letter: contents of the offer, a permanent letter number, the
-- date it was issued (null = still editable) and how often it was revised.
ALTER TABLE "proposals" ADD COLUMN "offer" JSONB;
ALTER TABLE "proposals" ADD COLUMN "letterNumber" TEXT;
ALTER TABLE "proposals" ADD COLUMN "issuedAt" TIMESTAMP(3);
ALTER TABLE "proposals" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX "proposals_letterNumber_key" ON "proposals"("letterNumber");
