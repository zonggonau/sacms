"use client"

import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { useSession } from "next-auth/react"
import { Button } from "@/components/ui/button"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { Glow } from "../section-heading"
import type { HeroData } from "../types"
import { ApiDemo } from "./api-demo"

export function HeroSection({ data }: { data: HeroData | null }) {
  const { data: session, status } = useSession()

  const defaultTenantSlug = session?.user?.tenants?.[0]?.slug || session?.user?.tenants?.[0]?.id
  const dashboardUrl = defaultTenantSlug ? `/dashboard/${defaultTenantSlug}` : "/dashboard"
  const isAuthenticated = status === "authenticated" && session?.user

  return (
    <section className="relative flex items-center overflow-hidden border-b border-border/60 lg:min-h-[calc(100dvh-4.5rem)]">
      <Glow className="-left-32 top-0 h-[28rem] w-[28rem]" />
      <Glow className="-right-32 bottom-0 h-[28rem] w-[28rem]" />
      <div className="relative w-full max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-2 gap-14 lg:gap-16 items-center">
        <div className="space-y-7 min-w-0">
          <h1 className="text-4xl sm:text-5xl xl:text-[3.5rem] font-extrabold tracking-tight leading-[1.08] text-foreground text-balance">
            {data?.headline}
          </h1>
          <div
            className="text-lg text-muted-foreground max-w-lg leading-relaxed [&_p]:mb-0"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(data?.subheadline) }}
          />
          <div className="flex flex-wrap gap-3 pt-1">
            <Button asChild className="h-12 rounded-full px-7 has-[>svg]:px-7 text-base font-semibold">
              <Link href={isAuthenticated ? dashboardUrl : data?.cta_href || "/register"}>
                {isAuthenticated ? "Buka dashboard" : data?.cta_primary}
                <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-12 rounded-full px-7 has-[>svg]:px-7 text-base font-semibold">
              <Link href="/docs">{data?.cta_secondary}</Link>
            </Button>
          </div>
        </div>
        <ApiDemo />
      </div>
    </section>
  )
}
