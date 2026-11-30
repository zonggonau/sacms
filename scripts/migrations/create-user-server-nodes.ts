import { db } from "@/lib/database"

async function main() {
  await db.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "user_server_nodes" (
      "id" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "host" TEXT NOT NULL,
      "sshPort" INTEGER NOT NULL DEFAULT 22,
      "sshUser" TEXT NOT NULL DEFAULT 'root',
      "authMethod" TEXT NOT NULL DEFAULT 'PASSWORD',
      "encryptedSecret" TEXT,
      "status" TEXT NOT NULL DEFAULT 'CONNECTED',
      "osInfo" TEXT,
      "cpuCores" INTEGER,
      "ramTotalMb" INTEGER,
      "diskTotalGb" INTEGER,
      "dbPort" INTEGER NOT NULL DEFAULT 5432,
      "storagePort" INTEGER NOT NULL DEFAULT 9000,
      "storageConsole" INTEGER NOT NULL DEFAULT 9001,
      "lastProvisionAt" TIMESTAMP(3),
      "provisionLogs" TEXT,
      "errorMessage" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

      CONSTRAINT "user_server_nodes_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "user_server_nodes_userId_key" UNIQUE ("userId"),
      CONSTRAINT "user_server_nodes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );
  `)
  console.log("Successfully created or verified user_server_nodes table.")
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => process.exit(0))
