"use client"

import { useId, useState } from "react"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { Globe, Image as ImageIcon, FolderOpen } from "lucide-react"
import { MediaLibraryDialog } from "@/components/media-library-dialog"
import { safeHrefOrUndefined } from "@/lib/safe-href"

export interface SeoFieldValue {
  meta_title?: string
  meta_description?: string
  keywords?: string
  og_image?: string
  no_index?: boolean
}

interface SeoFieldProps {
  value: SeoFieldValue | null | undefined
  onChange: (value: SeoFieldValue) => void
  disabled?: boolean
  required?: boolean
  tenantSlug?: string
}

export function SeoField({
  value,
  onChange,
  disabled = false,
  tenantSlug,
}: SeoFieldProps) {
  const baseId = useId()
  const [mediaOpen, setMediaOpen] = useState(false)
  const seoData: SeoFieldValue = typeof value === "object" && value !== null
    ? value
    : {}

  const handleFieldChange = (key: keyof SeoFieldValue, val: any) => {
    onChange({
      ...seoData,
      [key]: val,
    })
  }

  const titleLength = seoData.meta_title?.length || 0
  const descLength = seoData.meta_description?.length || 0
  const safeOgImage = safeHrefOrUndefined(seoData.og_image)

  return (
    <div className="space-y-4 p-4 rounded-2xl border border-border/80 bg-muted/20 shadow-xs">
      {/* SERP Google + Social Card Preview */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3.5 rounded-xl border border-border/60 bg-background space-y-1">
          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <Globe className="h-3 w-3 text-primary" />
            <span>Pratinjau Hasil Pencarian Google</span>
          </div>
          <p className="text-sm font-bold text-blue-600 dark:text-blue-400 truncate">
            {seoData.meta_title || "Judul Halaman Website | Nama Brand"}
          </p>
          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
            {seoData.meta_description || "Deskripsi ringkas yang menarik pembaca dan relevan dengan konten halaman ini akan muncul di sini..."}
          </p>
        </div>

        <div className="rounded-xl border border-border/60 bg-background overflow-hidden flex items-center gap-3 p-2.5">
          <div className="w-20 h-14 rounded-lg bg-muted border border-border/60 shrink-0 overflow-hidden flex items-center justify-center">
            {safeOgImage ? (
              <img src={safeOgImage} alt="OG Preview" className="w-full h-full object-cover" />
            ) : (
              <ImageIcon className="h-5 w-5 text-muted-foreground/50" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Open Graph Card</p>
            <p className="text-xs font-bold truncate">{seoData.meta_title || "Judul Social Share"}</p>
            <p className="text-[11px] text-muted-foreground line-clamp-1">{seoData.meta_description || "Ringkasan saat dibagikan ke WhatsApp / LinkedIn / X"}</p>
          </div>
        </div>
      </div>

      {/* Meta Title */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor={`${baseId}-title`} className="text-xs font-semibold text-foreground">Meta Title</Label>
          <span className={`text-[10px] font-mono ${titleLength > 60 ? "text-amber-500 font-bold" : "text-muted-foreground"}`}>
            {titleLength}/60 karakter
          </span>
        </div>
        <Input
          id={`${baseId}-title`}
          value={seoData.meta_title || ""}
          onChange={(e) => handleFieldChange("meta_title", e.target.value)}
          placeholder="Judul SEO optimal (maks 60 karakter)..."
          disabled={disabled}
          className="h-9 bg-background border-border/80 rounded-xl text-xs"
        />
      </div>

      {/* Meta Description */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor={`${baseId}-desc`} className="text-xs font-semibold text-foreground">Meta Description</Label>
          <span className={`text-[10px] font-mono ${descLength > 160 ? "text-amber-500 font-bold" : "text-muted-foreground"}`}>
            {descLength}/160 karakter
          </span>
        </div>
        <Textarea
          id={`${baseId}-desc`}
          value={seoData.meta_description || ""}
          onChange={(e) => handleFieldChange("meta_description", e.target.value)}
          placeholder="Deskripsi rangkuman untuk mesin pencari..."
          disabled={disabled}
          rows={2}
          className="bg-background border-border/80 rounded-xl text-xs resize-none"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
        {/* Keywords */}
        <div className="space-y-1.5">
          <Label htmlFor={`${baseId}-keywords`} className="text-xs font-semibold text-foreground">Keywords (Pisahkan Koma)</Label>
          <Input
            id={`${baseId}-keywords`}
            value={seoData.keywords || ""}
            onChange={(e) => handleFieldChange("keywords", e.target.value)}
            placeholder="cms, headless, react..."
            disabled={disabled}
            className="h-9 bg-background border-border/80 rounded-xl text-xs"
          />
        </div>

        {/* OG Image URL + Media Picker */}
        <div className="space-y-1.5">
          <Label htmlFor={`${baseId}-og`} className="text-xs font-semibold text-foreground">Open Graph Image</Label>
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <ImageIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                id={`${baseId}-og`}
                value={seoData.og_image || ""}
                onChange={(e) => handleFieldChange("og_image", e.target.value)}
                placeholder="https://domain.com/og.jpg"
                disabled={disabled}
                className="pl-9 h-9 bg-background border-border/80 rounded-xl text-xs"
              />
            </div>
            {tenantSlug && !disabled && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setMediaOpen(true)}
                className="h-9 px-2.5 rounded-xl text-xs shrink-0 gap-1"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Pilih
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* No Index Toggle */}
      <div className="flex items-center justify-between pt-2 border-t border-border/60">
        <div className="space-y-0.5">
          <Label htmlFor={`${baseId}-noindex`} className="text-xs font-semibold text-foreground">NoIndex / NoFollow</Label>
          <p className="text-[10px] text-muted-foreground">Cegah mesin pencari mengindeks halaman ini</p>
        </div>
        <Switch
          id={`${baseId}-noindex`}
          checked={!!seoData.no_index}
          onCheckedChange={(checked) => handleFieldChange("no_index", checked)}
          disabled={disabled}
        />
      </div>

      {tenantSlug && (
        <MediaLibraryDialog
          open={mediaOpen}
          onOpenChange={setMediaOpen}
          mediaType="image"
          tenantSlug={tenantSlug}
          onSelect={(media) => handleFieldChange("og_image", media.url)}
        />
      )}
    </div>
  )
}
