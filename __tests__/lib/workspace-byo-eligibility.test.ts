import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

// __tests__/setup.ts globally replaces "@/lib/database" with a fake object
// for every test file — override that here with the REAL module (via
// importOriginal) so isWorkspaceEligibleForByoInfra & isOwnerEligibleForByoInfra's
// actual implementations run. Their internal closures call `db.*.findUnique` on
// the module's own `db` binding, so spying on that SAME object (not a separately
// constructed fake) is what makes the mock actually take effect below.
vi.mock("@/lib/database", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/database")>()
  return actual
})
vi.mock("@/lib/license", () => ({ isEnterpriseTenant: vi.fn(), INSTANCE_LICENSE_ID: "globalId" }))
vi.mock("@/lib/settings", () => ({ getGlobalWorkspaceId: vi.fn().mockResolvedValue("global1") }))

import { db, isOwnerEligibleForByoInfra, isWorkspaceEligibleForByoInfra } from "@/lib/database"
import { isEnterpriseTenant } from "@/lib/license"

describe("isOwnerEligibleForByoInfra", () => {
  let userFindUniqueSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.clearAllMocks()
    userFindUniqueSpy = vi.spyOn(db.user, "findUnique")
  })

  afterEach(() => {
    userFindUniqueSpy.mockRestore()
  })

  it("returns true for an enterprise-plan owner", async () => {
    userFindUniqueSpy.mockResolvedValue({ plan: "enterprise" } as any)
    expect(await isOwnerEligibleForByoInfra("owner1")).toBe(true)
    expect(isEnterpriseTenant).not.toHaveBeenCalled()
  })

  it("normalizes whitespace/case on the enterprise plan string", async () => {
    userFindUniqueSpy.mockResolvedValue({ plan: " Enterprise " } as any)
    expect(await isOwnerEligibleForByoInfra("owner1")).toBe(true)
    expect(isEnterpriseTenant).not.toHaveBeenCalled()
  })

  it("returns false for starter, pro, business, bisnis, and agency owners without an Enterprise License", async () => {
    vi.mocked(isEnterpriseTenant).mockResolvedValue(false)

    for (const plan of ["free", "starter", "pro", "business", "bisnis", "agency", null]) {
      userFindUniqueSpy.mockResolvedValue({ plan } as any)
      expect(await isOwnerEligibleForByoInfra("owner1")).toBe(false)
    }
  })

  it("returns true for a non-enterprise owner who holds a valid Enterprise License", async () => {
    userFindUniqueSpy.mockResolvedValue({ plan: "starter" } as any)
    vi.mocked(isEnterpriseTenant).mockResolvedValue(true)

    expect(await isOwnerEligibleForByoInfra("owner1")).toBe(true)
    expect(isEnterpriseTenant).toHaveBeenCalledWith("globalId", "owner1")
  })
})

describe("isWorkspaceEligibleForByoInfra", () => {
  let findUniqueSpy: ReturnType<typeof vi.spyOn>
  let subFindManySpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.clearAllMocks()
    findUniqueSpy = vi.spyOn(db.tenant, "findUnique")
    subFindManySpy = vi.spyOn(db.subscription, "findMany")
  })

  afterEach(() => {
    findUniqueSpy.mockRestore()
    subFindManySpy.mockRestore()
  })

  it("returns true for an enterprise-plan tenant with an active paid subscription", async () => {
    findUniqueSpy.mockResolvedValue({ plan: "enterprise", ownerId: "owner1" } as any)
    subFindManySpy.mockResolvedValue([{ plan: "enterprise" }] as any)
    expect(await isWorkspaceEligibleForByoInfra("tenant1")).toBe(true)
    expect(isEnterpriseTenant).not.toHaveBeenCalled()
  })

  it("returns false for a spoofed enterprise plan without an active paid subscription or license", async () => {
    findUniqueSpy.mockResolvedValue({ plan: "enterprise", ownerId: "owner1" } as any)
    subFindManySpy.mockResolvedValue([] as any)
    vi.mocked(isEnterpriseTenant).mockResolvedValue(false)
    expect(await isWorkspaceEligibleForByoInfra("tenant1")).toBe(false)
  })

  it("normalizes whitespace/case on the enterprise plan string", async () => {
    findUniqueSpy.mockResolvedValue({ plan: " Enterprise ", ownerId: "owner1" } as any)
    subFindManySpy.mockResolvedValue([{ plan: " Enterprise " }] as any)
    expect(await isWorkspaceEligibleForByoInfra("tenant1")).toBe(true)
  })

  it("returns false for free/starter/pro/business/bisnis/agency even with active subscription when no Enterprise License", async () => {
    vi.mocked(isEnterpriseTenant).mockResolvedValue(false)

    for (const plan of ["free", "starter", "pro", "business", "bisnis", "agency"]) {
      findUniqueSpy.mockResolvedValue({ plan, ownerId: "owner1" } as any)
      subFindManySpy.mockResolvedValue([{ plan }] as any)
      expect(await isWorkspaceEligibleForByoInfra("tenant1")).toBe(false)
    }
  })

  it("returns true for a free-plan tenant whose owner has a valid Enterprise License", async () => {
    findUniqueSpy.mockResolvedValue({ plan: "free", ownerId: "owner1" } as any)
    vi.mocked(isEnterpriseTenant).mockResolvedValue(true)

    expect(await isWorkspaceEligibleForByoInfra("tenant1")).toBe(true)
    expect(isEnterpriseTenant).toHaveBeenCalledWith("globalId", "owner1")
  })

  it("returns false when the tenant is not found", async () => {
    findUniqueSpy.mockResolvedValue(null as any)
    expect(await isWorkspaceEligibleForByoInfra("tenant1")).toBe(false)
  })

  it("returns false when the tenant has no ownerId", async () => {
    findUniqueSpy.mockResolvedValue({ plan: "free", ownerId: null } as any)
    expect(await isWorkspaceEligibleForByoInfra("tenant1")).toBe(false)
    expect(isEnterpriseTenant).not.toHaveBeenCalled()
  })
})
