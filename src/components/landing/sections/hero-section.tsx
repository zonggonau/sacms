"use client"

import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import Link from "next/link"
import type { HeroData } from "../types"
import { useSession } from "next-auth/react"
import { LayoutDashboard, ArrowRight, Plug, Circle, CheckCircle2, Loader2 } from "lucide-react"
import { sanitizeHtml } from "@/lib/sanitize-html"

/** Splits the admin's own headline into sentences to drive the typewriter
 *  below ("Build smarter. Manage easier. Scale faster." -> 3 phrases) —
 *  so the animation stays tied to real, editable content instead of a
 *  hardcoded phrase list. A headline with no ". " at all just types once. */
function splitIntoPhrases(headline: string): string[] {
  const parts = headline
    .split(/(?<=[.!?])\s+/)
    .map((p) => p.trim())
    .filter(Boolean)
  return parts.length > 0 ? parts : [headline]
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    setReduced(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches)
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [])

  return reduced
}

function useTypewriter(phrases: string[], reducedMotion: boolean) {
  const phrasesKey = phrases.join("|")
  // Start with the first phrase already populated so SSR HTML & LCP render a
  // real, non-empty <h1> instead of a blank heading before hydration.
  const [index, setIndex] = useState(0)
  const [text, setText] = useState(phrases[0] || "")
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    setIndex(0)
    setText(phrases[0] || "")
    setDeleting(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phrasesKey])

  useEffect(() => {
    if (reducedMotion || phrases.length <= 1) {
      setText(phrases.join(" "))
      return
    }

    const current = phrases[index] || ""
    let timeout: ReturnType<typeof setTimeout>

    if (!deleting) {
      if (text.length < current.length) {
        timeout = setTimeout(() => setText(current.slice(0, text.length + 1)), 65)
      } else {
        timeout = setTimeout(() => setDeleting(true), 2200)
      }
    } else {
      if (text.length > 0) {
        timeout = setTimeout(() => setText(current.slice(0, text.length - 1)), 32)
      } else {
        setDeleting(false)
        setIndex((i) => (i + 1) % phrases.length)
      }
    }
    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, deleting, index, reducedMotion, phrasesKey])

  return reducedMotion ? phrases.join(" ") : text
}

const QUERY_TEXT = `query {
  articles(locale: "en", limit: 3) {
    title
    locale
    status
  }
}`

const RESPONSE_TEXT = `{
  "data": {
    "articles": [
      { "title": "Dual MCP v5.4 + Live Sandbox", "locale": "en", "status": "PUBLISHED" },
      { "title": "119 Locales & AI Smart Fill", "locale": "en", "status": "PUBLISHED" },
      { "title": "Dedicated PG17 & BYODB/BYOS", "locale": "en", "status": "PUBLISHED" }
    ]
  }
}`

type ApiPhase = "query" | "sending" | "response" | "hold"

function useApiDemo(reducedMotion: boolean) {
  const [phase, setPhase] = useState<ApiPhase>("hold")
  const [typedQuery, setTypedQuery] = useState(QUERY_TEXT)
  const [typedResponse, setTypedResponse] = useState(RESPONSE_TEXT)

  useEffect(() => {
    if (reducedMotion) {
      setPhase("hold")
      setTypedQuery(QUERY_TEXT)
      setTypedResponse(RESPONSE_TEXT)
      return
    }

    let cancelled = false
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    const waitWhileHidden = async () => {
      while (!cancelled && typeof document !== "undefined" && document.hidden) {
        await sleep(500)
      }
    }

    async function run() {
      // Let SSR/initial static frame settle before cycling the live demo
      await sleep(1800)
      while (!cancelled) {
        await waitWhileHidden()
        if (cancelled) return

        setPhase("query")
        setTypedQuery("")
        setTypedResponse("")
        for (let i = 3; i <= QUERY_TEXT.length + 2; i += 3) {
          if (cancelled) return
          setTypedQuery(QUERY_TEXT.slice(0, Math.min(i, QUERY_TEXT.length)))
          await sleep(40)
        }
        await sleep(450)
        if (cancelled) return

        setPhase("sending")
        await sleep(900)
        if (cancelled) return

        setPhase("response")
        for (let i = 8; i <= RESPONSE_TEXT.length + 7; i += 8) {
          if (cancelled) return
          setTypedResponse(RESPONSE_TEXT.slice(0, Math.min(i, RESPONSE_TEXT.length)))
          await sleep(36)
        }
        if (cancelled) return

        setPhase("hold")
        await sleep(3200)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [reducedMotion])

  return { phase, typedQuery, typedResponse }
}

/* eslint-disable no-restricted-syntax -- Terminal demo card is intentionally
 * dark in both light and dark themes so syntax highlighting maintains WCAG AA
 * contrast regardless of page theme. */
function colorizeLine(line: string) {
  if (/^\s*(query|mutation)\b/.test(line)) {
    return <span className="text-sky-300">{line}</span>
  }
  const keyMatch = line.match(/^(\s*)"?([a-zA-Z_][\w]*)"?(\s*:?\s*)(.*)$/)
  if (keyMatch) {
    const [, indent, key, sep, rest] = keyMatch
    return (
      <>
        {indent}
        <span className="text-violet-300">{key}</span>
        <span className="text-zinc-400">{sep}</span>
        <span className="text-emerald-300">{rest}</span>
      </>
    )
  }
  return <span className="text-zinc-200">{line}</span>
}

export function HeroSection({ data }: { data: HeroData | null }) {
  const { data: session, status } = useSession()
  const reducedMotion = usePrefersReducedMotion()

  const defaultTenantSlug = session?.user?.tenants?.[0]?.slug || session?.user?.tenants?.[0]?.id
  const dashboardUrl = defaultTenantSlug ? `/dashboard/${defaultTenantSlug}` : "/dashboard"
  const isAuthenticated = status === "authenticated" && session?.user

  const badgeText = data?.badge_text || "SaCMS — Smart Content Management System"
  const headlineText = data?.headline || "Build smarter. Manage easier. Scale faster."
  const subheadlineText =
    data?.subheadline ||
    "Platform Smart Content Management System (SaCMS) modern dengan Dedicated PostgreSQL 17 Appliance, MCP Tools untuk AI IDE, Edge Custom DNS, Dynamic GraphQL, dan Billing Midtrans otomatis."
  const ctaPrimary = data?.cta_primary || "Coba Gratis Sekarang"
  const ctaSecondary = data?.cta_secondary || "Dokumentasi API"

  const phrases = useMemo(() => splitIntoPhrases(headlineText), [headlineText])
  const typed = useTypewriter(phrases, reducedMotion)
  const { phase, typedQuery, typedResponse } = useApiDemo(reducedMotion)

  const statusText =
    phase === "query"
      ? "Mengetik query..."
      : phase === "sending"
      ? "Mengirim request lewat MCP..."
      : phase === "response"
      ? "Menerima respons..."
      : "Respons diterima"

  return (
    <section className="relative min-h-screen flex items-center overflow-hidden border-b border-border/50">
      {/* Ambient glow */}
      <div className="absolute top-1/4 left-1/4 w-[500px] h-[500px] bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-[500px] h-[500px] bg-primary/10 rounded-full blur-3xl pointer-events-none" />

      <div className="container relative z-10 px-6 sm:px-10 max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center py-24 pt-32">
        {/* ---- LEFT: headline ---- */}
        <div className="space-y-6">
          {badgeText && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-primary/30 bg-primary/10 text-primary text-xs font-bold tracking-wide">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse motion-reduce:animate-none" />
              <span>{badgeText}</span>
            </div>
          )}

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.08] min-h-[3.3em] sm:min-h-[2.4em]">
            <span className="sr-only">{headlineText}</span>
            <span aria-hidden="true">
              {typed}
              {!reducedMotion && phrases.length > 1 && (
                <span className="inline-block w-[3px] h-[0.9em] bg-primary ml-1 align-middle animate-pulse" />
              )}
            </span>
          </h1>

          <div
            className="text-base sm:text-lg text-muted-foreground font-medium max-w-lg leading-relaxed [&>p]:mb-0 [&_p]:mb-0"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(subheadlineText) }}
          />

          <div className="flex flex-wrap gap-3 pt-2">
            {isAuthenticated ? (
              <Button asChild className="h-12 px-7 rounded-full font-bold text-sm gap-2">
                <Link href={dashboardUrl}>
                  <LayoutDashboard className="w-4 h-4" />
                  Buka Dashboard
                </Link>
              </Button>
            ) : (
              <Button asChild className="h-12 px-7 rounded-full font-bold text-sm gap-2">
                <Link href={data?.cta_href || "/register"}>
                  {ctaPrimary}
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" className="h-12 px-7 rounded-full font-bold text-sm border-border/80">
              <Link href="/docs">{ctaSecondary}</Link>
            </Button>
          </div>
        </div>

        {/* ---- RIGHT: live GraphQL/MCP terminal (fixed height to prevent CLS) ---- */}
        <div className="relative min-w-0">
          <div className="absolute -inset-4 bg-gradient-to-br from-primary/15 to-primary/5 rounded-[2rem] blur-2xl pointer-events-none" />
          <div className="relative rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden">
            {/* Terminal top bar */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-900/90">
              <div className="flex items-center gap-2" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-red-400/80" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-400">
                <Plug className="h-3 w-3" />
                <span>MCP → GraphQL</span>
              </div>
            </div>

            {/* Query block */}
            <div className="px-5 py-4 font-mono text-[12px] sm:text-[13px] leading-relaxed min-h-[144px] overflow-x-auto">
              {typedQuery.split("\n").map((line, i) => (
                <div key={i} className="whitespace-pre">
                  {colorizeLine(line) || "\u00A0"}
                </div>
              ))}
              {phase === "query" && !reducedMotion && (
                <span className="inline-block w-[2px] h-[1em] bg-primary align-middle animate-pulse ml-0.5" />
              )}
            </div>

            {/* Status strip */}
            <div className="flex items-center gap-2 px-5 py-2.5 border-t border-zinc-800 bg-zinc-900/70 text-xs font-semibold">
              {phase === "sending" ? (
                <Loader2 className="h-3.5 w-3.5 text-primary animate-spin" />
              ) : phase === "hold" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Circle className="h-3.5 w-3.5 text-zinc-500 fill-current animate-pulse motion-reduce:animate-none" />
              )}
              <span className="text-zinc-300">{statusText}</span>
              <Badge
                variant="outline"
                className={`ml-auto text-[10px] font-bold border-emerald-500/40 text-emerald-300 transition-opacity ${
                  phase === "hold" ? "opacity-100" : "opacity-0"
                }`}
              >
                200 OK · 42ms
              </Badge>
            </div>

            {/* Always-mounted Response block with fixed min-height to eliminate CLS */}
            <div className="px-5 py-4 font-mono text-[11.5px] sm:text-[12.5px] leading-relaxed border-t border-zinc-800 bg-zinc-950/90 min-h-[176px] overflow-x-auto">
              {typedResponse ? (
                <>
                  {typedResponse.split("\n").map((line, i) => (
                    <div key={i} className="whitespace-pre">
                      {colorizeLine(line) || "\u00A0"}
                    </div>
                  ))}
                  {phase === "response" && !reducedMotion && (
                    <span className="inline-block w-[2px] h-[1em] bg-primary align-middle animate-pulse ml-0.5" />
                  )}
                </>
              ) : (
                <span className="text-zinc-500 text-xs">
                  {phase === "sending" ? "// Menunggu respons GraphQL..." : "// Siap mengeksekusi query..."}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
/* eslint-enable no-restricted-syntax */
