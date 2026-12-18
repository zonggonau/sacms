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
    // The one filled brand-colour area on the page: it marks the last action.
    <section className="bg-primary text-primary-foreground">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-14 sm:py-16 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
        <div className="max-w-2xl space-y-3">
          <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-balance">{cta.title}</h2>
          <div
            className="text-base sm:text-lg leading-relaxed [&_p]:mb-0"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(cta.description) }}
          />
        </div>
        <div className="flex flex-wrap gap-3 shrink-0">
          <Button asChild className="h-12 px-6 text-base bg-primary-foreground text-primary hover:bg-primary-foreground/90">
            {isAuthenticated ? (
              <Link href={dashboardUrl}>Buka dashboard</Link>
            ) : (
              <Link href="/register">{cta.button_primary_text}</Link>
            )}
          </Button>
          <Button
            asChild
            variant="outline"
            className="h-12 px-6 text-base bg-transparent dark:bg-transparent border-primary-foreground dark:border-primary-foreground text-primary-foreground hover:bg-primary-foreground/10 dark:hover:bg-primary-foreground/10 hover:text-primary-foreground"
          >
            <Link href="/docs">{cta.button_secondary_text}</Link>
          </Button>
        </div>
      </div>
    </section>
  )
}
