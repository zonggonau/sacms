import { describe, it, expect, vi, beforeEach } from "vitest"
import { db } from "@/lib/database"
import { getServerSession } from "next-auth"
import { isEnterpriseTenant } from "@/lib/license"
import { createTenantAction } from "@/actions/tenant"

// Mock Database
vi.mock("@/lib/database", () => {
  const mockDb = {
    tenant: { findUnique: vi.fn(), create: vi.fn() },
    tenantMember: { create: vi.fn(), count: vi.fn() },
    subscription: { create: vi.fn() },
    user: { findUnique: vi.fn(), updateMany: vi.fn() },
    workspacePlan: { findUnique: vi.fn(), count: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn((cb) => cb(mockDb)),
  }
  return {
    db: mockDb,
    getTenantDb: vi.fn().mockResolvedValue(mockDb),
  }
})

// Mock Next Cache & Auth
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}))
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}))

// Mock License
vi.mock("@/lib/license", () => ({
  INSTANCE_LICENSE_ID: "__INSTANCE__",
  isEnterpriseTenant: vi.fn().mockResolvedValue(false),
}))

// Mock Plan Enforcement
vi.mock("@/lib/plan-enforcement", () => ({
  enforceUserPlanLimit: vi.fn().mockResolvedValue({ allowed: true, planSlug: "pro", max: 5, current: 1 }),
  validateWorkspacePlanBinding: vi.fn().mockResolvedValue({ allowed: true, message: "OK" }),
}))

vi.mock("@/lib/settings", () => ({
  getGlobalWorkspaceId: vi.fn().mockResolvedValue("global"),
}))

// Mock Tenant Plan
vi.mock("@/lib/tenant-plan", () => ({
  getUserPlanConfig: vi.fn().mockResolvedValue({ plan_slug: "pro", max_workspaces: 5 }),
}))

// Mock Tenant Provisioning & Audit
vi.mock("@/lib/tenant-provisioning", () => ({
  provisionTenant: vi.fn().mockResolvedValue({}),
}))
vi.mock("@/lib/audit-log", () => ({
  logAudit: vi.fn().mockResolvedValue({}),
  AuditAction: { TENANT_CREATED: "TENANT_CREATED" },
}))

describe("Tenant Creation Action (Opsi A — 7-day trial for paid workspace plans)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "user-123", email: "user@example.com", role: "user" }
    } as any)
    vi.mocked(isEnterpriseTenant).mockResolvedValue(false)
    vi.mocked(db.$queryRaw).mockResolvedValue([{ id: "user-123" }])
    vi.mocked(db.tenant.findUnique).mockResolvedValue(null)
    vi.mocked(db.tenantMember.count).mockResolvedValue(1)
    vi.mocked(db.workspacePlan.findUnique).mockResolvedValue(null)
    vi.mocked(db.workspacePlan.count).mockResolvedValue(0)
  })

  it("allows paid-account users to create a paid workspace plan on a 7-day trial and ignores client-injected addons", async () => {
    vi.mocked(db.workspacePlan.findUnique).mockResolvedValue({ slug: "pro", isActive: true } as any)
    vi.mocked(db.tenant.create).mockResolvedValue({
      id: "tenant-pro-123",
      name: "My Pro Workspace",
      slug: "my-pro-workspace",
      plan: "pro",
      status: "provisioning",
    } as any)

    const result = await createTenantAction({
      name: "My Pro Workspace",
      description: "Paid workspace on pro account",
      plan: "pro",
      addons: ["ai_writer", "adv_audit"],
    })

    expect(result).toEqual({ success: true, tenantId: "tenant-pro-123" })
    expect(db.tenant.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ plan: "pro" }),
    }))
    // Must create ONLY the base 7-day trialing subscription — never free client-injected addons
    expect(db.subscription.create).toHaveBeenCalledTimes(1)
    expect(db.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: "tenant-pro-123",
        plan: "pro",
        status: "trialing",
        currentPeriodEnd: expect.any(Date),
      }),
    }))
    // Must NOT try to claim freeWorkspaceUsed for a paid workspace plan
    expect(db.user.updateMany).not.toHaveBeenCalled()
  })

  it("rejects client-injected enterprise/dedicated plans for non-super_admin users without an Enterprise License", async () => {
    const result = await createTenantAction({
      name: "Sneaky Enterprise Workspace",
      plan: "enterprise",
      addons: ["ai_writer"],
    })

    expect(result).toEqual({ error: expect.stringContaining("Lisensi Enterprise") })
    expect(db.tenant.create).not.toHaveBeenCalled()
    expect(db.subscription.create).not.toHaveBeenCalled()
  })

  it("grants an active enterprise workspace automatically when the user holds an Enterprise License", async () => {
    vi.mocked(isEnterpriseTenant).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    vi.mocked(db.tenant.create).mockResolvedValue({
      id: "tenant-ent-1",
      name: "Licensed Workspace",
      slug: "licensed-workspace",
      plan: "enterprise",
      status: "provisioning",
    } as any)

    const result = await createTenantAction({
      name: "Licensed Workspace",
      plan: "enterprise",
    })

    expect(result).toEqual({ success: true, tenantId: "tenant-ent-1" })
    expect(db.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        plan: "enterprise",
        status: "active",
        currentPeriodEnd: null,
      }),
    }))
  })

  it("rejects inactive or unknown workspace plan slugs", async () => {
    vi.mocked(db.workspacePlan.findUnique).mockResolvedValueOnce({ slug: "legacy-pro", isActive: false } as any)
    const inactiveRes = await createTenantAction({ name: "Workspace A", plan: "legacy-pro" })
    expect(inactiveRes).toEqual({ error: expect.stringContaining("tidak aktif") })

    vi.mocked(db.workspacePlan.findUnique).mockResolvedValueOnce(null)
    vi.mocked(db.workspacePlan.count).mockResolvedValueOnce(4)
    const unknownRes = await createTenantAction({ name: "Workspace B", plan: "made-up-plan" })
    expect(unknownRes).toEqual({ error: expect.stringContaining("tidak valid") })
    expect(db.tenant.create).not.toHaveBeenCalled()
  })

  it("allows super_admin to assign privileged plans directly", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "admin-1", email: "admin@sacms.cloud", role: "super_admin" }
    } as any)
    vi.mocked(db.tenant.create).mockResolvedValue({
      id: "tenant-admin-ent",
      name: "Admin Ent",
      slug: "admin-ent",
      plan: "enterprise",
      status: "provisioning",
    } as any)

    const result = await createTenantAction({ name: "Admin Ent", plan: "enterprise" })
    expect(result).toEqual({ success: true, tenantId: "tenant-admin-ent" })
    expect(db.subscription.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ plan: "enterprise", status: "active", currentPeriodEnd: null }),
    }))
  })

  it("stops creation when a concurrent request already claimed the Free allowance", async () => {
    vi.mocked(db.user.updateMany).mockResolvedValue({ count: 0 })

    const result = await createTenantAction({ name: "Free workspace", plan: "FREE" })

    expect(result).toEqual({ error: expect.stringContaining("Jatah Workspace Gratis") })
    expect(db.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "user-123", plan: "free", freeWorkspaceUsed: false },
    }))
    expect(db.tenant.create).not.toHaveBeenCalled()
  })

  it("rechecks the account cap in the transaction before creating the workspace", async () => {
    vi.mocked(db.tenantMember.count).mockResolvedValue(5)

    const result = await createTenantAction({ name: "One more workspace", plan: "pro" })

    expect(result).toEqual({ error: expect.stringContaining("(5/5)") })
    expect(db.tenant.create).not.toHaveBeenCalled()
  })
})
