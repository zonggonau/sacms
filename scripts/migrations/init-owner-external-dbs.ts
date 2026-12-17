import { db } from "@/lib/database"
import { decryptValueIfNeeded, encryptValue } from "@/lib/ssh-crypto"
import { initializeExternalDatabase } from "@/lib/enterprise-db"

async function main() {
  const users = await db.user.findMany({
    where: { masterDatabaseUrl: { not: null } },
    select: { id: true, email: true, masterDatabaseUrl: true, masterStorageConfig: true },
  })

  if (users.length === 0) {
    console.log("No users with masterDatabaseUrl found.")
    return
  }

  for (const user of users) {
    if (!user.masterDatabaseUrl) continue
    const plainDbUrl = decryptValueIfNeeded(user.masterDatabaseUrl)
    console.log(`[Init] Initializing external database for user ${user.email} (${user.id})...`)
    const res = await initializeExternalDatabase(plainDbUrl, user.id)
    console.log(`[Init] Done: ${res.message}`)

    // Also upgrade legacy plaintext credentials at rest to enc:v1:
    const updateData: { masterDatabaseUrl?: string; masterStorageConfig?: any } = {}
    if (!user.masterDatabaseUrl.startsWith("enc:v1:")) {
      updateData.masterDatabaseUrl = encryptValue(plainDbUrl)
    }
    const sc = user.masterStorageConfig as Record<string, string> | null
    if (sc?.secretKey && !sc.secretKey.startsWith("enc:v1:")) {
      updateData.masterStorageConfig = { ...sc, secretKey: encryptValue(sc.secretKey) }
    }
    if (Object.keys(updateData).length > 0) {
      await db.user.update({ where: { id: user.id }, data: updateData })
      console.log(`[Init] Encrypted stored credentials for ${user.email}.`)
    }
  }
}

main()
  .catch((err) => {
    console.error("[Init] Failed:", err)
    process.exit(1)
  })
  .finally(() => process.exit(0))
