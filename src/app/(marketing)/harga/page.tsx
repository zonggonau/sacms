import type { Metadata } from "next"
import { PageHeader } from "@/components/landing/section-heading"
import { CtaBanner } from "@/components/landing/sections/cta-banner"
import { getLandingData } from "@/lib/public-api"
import { getSiteUrl } from "@/lib/seo"
import { PricingGrid } from "@/components/landing/sections/pricing-grid"
import { AddonsSection } from "@/components/landing/sections/addons-section"
import { FaqSection } from "@/components/landing/sections/faq-section"

export const revalidate = 60

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = getSiteUrl()
  const title = "Harga SaCMS: paket workspace, paket akun, dan tambahan"
  const description =
    "Harga setiap paket SaCMS per bulan dan per tahun, harga tambahan dan AI credits, serta apa saja yang termasuk di dalamnya. Pembayaran lewat Midtrans."

  return {
    title: { absolute: title },
    description,
    keywords: [
      "Harga SaCMS",
      "Paket Headless CMS",
      "SaaS CMS Pricing Indonesia",
      "Dedicated Database Hosting",
      "Midtrans Billing Headless CMS",
    ],
    alternates: {
      canonical: `${siteUrl}/harga`,
    },
    openGraph: {
      title,
      description,
      url: `${siteUrl}/harga`,
      siteName: "SaCMS: Smart Content Management System",
      locale: "id_ID",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  }
}

export default async function HargaPage() {
  const { hargaHeader, pricingWorkspaces, pricingAccounts, addons, creditPacks, faq, cta, whatsapp } = await getLandingData()
  const phone = whatsapp?.is_active ? String(whatsapp.phone ?? "").replace(/[^0-9]/g, "") : ""

  return (
    <main className="flex-1">
      <PageHeader title={hargaHeader.title} description={hargaHeader.description} />
      <PricingGrid
        plans={pricingWorkspaces}
        title="Paket workspace"
        description="Dibayar per workspace. Satu workspace dipakai untuk satu website."
      />
      <PricingGrid
        plans={pricingAccounts}
        title="Paket akun"
        description="Menentukan berapa workspace yang bisa Anda buat di satu akun. Terpisah dari paket workspace."
      />
      <AddonsSection addons={addons} creditPacks={creditPacks} />
      {phone && (
        <section className="border-b border-border/60">
          <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16">
            <div className="rounded-2xl border border-border/70 bg-card shadow-sm max-sm:space-y-5 sm:flex items-center justify-between gap-8 p-7 sm:p-9">
          <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl font-bold tracking-tight text-foreground">Lisensi Enterprise</h2>
              <p className="text-base text-muted-foreground leading-relaxed">
                Untuk organisasi dengan banyak workspace. Satu lisensi per akun, dengan database PostgreSQL khusus dan kontrak tertulis.
              </p>
            </div>
            <a
              href={`https://wa.me/${phone}?text=${encodeURIComponent("Halo tim SaCMS, saya ingin bertanya tentang Lisensi Enterprise.")}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 shrink-0 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Tanya harga lewat WhatsApp
            </a>
          </div>
          </div>
        </section>
      )}
      <FaqSection faq={faq} />
      <CtaBanner cta={cta} />
    </main>
  )
}
