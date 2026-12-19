import Link from "next/link"
import { Logo } from "@/components/ui/logo"
import type { FooterData } from "../types"

const GROUPS = [
  {
    title: "Produk",
    links: [
      { label: "Fitur", href: "/fitur" },
      { label: "Template", href: "/templates" },
      { label: "Harga", href: "/harga" },
    ],
  },
  {
    title: "Perusahaan",
    links: [
      { label: "Tentang", href: "/tentang" },
      { label: "Blog", href: "/blog" },
    ],
  },
  {
    title: "Bantuan",
    links: [
      { label: "Dokumentasi", href: "/docs" },
      { label: "Pertanyaan umum", href: "/harga#faq" },
      { label: "Masuk", href: "/login" },
    ],
  },
]

export function FooterSection({ footer }: { footer: FooterData | null }) {
  return (
    <footer className="border-t border-border/60 bg-background">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 pt-16 pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-12">
          <div className="lg:col-span-2 space-y-4">
            <Link href="/" className="inline-block" aria-label="Beranda SaCMS">
              <Logo variant="wide" />
            </Link>
            <p className="max-w-sm text-base text-muted-foreground leading-relaxed">{footer?.description}</p>
          </div>
          <nav aria-label="Tautan bawah" className="lg:col-span-3 grid grid-cols-2 sm:grid-cols-3 gap-8">
            {GROUPS.map((group) => (
              <div key={group.title}>
                <p className="text-sm font-semibold text-foreground">{group.title}</p>
                <ul className="mt-2">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} className="inline-flex min-h-10 items-center text-[15px] text-muted-foreground hover:text-primary">
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <p className="mt-12 border-t border-border/60 pt-8 text-sm text-muted-foreground">
          © {new Date().getFullYear()} {footer?.brand_name || "SaCMS"}. Hak cipta dilindungi.
        </p>
      </div>
    </footer>
  )
}
