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
          <span className="text-sm">Memuat template lainnya...</span>
        </div>
      )}

      {loadError && !loading && (
        <div className="flex flex-col items-center justify-center gap-2.5 py-8 text-center">
          <p className="text-sm text-muted-foreground">
            Gagal memuat daftar template berikutnya.
          </p>
          <Button type="button" variant="outline" onClick={loadMore} className="h-11 gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" />
            Coba lagi
          </Button>
        </div>
      )}

      {!hasMore && templates.length > PAGE_SIZE && (
        <p className="text-sm text-muted-foreground py-10">
          Semua template sudah ditampilkan.
        </p>
      )}

      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Kembali ke atas"
          className="fixed bottom-20 right-5 z-40 h-12 w-12 rounded-full border border-border bg-background text-foreground flex items-center justify-center hover:text-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      )}
    </>
  )
}
