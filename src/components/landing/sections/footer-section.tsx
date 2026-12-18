import Link from "next/link"
import { Logo } from "@/components/ui/logo"
import type { FooterData } from "../types"

const LINKS = [
  { label: "Fitur", href: "/fitur" },
  { label: "Template", href: "/templates" },
  { label: "Harga", href: "/harga" },
  { label: "Tentang", href: "/tentang" },
  { label: "Blog", href: "/blog" },
  { label: "Dokumentasi", href: "/docs" },
  { label: "Masuk", href: "/login" },
]

export function FooterSection({ footer }: { footer: FooterData | null }) {
  return (
    <footer className="bg-background border-t border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-12 space-y-10">
        <div className="flex flex-col md:flex-row justify-between gap-8">
          <div className="max-w-sm space-y-3">
            <Link href="/" className="inline-block" aria-label="Beranda SaCMS">
              <Logo iconSize="md" variant="wide" showText={true} useOrange={true} />
            </Link>
            <p className="text-base text-muted-foreground leading-relaxed">{footer?.description}</p>
          </div>
          <nav aria-label="Tautan bawah">
            <ul className="grid grid-cols-2 sm:grid-cols-4 gap-x-10 text-base">
              {LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="inline-flex min-h-11 items-center text-muted-foreground hover:text-foreground">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <p className="text-sm text-muted-foreground">
          © {new Date().getFullYear()} {footer?.brand_name || "SaCMS"}. Hak cipta dilindungi.
        </p>
      </div>
    </footer>
  )
}
