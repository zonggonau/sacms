// What kind of purchase a PaymentTransaction is. Every checkout stores its
// kind in the order id prefix (see checkout routes); storage add-ons share the
// ADD prefix and are told apart by the quota type saved at checkout.

export const PURCHASE_CATEGORIES = {
  account_plan: "Paket Akun",
  workspace_plan: "Paket Workspace",
  storage: "Storage",
  addon: "Add-on & Ekstra Kuota",
  ai_credits: "AI Credits",
  template: "Website Template",
  domain: "Domain",
  other: "Lainnya",
} as const

export type PurchaseCategory = keyof typeof PURCHASE_CATEGORIES

export const CATEGORY_ORDER_PREFIX: Partial<Record<PurchaseCategory, string>> = {
  account_plan: "ACC-",
  workspace_plan: "SUB-",
  storage: "ADD-",
  addon: "ADD-",
  ai_credits: "AIC-",
  template: "TPL-",
  domain: "DOM-",
}

export function purchaseCategory(orderId: string, rawResponse: unknown): PurchaseCategory {
  const quotaType = (rawResponse as { quotaType?: unknown } | null)?.quotaType
  if (orderId.startsWith("ADD-")) return quotaType === "storage" ? "storage" : "addon"
  const match = (Object.entries(CATEGORY_ORDER_PREFIX) as [PurchaseCategory, string][]).find(([, prefix]) => orderId.startsWith(prefix))
  return match ? match[0] : "other"
}
