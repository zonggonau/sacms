import { describe, expect, it, vi } from "vitest"

const { validateLicense } = vi.hoisted(() => ({ validateLicense: vi.fn() }))
vi.mock("@/lib/database", () => ({ db: {} }))
vi.mock("@/lib/license", () => ({ validateLicense }))

import { getOwnerStorageLicense, getUserAiCreditLicense, getUserWorkspaceLicense } from "@/lib/plan-enforcement"

describe("license quotas", () => {
  it.each(["enterprise", "partner", "trial"])("apply to a valid %s license", async (type) => {
    validateLicense.mockResolvedValue({ valid: true, type, storageGb: 2, aiCredits: 30, maxWorkspaces: 4 })
    expect(await getUserWorkspaceLicense("u1")).toEqual({ licensed: true, max: 4 })
    expect(await getUserAiCreditLicense("u1")).toEqual({ licensed: true, max: 30 })
    expect(await getOwnerStorageLicense("u1")).toEqual({ licensed: true, limitBytes: 2 * 1024 ** 3 })
  })

  it("do not apply to an invalid license or an empty quota", async () => {
    validateLicense.mockResolvedValue({ valid: false, type: "trial", maxWorkspaces: 4 })
    expect((await getUserWorkspaceLicense("u1")).licensed).toBe(false)
    validateLicense.mockResolvedValue({ valid: true, type: "trial", maxWorkspaces: null })
    expect((await getUserWorkspaceLicense("u1")).licensed).toBe(false)
  })
})
