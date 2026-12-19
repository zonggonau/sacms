import { formatRupiah } from "@/lib/utils"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { SectionHeading } from "../section-heading"
import type { AddonItem, CreditPackItem } from "../types"

function periodLabel(addon: AddonItem): string {
  if (addon.billing_period === "year") return " per tahun"
  if (addon.billing_period === "month") return " per bulan"
  return addon.unit && addon.unit !== "once" ? ` per ${addon.unit}` : ""
}

function PriceRow({ name, description, price, note }: { name: string; description?: string; price: string; note?: string }) {
  return (
    <li className="py-4 flex items-baseline justify-between gap-6">
      <div className="min-w-0">
        <p className="text-base font-medium text-foreground">{name}</p>
        {description && (
          <div
            className="text-sm text-muted-foreground leading-relaxed [&_p]:mb-0"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(description) }}
          />
        )}
      </div>
      <p className="shrink-0 text-right text-base font-semibold text-foreground tabular-nums">
        {price}
        {note && <span className="block text-sm font-normal text-muted-foreground">{note}</span>}
      </p>
    </li>
  )
}

/** Add-ons and AI credit packs, straight from /admin/pricing. */
export function AddonsSection({ addons = [], creditPacks = [] }: { addons?: AddonItem[]; creditPacks?: CreditPackItem[] }) {
  // Without a price or a label there is nothing to tell the visitor.
  const priced = addons.filter((addon) => addon.price_label || (addon.price ?? 0) > 0)
  if (priced.length === 0 && creditPacks.length === 0) return null

  return (
    <section id="addons" className="border-b border-border/60 bg-muted/40 scroll-mt-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {priced.length > 0 && (
          <div className="rounded-2xl border border-border/70 bg-card shadow-sm p-6 sm:p-8">
            <SectionHeading className="mx-0 text-left" title="Tambahan" description="Kapasitas dan fitur di luar isi paket workspace." />
            <ul className="mt-4 divide-y divide-border/60">
              {priced.map((addon) => (
                <PriceRow
                  key={addon.name}
                  name={addon.name}
                  description={addon.description}
                  price={addon.price_label || formatRupiah(addon.price ?? 0)}
                  note={addon.price_label ? undefined : periodLabel(addon)}
                />
              ))}
            </ul>
          </div>
        )}
        {creditPacks.length > 0 && (
          <div className="rounded-2xl border border-border/70 bg-card shadow-sm p-6 sm:p-8">
            <SectionHeading className="mx-0 text-left" title="AI credits" description="Dipakai oleh fitur AI di dashboard. Sekali beli, berlaku untuk semua workspace Anda." />
            <ul className="mt-4 divide-y divide-border/60">
              {creditPacks.map((pack) => (
                <PriceRow
                  key={pack.name}
                  name={`${pack.credits.toLocaleString("id-ID")} credits`}
                  description={pack.description}
                  price={formatRupiah(pack.price)}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
