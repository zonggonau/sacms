"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Loader2, ArrowUp, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TemplateGallery } from "@/components/landing/template-gallery"
import type { WebsiteTemplateItem } from "@/components/landing/types"

const PAGE_SIZE = 21 // 3 columns x 7 rows

export function TemplatesInfinite({
  initialTemplates,
  initialHasMore,
}: {
  initialTemplates: WebsiteTemplateItem[]
  initialHasMore: boolean
}) {
  const [templates, setTemplates] = useState(initialTemplates)
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [showBackToTop, setShowBackToTop] = useState(false)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const loadingRef = useRef(false)

  const loadMore = useCallback(async () => {
    if (loadingRef.current || !hasMore) return
    loadingRef.current = true
    setLoading(true)
    setLoadError(false)
    try {
      const res = await fetch(`/api/public/templates?offset=${templates.length}&limit=${PAGE_SIZE}`)
      if (res.ok) {
        const data = await res.json()
        setTemplates((prev) => [...prev, ...(data.templates || [])])
        setHasMore(!!data.hasMore)
      } else {
        setLoadError(true)
      }
    } catch {
      setLoadError(true)
    } finally {
      loadingRef.current = false
      setLoading(false)
    }
  }, [templates.length, hasMore])

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !hasMore || loadError) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore()
      },
      { rootMargin: "400px" }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, loadError, loadMore])

  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 800)
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  return (
    <>
      <TemplateGallery templates={templates} />

      <div ref={sentinelRef} className="h-px" />

      {loading && (
        <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="text-xs font-semibold">Memuat template lainnya...</span>
        </div>
      )}

      {loadError && !loading && (
        <div className="flex flex-col items-center justify-center gap-2.5 py-8 text-center">
          <p className="text-xs text-muted-foreground font-medium">
            Gagal memuat daftar template berikutnya.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={loadMore} className="rounded-xl text-xs gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" />
            Coba Lagi
          </Button>
        </div>
      )}

      {!hasMore && templates.length > PAGE_SIZE && (
        <p className="text-center text-xs text-muted-foreground font-medium py-10">
          Anda telah melihat semua template.
        </p>
      )}

      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Kembali ke atas"
          className="fixed bottom-22 right-6 z-40 h-11 w-11 rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/25 flex items-center justify-center hover:scale-110 transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      )}
    </>
  )
}
