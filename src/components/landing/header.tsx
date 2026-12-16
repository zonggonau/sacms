"use client"

import { useState, useEffect } from "react"
import { Menu, X, LayoutDashboard, Sun, Moon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useTheme } from "next-themes"
import { motion, AnimatePresence } from "framer-motion"
import { Logo } from "@/components/ui/logo"
import { useSession } from "next-auth/react"
import { cn } from "@/lib/utils"

export function LandingHeader({ registrationOpen = true }: { brandName?: string; registrationOpen?: boolean }) {
  const { data: session, status } = useSession()
  const { resolvedTheme, setTheme } = useTheme()
  const pathname = usePathname()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark")
  }

  const navItems = [
    { label: "Beranda", href: "/" },
    { label: "Fitur", href: "/fitur" },
    { label: "Template", href: "/templates" },
    { label: "Harga", href: "/harga" },
    { label: "Tentang", href: "/tentang" },
    { label: "Blog", href: "/blog" },
    { label: "Docs", href: "/docs" },
  ]

  const isItemActive = (href: string) => {
    if (href === "/") return pathname === "/"
    return pathname?.startsWith(href)
  }

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20)
    }
    window.addEventListener("scroll", handleScroll)
    return () => window.removeEventListener("scroll", handleScroll)
  }, [])

  const defaultTenantSlug = session?.user?.tenants?.[0]?.slug || session?.user?.tenants?.[0]?.id
  const dashboardUrl = defaultTenantSlug ? `/dashboard/${defaultTenantSlug}` : "/dashboard"
  const actionLabel = "Buka Dashboard"
  const userName = session?.user?.name || session?.user?.email?.split("@")[0] || "User"
  const userInitial = userName.charAt(0).toUpperCase()

  return (
    <header className={`fixed top-0 left-0 right-0 z-50 w-full transition-all duration-500 ${
      scrolled
        ? "py-3 bg-background/80 backdrop-blur-xl border-b border-border/50 shadow-sm"
        : "py-6 bg-transparent"
    }`}>
      <div className="container px-4 sm:px-6 max-w-7xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link href="/" className="flex items-center gap-3 group">
            {/* customName intentionally not passed — brandName is just
                editable marketing copy (almost always "SaCMS") and setting
                it falls the Logo component back to a compact icon+text
                render instead of the real header-footer lockup image,
                which is what the navbar should always show, same as the
                footer right below it. wideColor also intentionally left
                at its "auto" default (not pinned to "black") so the logo
                switches to header-footer-white.png in dark mode — this
                header's own background follows the theme too (bg-
                background/80 when scrolled, transparent-over-page
                otherwise), so a black-only lockup goes low-contrast in
                dark mode. */}
            <Logo iconSize="md" variant="wide" showText={true} useOrange={true} />
          </Link>
        </div>

        <nav className="hidden md:flex items-center gap-1 bg-card/60 backdrop-blur-md px-2 py-1.5 rounded-full border border-border/60 shadow-xs">
          {navItems.map((item) => {
            const active = isItemActive(item.href)
            return (
              <Link
                key={item.label}
                href={item.href}
                target={item.href === "/docs" ? "_blank" : undefined}
                rel={item.href === "/docs" ? "noopener noreferrer" : undefined}
                className={cn(
                  "text-xs font-semibold px-3.5 py-1.5 rounded-full transition-all duration-200",
                  active
                    ? "bg-primary text-primary-foreground font-bold shadow-xs"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div className="flex items-center gap-2 sm:gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label="Ubah tema terang atau gelap"
            title="Ubah tema terang / gelap"
            className="rounded-full text-foreground hover:bg-primary/10 h-9 w-9"
          >
            <Sun className="w-4 h-4 hidden dark:block" />
            <Moon className="w-4 h-4 block dark:hidden" />
          </Button>

          <div className="hidden sm:flex items-center gap-2.5">
            {status === "authenticated" && session?.user ? (
              <>
                <Link
                  href={dashboardUrl}
                  className="flex items-center gap-2 text-xs font-bold text-foreground hover:text-primary transition-colors py-1.5 px-3 rounded-full hover:bg-muted/40 border border-border/50 bg-background/50 backdrop-blur-sm"
                >
                  <Avatar className="w-5 h-5">
                    <AvatarFallback className="bg-primary/10 text-primary font-black text-[10px]">
                      {userInitial}
                    </AvatarFallback>
                  </Avatar>
                  <span className="truncate max-w-[120px]">{userName}</span>
                </Link>
                <Button asChild className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold px-5 shadow-sm hover:scale-[1.02] transition-all gap-1.5 text-xs h-8">
                  <Link href={dashboardUrl}>
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    {actionLabel}
                  </Link>
                </Button>
              </>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm" className="rounded-full text-foreground hover:text-primary hover:bg-primary/10 font-bold px-4 text-xs h-8">
                  <Link href="/login">Masuk</Link>
                </Button>
                {registrationOpen && (
                  <Button asChild size="sm" className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold px-5 shadow-sm hover:scale-[1.02] transition-all text-xs h-8">
                    <Link href="/register">Mulai Gratis</Link>
                  </Button>
                )}
              </>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={mobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            aria-expanded={mobileMenuOpen}
            className="md:hidden rounded-full text-foreground hover:bg-primary/10 h-9 w-9"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </Button>
        </div>
      </div>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="md:hidden border-t border-border/50 bg-background/95 backdrop-blur-2xl overflow-hidden shadow-2xl"
          >
            <nav className="container px-6 py-5 flex flex-col gap-2">
              {navItems.map((item) => {
                const active = isItemActive(item.href)
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    target={item.href === "/docs" ? "_blank" : undefined}
                    rel={item.href === "/docs" ? "noopener noreferrer" : undefined}
                    className={cn(
                      "text-sm font-bold p-2.5 rounded-xl transition-colors",
                      active
                        ? "bg-primary/10 text-primary font-black"
                        : "text-muted-foreground hover:text-primary hover:bg-primary/5"
                    )}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    {item.label}
                  </Link>
                )
              })}

              {status === "authenticated" && session?.user ? (
                <div className="flex flex-col gap-2.5 pt-4 pb-2 mt-1 border-t border-border/50">
                  <div className="flex items-center gap-3 p-3 rounded-2xl bg-muted/30 border border-border/60">
                    <Avatar className="w-9 h-9">
                      <AvatarFallback className="bg-primary/10 text-primary font-bold text-sm">
                        {userInitial}
                      </AvatarFallback>
                    </Avatar>
                    <div className="overflow-hidden">
                      <p className="text-sm font-bold text-foreground truncate">{userName}</p>
                      <p className="text-xs text-muted-foreground truncate">{session.user.email}</p>
                    </div>
                  </div>
                  <Button asChild className="w-full rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold h-11 shadow-sm gap-2 text-xs">
                    <Link href={dashboardUrl} onClick={() => setMobileMenuOpen(false)}>
                      <LayoutDashboard className="w-4 h-4" />
                      {actionLabel}
                    </Link>
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5 pt-4 pb-2 mt-1 border-t border-border/50">
                  <Button asChild variant="outline" className="w-full rounded-2xl border-border/60 font-bold h-11 text-xs">
                    <Link href="/login" onClick={() => setMobileMenuOpen(false)}>
                      Masuk
                    </Link>
                  </Button>
                  {registrationOpen && (
                    <Button asChild className="w-full rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold h-11 shadow-sm text-xs">
                      <Link href="/register" onClick={() => setMobileMenuOpen(false)}>
                        Mulai Gratis
                      </Link>
                    </Button>
                  )}
                </div>
              )}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}
