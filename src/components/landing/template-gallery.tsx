"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { getWebsitePreviewUrl } from "@/lib/website-preview"
import type { WebsiteTemplateItem } from "./types"

/**
 * A screenshot <img>, not a live <iframe>: every deployed template's
 * frame-ancestors header blocks third-party framing. The template's name
 * stays underneath for templates without a demo or while the image loads.
 */
function Preview({ template }: { template: WebsiteTemplateItem }) {
  return (
    <span className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-muted px-6 text-center text-base font-medium text-muted-foreground">
      {template.name}
      {template.demoUrl && (
        <img
          src={getWebsitePreviewUrl(template.demoUrl)}
          alt={`Pratinjau ${template.name}`}
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover object-top bg-white"
          onError={(e) => { e.currentTarget.style.display = "none" }}
        />
      )}
    </span>
  )
}

/**
 * Shared by the landing page's template section (a 9-card teaser) and the
 * full /templates gallery.
 */
export function TemplateGallery({
  templates,
  viewAllHref,
}: {
  templates: WebsiteTemplateItem[]
  /** Shows a link to the full gallery below the grid; /templates omits it. */
  viewAllHref?: string
}) {
  const [active, setActive] = useState<WebsiteTemplateItem | null>(null)

  if (!templates || templates.length === 0) return null

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10">
        {templates.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActive(t)}
            className="group flex flex-col text-left cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
          >
            <span className="block w-full overflow-hidden rounded-md border border-border group-hover:border-foreground/40">
              <Preview template={t} />
            </span>
            <span className="mt-3 text-base font-semibold text-foreground group-hover:underline underline-offset-4">{t.name}</span>
            {t.description && <span className="mt-1 text-sm text-muted-foreground leading-relaxed line-clamp-2">{t.description}</span>}
          </button>
        ))}
      </div>

      {viewAllHref && (
        <Button variant="outline" asChild className="h-11 px-5 text-base">
          <Link href={viewAllHref}>Lihat semua template</Link>
        </Button>
      )}

      <Dialog open={!!active} onOpenChange={(open) => !open && setActive(null)}>
        <DialogContent className="max-w-4xl w-[95vw] p-0 gap-0 rounded-md overflow-hidden max-h-[92dvh] overflow-y-auto">
          <DialogHeader className="p-5 pr-12 text-left">
            <DialogTitle className="text-lg font-semibold">{active?.name}</DialogTitle>
            {active?.description && (
              <DialogDescription className="text-base text-muted-foreground">{active.description}</DialogDescription>
            )}
          </DialogHeader>
          {active && <Preview template={active} />}
          <div className="p-5 flex flex-wrap gap-3">
            <Button asChild className="h-11 px-5">
              <Link href="/register">Daftar untuk memakai template ini</Link>
            </Button>
            {active?.demoUrl && (
              <Button variant="outline" asChild className="h-11 px-5">
                <a href={active.demoUrl} target="_blank" rel="noopener noreferrer">Buka demo di tab baru</a>
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
