import { exec, execFile } from "child_process"
import { promisify } from "util"
import { db, PrismaClient } from "./database"

const execAsync = promisify(exec)
const execFileAsync = promisify(execFile)

/**
 * Strict validation for database names.
 * Only lowercase alphanumeric and underscore allowed. Max 63 chars (PostgreSQL limit).
 */
const DB_NAME_REGEX = /^[a-z0-9_]{1,63}$/
const MANAGED_DB_PREFIX_REGEX = /^sacms_(?:tenant|acct)_[a-z0-9_]{1,50}$/
const PRISMA_PUSH_TIMEOUT_MS = 120_000

function buildSiblingDbUrl(masterUrl: string, dbName: string): string {
  const parsed = new URL(masterUrl)
  parsed.pathname = `/${dbName}`
  return parsed.toString()
}

function sanitizeDbName(slug: string, prefix: string = "tenant"): string {
  const dbName = `sacms_${prefix}_${slug.replace(/[^a-z0-9]/gi, "_").toLowerCase()}`
  if (!DB_NAME_REGEX.test(dbName)) {
    throw new Error(`Invalid database name derived from slug: "${slug}". Only lowercase alphanumeric and underscores are allowed.`)
  }
  return dbName
}

/**
 * Enterprise Database Provisioning Utility.
 *
 * `prefix` distinguishes a per-tenant database (default, "tenant" —
 * historical per-workspace provisioning, now unused but kept for any
 * existing databaseUrl already pointing at one) from an account-level
 * database shared by every workspace an Enterprise License holder owns
 * ("acct", seeded with the owner's user id — see
 * POST /api/user/license/activate, which is the only current caller of
 * that form).
 */
export async function provisionEnterpriseDb(nameSeed: string, prefix: string = "tenant") {
  // 1. Prepare Database Name and URL (validated)
  const dbName = sanitizeDbName(nameSeed, prefix)
  
  // Preserve query params (e.g. ?sslmode=require) from master DATABASE_URL
  const masterUrl = process.env.DATABASE_URL
  if (!masterUrl) throw new Error("DATABASE_URL not found in environment")

  const newDbUrl = buildSiblingDbUrl(masterUrl, dbName)

  try {
    console.log(`[Enterprise] Creating database: ${dbName}...`)
    
    // 2. Create the physical database
    // Note: CREATE DATABASE cannot run in a transaction.
    // dbName is pre-validated against DB_NAME_REGEX so interpolation is safe here.
    // PostgreSQL does not support parameterized DDL (CREATE DATABASE $1 is invalid).
    await db.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`)
    console.log(`  ✅ Database ${dbName} created.`)

    // 3. Push the schema to the new database
    console.log(`  🚀 Pushing schema to ${dbName}...`)
    
    // Setting DATABASE_URL and DIRECT_URL specifically for this command so Prisma doesn't fallback to master DB
    const envWithNewDb = { ...process.env, DATABASE_URL: newDbUrl, DIRECT_URL: newDbUrl }
    
    const { stdout, stderr } = await execAsync("bunx prisma db push --accept-data-loss --skip-generate", {
      env: envWithNewDb,
      timeout: PRISMA_PUSH_TIMEOUT_MS,
    })
    
    if (stderr && !stderr.includes("Your database is now in sync")) {
      console.warn(`[Enterprise Schema Warning] ${stderr}`)
    }
    
    console.log(`  ✅ Schema initialized for ${dbName}.`)
    
    return newDbUrl
  } catch (error: any) {
    console.error(`[Enterprise Provisioning Error]`, error)
    
    // Cleanup: try to drop if partially created (optional, be careful)
    throw error
  }
}

/**
 * Drop a dedicated tenant database
 */
export async function dropEnterpriseDb(databaseUrl: string) {
  try {
    const parsedTarget = new URL(databaseUrl)
    const dbName = parsedTarget.pathname.replace(/^\/+/, "")
    if (!dbName || !DB_NAME_REGEX.test(dbName) || !MANAGED_DB_PREFIX_REGEX.test(dbName)) {
      throw new Error(`Refusing to drop non-managed database "${dbName}".`)
    }

    if (process.env.DATABASE_URL) {
      const parsedMaster = new URL(process.env.DATABASE_URL)
      const masterDbName = parsedMaster.pathname.replace(/^\/+/, "")
      const sameHost = parsedTarget.hostname.toLowerCase() === parsedMaster.hostname.toLowerCase()
      const samePort = (parsedTarget.port || "5432") === (parsedMaster.port || "5432")
      if (!sameHost || !samePort || dbName === masterDbName) {
        throw new Error(`Refusing to drop database "${dbName}": target does not match a managed DB on master server.`)
      }
    }

    console.log(`[Enterprise] Dropping database: ${dbName}...`)

    // 1. Force disconnect all users from the target database
    // Use parameterized query for the WHERE clause value
    await db.$executeRaw`
      SELECT pg_terminate_backend(pg_stat_activity.pid)
      FROM pg_stat_activity
      WHERE pg_stat_activity.datname = ${dbName}
        AND pid <> pg_backend_pid();
    `

    // 2. Drop the database
    // dbName is pre-validated against DB_NAME_REGEX so interpolation is safe.
    // PostgreSQL does not support parameterized DDL (DROP DATABASE $1 is invalid).
    await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}"`)
    
    console.log(`  ✅ Database ${dbName} dropped.`)
    return true
  } catch (error) {
    console.error(`[Enterprise Deletion Error]`, error)
    return false
  }
}

/**
 * Push the SaCMS Prisma schema onto an external / client-provisioned PostgreSQL
 * database and sync the owner's User, Tenant, and TenantMember rows so every
 * workspace immediately works without "table does not exist" or FK errors.
 */
export async function initializeExternalDatabase(
  databaseUrl: string,
  ownerId: string
): Promise<{ success: boolean; syncedWorkspaces: number; message: string }> {
  const envWithTargetDb = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
  }

  // 1. Push Prisma schema idempotently to target database (with timeout)
  await execFileAsync(
    "bun",
    ["x", "prisma", "db", "push", "--skip-generate", "--accept-data-loss"],
    { env: envWithTargetDb, timeout: PRISMA_PUSH_TIMEOUT_MS }
  )

  // 2. Sync owner User + owned Tenants + TenantMembers into the dedicated DB
  const parsedTarget = new URL(databaseUrl)
  parsedTarget.searchParams.set("connection_limit", "1")
  parsedTarget.searchParams.set("connect_timeout", "10")
  const targetClient = new PrismaClient({
    datasources: { db: { url: parsedTarget.toString() } },
  })

  let syncedWorkspaces = 0
  try {
    // Never copy the master password hash into an external BYODB database;
    // authentication always executes exclusively against SaCMS Master DB.
    const owner = await db.user.findUnique({
      where: { id: ownerId },
      select: { id: true, email: true, name: true, role: true, image: true, plan: true },
    })

    if (owner) {
      await targetClient.user.upsert({
        where: { id: owner.id },
        update: {
          email: owner.email,
          name: owner.name,
          password: null,
          role: owner.role,
          image: owner.image,
          plan: owner.plan,
        },
        create: {
          id: owner.id,
          email: owner.email,
          name: owner.name,
          password: null,
          role: owner.role,
          image: owner.image,
          plan: owner.plan,
        },
      })
    }

    const memberships = await db.tenantMember.findMany({
      where: { userId: ownerId, role: "owner" },
      include: { tenant: true },
    })

    for (const m of memberships) {
      const t = m.tenant
      await targetClient.tenant.upsert({
        where: { id: t.id },
        update: {
          name: t.name,
          slug: t.slug,
          description: t.description,
          logo: t.logo,
          plan: t.plan,
          status: t.status,
          ownerId: t.ownerId,
        },
        create: {
          id: t.id,
          name: t.name,
          slug: t.slug,
          description: t.description,
          logo: t.logo,
          plan: t.plan,
          status: t.status,
          ownerId: t.ownerId,
        },
      })

      await targetClient.tenantMember.upsert({
        where: { tenantId_userId: { tenantId: t.id, userId: m.userId } },
        update: { role: m.role },
        create: {
          id: m.id,
          tenantId: t.id,
          userId: m.userId,
          role: m.role,
        },
      })
      syncedWorkspaces++
    }
  } finally {
    await targetClient.$disconnect().catch(() => {})
  }

  return {
    success: true,
    syncedWorkspaces,
    message: `Skema database berhasil diinisialisasi (${syncedWorkspaces} workspace disinkronkan).`,
  }
}

