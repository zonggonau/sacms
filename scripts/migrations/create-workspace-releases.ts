import { db } from "@/lib/database"

async function main() {
  await db.$executeRawUnsafe(`
    ALTER TABLE "mcp_build_runs"
    ADD COLUMN IF NOT EXISTS "plan" JSONB;
  `)

  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "workspace_releases" (
      "id" TEXT NOT NULL,
      "tenantId" TEXT NOT NULL,
      "version" TEXT NOT NULL,
      "title" TEXT NOT NULL,
      "releaseNotes" TEXT NOT NULL,
      "sourceRevisionId" TEXT NOT NULL,
      "schemaSnapshot" JSONB NOT NULL,
      "starterRepo" TEXT,
      "starterCommit" TEXT,
      "sourceTemplateId" TEXT,
      "sourceTemplateVersion" INTEGER,
      "status" TEXT NOT NULL DEFAULT 'draft',
      "deployedAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

      CONSTRAINT "workspace_releases_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "workspace_releases_tenantId_version_key" UNIQUE ("tenantId", "version"),
      CONSTRAINT "workspace_releases_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );
  `)

  await db.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "workspace_releases_tenantId_createdAt_idx"
    ON "workspace_releases"("tenantId", "createdAt");
  `)

  console.log("Successfully applied WorkspaceRelease table and McpBuildRun.plan column.")
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => process.exit(0))
