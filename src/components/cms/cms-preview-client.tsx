"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { WorkflowStatusBadge } from "@/components/content/workflow-status"
import { sanitizeHtml } from "@/lib/sanitize-html"
import { safeHrefOrUndefined } from "@/lib/safe-href"
import type { RelationLabelItem } from "@/lib/relation-labels"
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
  Link2,
  Star,
  MapPin,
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
  relationLabels?: Record<string, RelationLabelItem>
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

function renderStructuredObject(
  obj: Record<string, unknown>,
  relationLabels: Record<string, RelationLabelItem>,
): React.ReactNode {
  const entries = Object.entries(obj).filter(
    ([k, v]) => k !== "_uid" && k !== "__component" && v !== null && v !== undefined && v !== "",
  )
  if (entries.length === 0) {
    return <span className="text-xs italic text-muted-foreground/70">Kosong</span>
  }
  return (
    <div className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3">
      {typeof obj.__component === "string" && (
        <Badge variant="outline" className="text-[10px] font-semibold">
          {obj.__component.replace(/[-_]+/g, " ")}
        </Badge>
      )}
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        {entries.map(([k, v]) => {
          const prettyKey = k.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
          let renderedVal: React.ReactNode
          if (typeof v === "string" && relationLabels[v]) {
            const rel = relationLabels[v]
            renderedVal = (
              <Badge variant="secondary" className="rounded-lg text-xs font-semibold gap-1">
                <Link2 className="h-3 w-3 text-primary" />
                {rel.label}
                {rel.subtitle && <span className="text-[10px] text-muted-foreground font-normal">• {rel.subtitle}</span>}
              </Badge>
            )
          } else if (Array.isArray(v) && v.every((x) => typeof x === "string" && relationLabels[x])) {
            renderedVal = (
              <div className="flex flex-wrap gap-1">
                {v.map((id, i) => (
                  <Badge key={i} variant="secondary" className="rounded-lg text-xs font-semibold gap-1">
                    <Link2 className="h-3 w-3 text-primary" />
                    {relationLabels[id as string].label}
                  </Badge>
                ))}
              </div>
            )
          } else if (typeof v === "boolean") {
            renderedVal = v ? "Ya" : "Tidak"
          } else if (typeof v === "object" && v !== null) {
            renderedVal = Array.isArray(v)
              ? `${v.length} item`
              : renderStructuredObject(v as Record<string, unknown>, relationLabels)
          } else {
            renderedVal = <span className="text-foreground break-words">{String(v)}</span>
          }
          return (
            <div key={k} className="space-y-0.5">
              <dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{prettyKey}</dt>
              <dd>{renderedVal}</dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

function renderFieldValue(item: PreviewFieldItem, relationLabels: Record<string, RelationLabelItem>) {
  const { type, value } = item
  if (value === null || value === undefined || value === "") {
    return <span className="text-xs italic text-muted-foreground/70">Belum diisi</span>
  }

  if (type === "relation") {
    const ids = Array.isArray(value) ? value : [value]
    const cleanIds = ids.map((v) => (typeof v === "string" ? v : v && typeof v === "object" && "id" in v ? String((v as any).id) : String(v))).filter(Boolean)
    if (cleanIds.length === 0) {
      return <span className="text-xs italic text-muted-foreground/70">Belum diisi</span>
    }
    return (
      <div className="flex flex-wrap gap-1.5">
        {cleanIds.map((id, idx) => {
          const resolved = relationLabels[id]
          return (
            <Badge key={`${id}-${idx}`} variant="secondary" className="rounded-lg py-1 px-2.5 text-xs font-semibold gap-1.5 border border-border/70">
              <Link2 className="h-3 w-3 text-primary shrink-0" />
              <span>{resolved?.label || "Data tidak ditemukan"}</span>
              {resolved?.subtitle && (
                <span className="text-[10px] text-muted-foreground font-normal">• {resolved.subtitle}</span>
              )}
            </Badge>
          )
        })}
      </div>
    )
  }

  if (type === "currency" && (typeof value === "number" || !Number.isNaN(Number(value)))) {
    return (
      <p className="text-sm font-bold text-foreground">
        {new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(value))}
      </p>
    )
  }

  if (type === "percent" && (typeof value === "number" || !Number.isNaN(Number(value)))) {
    return <p className="text-sm font-semibold text-foreground">{Number(value)}%</p>
  }

  if (type === "rating" && (typeof value === "number" || !Number.isNaN(Number(value)))) {
    return (
      <div className="inline-flex items-center gap-1 text-sm font-semibold text-amber-600 dark:text-amber-400">
        <Star className="h-4 w-4 fill-current" />
        <span>{Number(value)} / 5</span>
      </div>
    )
  }

  if ((type === "date" || type === "datetime") && typeof value === "string") {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) {
      return (
        <p className="text-sm text-foreground">
          {type === "date"
            ? parsed.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })
            : parsed.toLocaleString("id-ID", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}
        </p>
      )
    }
  }

  if (type === "location" && typeof value === "object" && value !== null) {
    const loc = value as { lat?: number; lng?: number; address?: string }
    return (
      <div className="inline-flex items-center gap-1.5 text-sm text-foreground">
        <MapPin className="h-4 w-4 text-primary shrink-0" />
        <span>{loc.address || `${loc.lat ?? "-"}, ${loc.lng ?? "-"}`}</span>
      </div>
    )
  }

  if (type === "phone" && typeof value === "object" && value !== null) {
    const ph = value as { code?: string; number?: string }
    return <p className="text-sm text-foreground">{`${ph.code || ""} ${ph.number || ""}`.trim() || "-"}</p>
  }

  if (type === "button" && typeof value === "object" && value !== null) {
    const btn = value as { text?: string; label?: string; url?: string }
    return (
      <div className="inline-flex items-center gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-1.5 text-xs">
        <span className="font-bold text-foreground">{btn.text || btn.label || "Tombol"}</span>
        {btn.url && <span className="text-muted-foreground font-mono truncate max-w-xs">{btn.url}</span>}
      </div>
    )
  }

  if ((type === "component" || type === "repeater" || type === "dynamic_zone" || type === "dynamicZone") && typeof value === "object") {
    if (Array.isArray(value)) {
      if (value.length === 0) return <span className="text-xs italic text-muted-foreground/70">Belum diisi</span>
      return (
        <div className="space-y-2.5">
          {value.map((entryItem, idx) =>
            entryItem && typeof entryItem === "object" ? (
              <div key={idx}>{renderStructuredObject(entryItem as Record<string, unknown>, relationLabels)}</div>
            ) : (
              <p key={idx} className="text-sm text-foreground">{String(entryItem)}</p>
            ),
          )}
        </div>
      )
    }
    return renderStructuredObject(value as Record<string, unknown>, relationLabels)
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
  relationLabels = {},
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
                      <div>{renderFieldValue(field, relationLabels)}</div>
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
