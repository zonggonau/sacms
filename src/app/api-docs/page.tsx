"use client"

import dynamic from "next/dynamic"
import Link from "next/link"
import { ArrowLeft, BookOpen } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Logo } from "@/components/ui/logo"
import { Skeleton } from "@/components/ui/skeleton"
import "swagger-ui-react/swagger-ui.css"

const SwaggerUI = dynamic(() => import("swagger-ui-react"), {
  ssr: false,
  loading: () => (
    <div className="p-6 space-y-4">
      <Skeleton className="h-10 w-64 rounded-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
    </div>
  ),
})

export default function ApiDocs() {
  return (
    <div className="min-h-screen w-full bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/" className="shrink-0">
              <Logo iconSize="sm" variant="wide" useOrange={true} />
            </Link>
            <div className="border-l border-border pl-4 min-w-0">
              <h1 className="text-base sm:text-xl font-bold tracking-tight text-foreground truncate">
                SaCMS Public API Documentation
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Eksplorasi dan uji langsung spesifikasi OpenAPI 3.0 SaCMS Headless API.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button asChild variant="outline" size="sm" className="rounded-xl text-xs font-semibold gap-1.5">
              <Link href="/docs">
                <BookOpen className="h-3.5 w-3.5" />
                Panduan MCP &amp; SDK
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="rounded-xl text-xs font-semibold gap-1.5">
              <Link href="/">
                <ArrowLeft className="h-3.5 w-3.5" />
                Beranda
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        <div className="rounded-2xl border border-border/80 bg-card shadow-xs overflow-x-auto p-2 sm:p-4">
          <SwaggerUI url="/api/docs/openapi" />
        </div>
      </main>
    </div>
  )
}
