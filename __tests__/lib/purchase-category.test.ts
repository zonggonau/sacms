import { describe, expect, it } from "vitest"
import { purchaseCategory } from "@/lib/billing/purchase-category"

describe("purchase category", () => {
  it("covers every kind of checkout order", () => {
    expect(purchaseCategory("ACC-1", null)).toBe("account_plan")
    expect(purchaseCategory("SUB-1", null)).toBe("workspace_plan")
    expect(purchaseCategory("ADD-1", { quotaType: "storage" })).toBe("storage")
    expect(purchaseCategory("ADD-1", { quotaType: "api_calls" })).toBe("addon")
    expect(purchaseCategory("ADD-1", {})).toBe("addon")
    expect(purchaseCategory("AIC-1", null)).toBe("ai_credits")
    expect(purchaseCategory("TPL-1", null)).toBe("template")
    expect(purchaseCategory("DOM-1", null)).toBe("domain")
    expect(purchaseCategory("XYZ-1", null)).toBe("other")
  })
})
