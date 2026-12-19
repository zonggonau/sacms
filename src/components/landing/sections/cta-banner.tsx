"use client"

import Link from "next/link"
import { useSession } from "next-auth/react"
import { Button } from "@/components/ui/button"
import { sanitizeHtml } from "@/lib/sanitize-html"
import type { CtaData } from "../types"

export function CtaBanner({ cta }: { cta: CtaData | null }) {
  const { data: session, status } = useSession()
  if (!cta) return null

  const defaultTenantSlug = session?.user?.tenants?.[0]?.slug || session?.user?.tenants?.[0]?.id
  const dashboardUrl = defaultTenantSlug ? `/dashboard/${defaultTenantSlug}` : "/dashboard"
  const isAuthenticated = status === "authenticated" && session?.user

  return (
    <section className="max-w-6xl mx-auto px-5 sm:px-6 py-20 sm:py-24">
      <div className="relative overflow-hidden rounded-3xl bg-primary px-6 py-14 text-center text-primary-foreground shadow-xl shadow-primary/20 sm:px-12 sm:py-20">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary-foreground/10 blur-3xl" />
        <div className="relative mx-auto max-w-2xl">
          <h2 className="text-3xl sm:text-5xl font-bold tracking-tight leading-tight text-balance">{cta.title}</h2>
          <div
            className="mt-4 text-base sm:text-lg leading-relaxed [&_p]:mb-0"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(cta.description) }}
          />
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Button asChild className="h-12 rounded-full px-7 text-base font-semibold bg-primary-foreground text-primary hover:bg-primary-foreground/90">
              <Link href={isAuthenticated ? dashboardUrl : "/register"}>{isAuthenticated ? "Buka dashboard" : cta.button_primary_text}</Link>
            </Button>
            <Button
              asChild
              variant="outline"
              className="h-12 rounded-full px-7 text-base font-semibold bg-transparent dark:bg-transparent border-primary-foreground/60 dark:border-primary-foreground/60 text-primary-foreground hover:bg-primary-foreground/10 dark:hover:bg-primary-foreground/10 hover:text-primary-foreground"
            >
              <Link href="/docs">{cta.button_secondary_text}</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}
