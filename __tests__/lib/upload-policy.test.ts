import { beforeEach, describe, expect, it, vi } from "vitest"

const settings = vi.hoisted(() => ({ getPlatformSettings: vi.fn() }))
vi.mock("@/lib/settings", () => settings)
vi.mock("@/lib/redis", () => ({ getRedis: () => null }))

import { findExtensionListProblem, getUploadPolicy, SUPPORTED_UPLOAD_EXTENSIONS } from "@/lib/upload-policy"

const use = (values: Record<string, string>) => settings.getPlatformSettings.mockResolvedValue(values)

describe("upload policy", () => {
  beforeEach(() => vi.resetAllMocks())

  it("follows the configured size and formats", async () => {
    use({ mediaMaxFileSizeMb: "3", mediaAllowedExtensions: "JPG, .pdf" })
    const policy = await getUploadPolicy()
    expect(policy.maxBytes).toBe(3 * 1024 * 1024)
    expect(policy.allowsMimeType("image/jpeg")).toBe(true)
    expect(policy.allowsMimeType("image/png")).toBe(false)
  })

  it("never exceeds what the server can receive, and falls back on broken values", async () => {
    use({ mediaMaxFileSizeMb: "9999", mediaAllowedExtensions: ".exe" })
    expect(await getUploadPolicy()).toMatchObject({ maxFileSizeMb: 25, extensions: SUPPORTED_UPLOAD_EXTENSIONS })
    use({})
    expect(await getUploadPolicy()).toMatchObject({ maxFileSizeMb: 10, extensions: SUPPORTED_UPLOAD_EXTENSIONS })
  })

  it("explains an unusable list", () => {
    expect(findExtensionListProblem(" , ")).toContain("minimal satu")
    expect(findExtensionListProblem(".png, .exe")).toContain(".exe")
    expect(findExtensionListProblem("png, .PDF")).toBeNull()
  })
})

describe("public API rate limit setting", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.resetModules()
  })

  it("applies to the public API preset only", async () => {
    use({ publicApiRateLimitPerMinute: "2" })
    const { rateLimit, RATE_LIMITS } = await vi.importActual<typeof import("@/lib/rate-limit")>("@/lib/rate-limit")
    const hit = () => rateLimit("policy-test", RATE_LIMITS.publicApi)
    expect([(await hit()).success, (await hit()).success, (await hit()).success]).toEqual([true, true, false])
    expect((await rateLimit("policy-test-api", RATE_LIMITS.api)).limit).toBe(300)
    expect(settings.getPlatformSettings).toHaveBeenCalledTimes(1)
  })

  it("keeps 1000 when the setting cannot be read", async () => {
    settings.getPlatformSettings.mockRejectedValue(new Error("down"))
    const { rateLimit, RATE_LIMITS } = await vi.importActual<typeof import("@/lib/rate-limit")>("@/lib/rate-limit")
    expect((await rateLimit("policy-test-down", RATE_LIMITS.publicApi)).limit).toBe(1000)
  })
})
