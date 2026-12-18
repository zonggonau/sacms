"use client"

import Link from "next/link"
import { useSession } from "next-auth/react"
import { Button } from "@/components/ui/button"
import { sanitizeHtml } from "@/lib/sanitize-html"
import type { HeroData } from "../types"

// The shape the public content API really returns (meta shortened), see
// src/app/api/public/[tenant]/content/[contentType]/route.ts.
const REQUEST = `GET /api/public/kopi/content/articles
x-api-key: $SACMS_API_KEY`

const RESPONSE = `{
  "data": [
    {
      "title": "Panen raya Arabika",
      "slug": "panen-raya-arabika",
      "locale": "id",
      "status": "PUBLISHED"
    }
  ],
  "meta": {
    "pagination": { "page": 1, "total": 1 }
  }
}`

function CodeBlock({ label, code }: { label: string; code: string }) {
  return (
    <div>
      <p className="px-4 pt-3 text-sm text-muted-foreground">{label}</p>
      <pre className="px-4 pt-2 pb-4 overflow-x-auto font-mono text-[13px] leading-relaxed text-foreground" tabIndex={0} aria-label={label}>
        <code>{code}</code>
      </pre>
    </div>
  )
}

export function HeroSection({ data }: { data: HeroData | null }) {
  const { data: session, status } = useSession()

  const defaultTenantSlug = session?.user?.tenants?.[0]?.slug || session?.user?.tenants?.[0]?.id
  const dashboardUrl = defaultTenantSlug ? `/dashboard/${defaultTenantSlug}` : "/dashboard"
  const isAuthenticated = status === "authenticated" && session?.user

  return (
    <section className="border-b border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-14 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
        <div className="lg:col-span-7 space-y-6 min-w-0">
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.08] text-foreground text-balance">
            {data?.headline}
          </h1>
          <div
            className="text-lg text-muted-foreground max-w-xl leading-relaxed [&_p]:mb-0"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(data?.subheadline) }}
          />
          <div className="flex flex-wrap gap-3 pt-1">
            <Button asChild className="h-12 px-6 text-base">
              {isAuthenticated ? (
                <Link href={dashboardUrl}>Buka dashboard</Link>
              ) : (
                <Link href={data?.cta_href || "/register"}>{data?.cta_primary}</Link>
              )}
            </Button>
            <Button asChild variant="outline" className="h-12 px-6 text-base">
              <Link href="/docs">{data?.cta_secondary}</Link>
            </Button>
          </div>
        </div>

        <div className="lg:col-span-5 min-w-0 rounded-md border border-border bg-muted/40 divide-y divide-border">
          <CodeBlock label="Website meminta artikel" code={REQUEST} />
          <CodeBlock label="SaCMS menjawab" code={RESPONSE} />
        </div>
      </div>
    </section>
  )
}
