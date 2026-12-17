/**
 * Normalizes a plan/add-on price field that may arrive from the CMS as a
 * number, a formatted string ("Rp 29.000"), or undefined/null, into a plain
 * integer amount. Shared by the account-level dashboard and billing pages,
 * which both parse pricing content entries the same way.
 */
export function cleanPrice(val: unknown): number {
  if (typeof val === "number") {
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0
  }
  if (typeof val === "string") {
    const trimmed = val.trim()
    if (!trimmed || trimmed.startsWith("-")) return 0
    // Strip currency prefix/spaces, then drop trailing fractional cents (.00 / ,00)
    // so "100000.00" -> 100000 instead of 10_000_000, while "Rp 100.000" -> 100000.
    const withoutCurrency = trimmed.replace(/^rp\.?\s*/i, "").trim()
    if (withoutCurrency.startsWith("-")) return 0
    const withoutCents = withoutCurrency.replace(/[.,]\d{1,2}$/, "")
    const digits = withoutCents.replace(/[^\d]/g, "")
    const parsed = parseInt(digits, 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  }
  return 0
}

/**
 * Formats an integer IDR amount as "Rp 29.000"; falls back to "Rp 0".
 *
 * Deliberately named differently from src/lib/utils.ts's own `formatRupiah`
 * (which renders a zero amount as "Gratis" instead) — the two used to share
 * the identical name while behaving differently depending on which a page
 * happened to import, which is confusing on its own even though every
 * current caller of each one is unambiguous about which it wants.
 */
export function formatRupiahPlain(amount: number): string {
  return amount > 0 ? `Rp ${amount.toLocaleString("id-ID")}` : "Rp 0"
}
