"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { WorkflowStatusBadge } from "@/components/content/workflow-status"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { safeHrefOrUndefined } from "@/lib/safe-href"
import { cn } from "@/lib/utils"
import {
  ArrowLeft,
  Monitor,
  Tablet,
  Smartphone,
  ExternalLink,
  Pencil,
  Eye,
  Globe,
  Check,
  X,
} from "lucide-react"

export interface PreviewFieldItem {
  slug: string
  label: string
  type: string
  value: unknown
}

interface CmsPreviewClientProps {
  title: string
  subtitle: string
  status?: string
  updatedAt?: string | null
  editHref: string
  backHref: string
  fields: PreviewFieldItem[]
  liveSiteUrl?: string | null
}

type ViewportMode = "desktop" | "tablet" | "mobile"

function renderMediaPreview(val: unknown) {
  if (!val) return null
  const items = Array.isArray(val) ? val : [val]
  const urls = items
    .map((item) => {
      if (typeof item === "string") return safeHrefOrUndefined(item)
      if (item && typeof item === "object" && "url" in item) {
        return safeHrefOrUndefined((item as { url?: unknown }).url)
      }
      return undefined
    })
    .filter((u): u is string => Boolean(u))

  if (urls.length === 0) return null

  return (
    <div className={cn("grid gap-3", urls.length > 1 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-1")}>
      {urls.map((url, idx) => {
        const isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(url)
        const isImage =
          /\.(jpg|jpeg|png|gif|webp|avif|svg)(\?|$)/i.test(url) ||
          url.includes("/api/media/serve") ||
          url.includes("/api/public/media") ||
          url.startsWith("/upload/")

        if (isVideo) {
          return (
            <video
              key={`${url}-${idx}`}
              src={url}
              controls
              className="w-full max-h-80 rounded-xl border border-border/70 bg-black"
            />
          )
        }
        if (isImage) {
          return (
            <img
              key={`${url}-${idx}`}
              src={url}
              alt="Pratinjau media"
              className="w-full max-h-96 object-cover rounded-xl border border-border/70 bg-muted/30"
            />
          )
        }
        return (
          <a
            key={`${url}-${idx}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-primary underline break-all"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            {url}
          </a>
        )
      })}
    </div>
  )
}

function renderFieldValue(item: PreviewFieldItem) {
  const { type, value } = item
  if (value === null || value === undefined || value === "") {
    return <span className="text-xs italic text-muted-foreground/70">Belum diisi</span>
  }

  if (type === "boolean") {
    return value ? (
      <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-0 gap-1">
        <Check className="h-3 w-3" /> Ya
      </Badge>
    ) : (
      <Badge variant="secondary" className="gap-1">
        <X className="h-3 w-3" /> Tidak
      </Badge>
    )
  }

  if (type === "media" || type === "mediaMultiple" || type === "image" || type === "file") {
    return renderMediaPreview(value) ?? <span className="text-xs text-muted-foreground">{String(value)}</span>
  }

  if (type === "richText" && typeof value === "string") {
    return (
      <div
        className="prose prose-sm dark:prose-invert max-w-none leading-relaxed"
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(value) }}
      />
    )
  }

  if (type === "tags" || type === "multiselect") {
    const list = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? value.split(",").map((s) => s.trim()).filter(Boolean)
        : []
    return (
      <div className="flex flex-wrap gap-1.5">
        {list.map((tag, idx) => (
          <Badge key={`${String(tag)}-${idx}`} variant="secondary" className="rounded-full text-xs">
            {String(tag)}
          </Badge>
        ))}
      </div>
    )
  }

  if (type === "color" && typeof value === "string") {
    return (
      <div className="inline-flex items-center gap-2 text-xs font-mono">
        <span className="w-5 h-5 rounded-md border border-border shadow-xs" style={{ backgroundColor: value }} />
        <span>{value}</span>
      </div>
    )
  }

  if (type === "seo" && typeof value === "object") {
    const seo = value as Record<string, unknown>
    return (
      <div className="p-3.5 rounded-xl border border-border/70 bg-muted/20 space-y-1.5">
        <p className="text-sm font-bold text-blue-600 dark:text-blue-400">
          {String(seo.meta_title || "Belum ada Meta Title")}
        </p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {String(seo.meta_description || "Belum ada Meta Description")}
        </p>
        {typeof seo.keywords === "string" && seo.keywords.trim() && (
          <p className="text-[11px] font-mono text-muted-foreground">Keywords: {seo.keywords}</p>
        )}
      </div>
    )
  }

  if (type === "url" && typeof value === "string") {
    const safe = safeHrefOrUndefined(value)
    return safe ? (
      <a href={safe} target="_blank" rel="noopener noreferrer" className="text-sm text-primary underline break-all inline-flex items-center gap-1">
        {safe} <ExternalLink className="h-3.5 w-3.5" />
      </a>
    ) : (
      <span className="text-sm break-all">{value}</span>
    )
  }

  if (typeof value === "string" || typeof value === "number") {
    return <p className="text-sm text-foreground whitespace-pre-wrap break-words leading-relaxed">{String(value)}</p>
  }

  return (
    <pre className="text-xs font-mono bg-muted/40 border border-border/60 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-words">
      {JSON.stringify(value, null, 2)}
    </pre>
  )
}

export function CmsPreviewClient({
  title,
  subtitle,
  status,
  updatedAt,
  editHref,
  backHref,
  fields,
  liveSiteUrl,
}: CmsPreviewClientProps) {
  const [viewport, setViewport] = useState<ViewportMode>("desktop")
  const [tab, setTab] = useState<"rendered" | "live">("rendered")
  const safeCandidate = safeHrefOrUndefined(liveSiteUrl)
  const safeLiveUrl = (() => {
    if (!safeCandidate || !safeCandidate.startsWith("http")) return undefined
    return safeCandidate
  })()

  const containerWidth =
    viewport === "mobile"
      ? "max-w-[390px]"
      : viewport === "tablet"
        ? "max-w-[768px]"
        : "max-w-4xl"

  return (
    <div className="min-h-screen flex flex-col">
      {/* Sticky Preview Toolbar */}
      <div className="sticky top-0 z-20 border-b border-border/80 bg-card/90 backdrop-blur px-4 py-3">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="sm" asChild className="h-8 rounded-xl px-2.5 text-xs">
              <Link href={backHref}>
                <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Kembali
              </Link>
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold truncate">{title}</h1>
                {status && <WorkflowStatusBadge status={status} size="xs" />}
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {subtitle}
                {updatedAt ? ` · Diperbarui ${new Date(updatedAt).toLocaleString("id-ID")}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switcher */}
            {safeLiveUrl && (
              <div className="inline-flex items-center rounded-xl border border-border/80 bg-muted/40 p-0.5">
                <button
                  type="button"
                  onClick={() => setTab("rendered")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all",
                    tab === "rendered" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Eye className="h-3.5 w-3.5" /> Pratinjau Konten
                </button>
                <button
                  type="button"
                  onClick={() => setTab("live")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all",
                    tab === "live" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Globe className="h-3.5 w-3.5" /> Live Website
                </button>
              </div>
            )}

            {/* Viewport Switcher */}
            <div className="inline-flex items-center rounded-xl border border-border/80 bg-muted/40 p-0.5">
              {(
                [
                  ["desktop", Monitor, "Desktop"],
                  ["tablet", Tablet, "Tablet"],
                  ["mobile", Smartphone, "Mobile"],
                ] as const
              ).map(([mode, Icon, label]) => (
                <Button
                  key={mode}
                  type="button"
                  size="icon"
                  variant={viewport === mode ? "secondary" : "ghost"}
                  aria-label={`Viewport ${label}`}
                  onClick={() => setViewport(mode)}
                  className="h-7 w-7 rounded-lg"
                >
                  <Icon className="h-3.5 w-3.5" />
                </Button>
              ))}
            </div>

            <Button asChild size="sm" className="h-8 rounded-xl text-xs font-bold gap-1.5">
              <Link href={editHref}>
                <Pencil className="h-3.5 w-3.5" /> Edit Konten
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {/* Preview Canvas */}
      <div className="flex-1 p-4 md:p-8 bg-muted/20">
        {tab === "live" && safeLiveUrl ? (
          <div className={cn("mx-auto transition-all duration-200", containerWidth)}>
            <div className="rounded-2xl border border-border/80 bg-card overflow-hidden shadow-sm">
              <div className="px-3 py-2 border-b border-border/60 bg-muted/30 flex items-center justify-between text-xs">
                <span className="font-mono text-[11px] text-muted-foreground truncate">{safeLiveUrl}</span>
                <a
                  href={safeLiveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline inline-flex items-center gap-1 text-[11px] shrink-0"
                >
                  Buka Tab Baru <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <iframe
                src={safeLiveUrl}
                title={`Live Preview ${title}`}
                className="w-full h-[75vh] bg-background"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              />
            </div>
          </div>
        ) : (
          <div className={cn("mx-auto transition-all duration-200", containerWidth)}>
            <Card className="rounded-2xl border-border/80 shadow-sm overflow-hidden">
              <CardContent className="p-6 md:p-8 space-y-6">
                {fields.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-12">
                    Belum ada field konten yang dapat ditampilkan pada pratinjau ini.
                  </p>
                ) : (
                  fields.map((field) => (
                    <div key={field.slug} className="space-y-1.5 pb-5 border-b border-border/50 last:border-b-0 last:pb-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          {field.label}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground/60">{field.type}</span>
                      </div>
                      <div>{renderFieldValue(field)}</div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  )
}
