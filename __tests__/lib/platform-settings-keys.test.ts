import { beforeEach, describe, expect, it, vi } from "vitest"

const redis = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock("@/lib/redis", () => ({ getRedis: () => redis }))

import { db } from "@/lib/database"
import { getPlatformSettings, syncPlatformSettingsCache } from "@/lib/settings"

const ROWS = [
  { key: "maintenanceMode", value: "true" },
  { key: "systemApiKey", value: "top-secret" },
  { key: "starter-lock:template:abc", value: "{}" },
]

describe("platform settings only contain platform keys", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    redis.get.mockResolvedValue(null)
    redis.set.mockResolvedValue("OK")
    vi.mocked(db.setting.findMany).mockResolvedValue(ROWS as never)
  })

  it("drops other global rows read from the database, and keeps them out of the cache", async () => {
    const settings = await getPlatformSettings()
    expect(settings.maintenanceMode).toBe("true")
    expect(settings).not.toHaveProperty("systemApiKey")
    expect(settings).not.toHaveProperty("starter-lock:template:abc")
    expect(redis.set.mock.calls[0][1]).not.toHaveProperty("systemApiKey")

    await syncPlatformSettingsCache({ maintenanceMode: "false" })
    expect(redis.set.mock.calls[1][1]).toMatchObject({ maintenanceMode: "false" })
    expect(redis.set.mock.calls[1][1]).not.toHaveProperty("starter-lock:template:abc")
  })

  it("drops them from a cache entry written by an older version", async () => {
    redis.get.mockResolvedValue({ maintenanceMode: "true", systemApiKey: "top-secret" })
    const settings = await getPlatformSettings()
    expect(settings.maintenanceMode).toBe("true")
    expect(settings).not.toHaveProperty("systemApiKey")
  })
})
