"use client"

import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ExternalLink, Sparkles, Clock, AlertTriangle } from "lucide-react"

export type PreviewEntry = {
  label: string
  websiteTemplateId: string | null
  demoUrl: string | null
  session: {
    status: string
    previewUrl: string | null
    accessUrl: string | null
    revision?: number
    hasUnsavedChanges?: boolean
    expiresAt?: string | null
  }
}

export function PreviewSessionsCard({ previews }: { previews: PreviewEntry[] }) {
  const items = previews.flatMap((p) => [
    ...(p.session.status === "ready" && p.session.accessUrl
      ? [
          {
            key: `${p.label}-preview`,
            kind: "sandbox" as const,
            label: `Sandbox Preview · ${p.label}`,
            href: p.session.accessUrl,
            text: p.session.previewUrl || p.session.accessUrl,
            revision: p.session.revision,
            hasUnsavedChanges: Boolean(p.session.hasUnsavedChanges),
            expiresAt: p.session.expiresAt ?? null,
          },
        ]
      : []),
    ...(p.demoUrl
      ? [
          {
            key: `${p.label}-demo`,
            kind: "demo" as const,
            label: `Demo Katalog · ${p.label}`,
            href: p.demoUrl,
            text: p.demoUrl,
            revision: undefined,
            hasUnsavedChanges: false,
            expiresAt: null,
          },
        ]
      : []),
  ])

  if (items.length === 0) return null

  return (
    <Card className="rounded-2xl border border-primary/25 bg-primary/5 shadow-xs overflow-hidden">
      <CardContent className="p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span>Sesi Live Preview Aktif ({items.length})</span>
        </div>
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.key}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-background/90 border border-border/70 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-foreground">{item.label}</span>
                  {item.kind === "sandbox" && (
                    <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
                      Live Sandbox{item.revision ? ` · Rev #${item.revision}` : ""}
                    </Badge>
                  )}
                  {item.hasUnsavedChanges && (
                    <Badge variant="outline" className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 flex items-center gap-1">
                      <AlertTriangle className="h-2.5 w-2.5" /> Belum Disimpan
                    </Badge>
                  )}
                  {item.expiresAt && (
                    <span className="text-[10px] text-muted-foreground inline-flex items-center gap-1 font-mono">
                      <Clock className="h-2.5 w-2.5" /> s/d{" "}
                      {new Date(item.expiresAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                </div>
                <p className="font-mono text-[11px] text-muted-foreground truncate">{item.text}</p>
              </div>
              <a
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline shrink-0"
              >
                Buka Preview <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
