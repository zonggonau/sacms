"use client"

import { useState } from "react"
import { Menu, X, Sun, Moon } from "lucide-react"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useTheme } from "next-themes"
import { Logo } from "@/components/ui/logo"
import { useSession } from "next-auth/react"
import { cn } from "@/lib/utils"

const NAV_ITEMS = [
  { label: "Fitur", href: "/fitur" },
  { label: "Template", href: "/templates" },
  { label: "Harga", href: "/harga" },
  { label: "Tentang", href: "/tentang" },
  { label: "Blog", href: "/blog" },
  { label: "Dokumentasi", href: "/docs" },
]

export function LandingHeader({ registrationOpen = true }: { registrationOpen?: boolean }) {
  const { data: session, status } = useSession()
  const { resolvedTheme, setTheme } = useTheme()
  const pathname = usePathname()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const defaultTenantSlug = session?.user?.tenants?.[0]?.slug || session?.user?.tenants?.[0]?.id
  const dashboardUrl = defaultTenantSlug ? `/dashboard/${defaultTenantSlug}` : "/dashboard"
  const isAuthenticated = status === "authenticated" && session?.user

  const actions = (className: string) =>
    isAuthenticated ? (
      <Button asChild className={className}>
        <Link href={dashboardUrl} onClick={() => setMobileMenuOpen(false)}>Buka dashboard</Link>
      </Button>
    ) : (
      <>
        <Button asChild variant="ghost" className={className}>
          <Link href="/login" onClick={() => setMobileMenuOpen(false)}>Masuk</Link>
        </Button>
        {registrationOpen && (
          <Button asChild className={className}>
            <Link href="/register" onClick={() => setMobileMenuOpen(false)}>Buat akun</Link>
          </Button>
        )}
      </>
    )

  const navLink = (item: (typeof NAV_ITEMS)[number], className: string) => {
    const active = pathname?.startsWith(item.href)
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        onClick={() => setMobileMenuOpen(false)}
        className={cn(
          "inline-flex min-h-11 items-center",
          active ? "font-medium text-foreground underline decoration-primary decoration-2 underline-offset-8" : "text-muted-foreground hover:text-foreground",
          className,
        )}
      >
        {item.label}
      </Link>
    )
  }

  return (
    <header className="sticky top-0 z-50 w-full bg-background border-b border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between gap-6">
        {/* customName stays unset: passing the editable brand name drops the
            Logo back to icon plus text instead of the real lockup image. */}
        <Link href="/" aria-label="Beranda SaCMS" className="inline-flex min-h-11 items-center shrink-0">
          <Logo iconSize="md" variant="wide" showText={true} useOrange={true} />
        </Link>

        <nav aria-label="Navigasi utama" className="hidden lg:flex items-center gap-6 text-[15px]">
          {NAV_ITEMS.map((item) => navLink(item, ""))}
        </nav>

        <div className="flex items-center gap-1 sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            aria-label="Ubah tema terang atau gelap"
            className="h-11 w-11"
          >
            <Sun className="h-5 w-5 hidden dark:block" />
            <Moon className="h-5 w-5 block dark:hidden" />
          </Button>
          <div className="hidden lg:flex items-center gap-2">{actions("h-11 px-4 text-[15px]")}</div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={mobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            aria-expanded={mobileMenuOpen}
            className="lg:hidden h-11 w-11"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-border px-5 sm:px-6 py-4 max-h-[calc(100dvh-4rem)] overflow-y-auto">
          <nav aria-label="Navigasi utama" className="flex flex-col text-lg">
            {NAV_ITEMS.map((item) => navLink(item, ""))}
          </nav>
          <div className="mt-4 flex gap-3">{actions("h-12 flex-1 text-base border border-border")}</div>
        </div>
      )}
    </header>
  )
}
