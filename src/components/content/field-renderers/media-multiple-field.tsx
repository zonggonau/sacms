"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { X, Image as ImageIcon, Plus } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { MediaLibraryDialog } from "@/components/media-library-dialog"
import { safeHrefOrUndefined } from "@/lib/safe-href"

interface MediaMultipleFieldProps {
  value: string[] | null
  onChange: (value: string[]) => void
  required?: boolean
  disabled?: boolean
  label?: string
  tenantSlug?: string
}

export function MediaMultipleField({
  value = [],
  onChange,
  required,
  disabled = false,
  label,
  tenantSlug,
}: MediaMultipleFieldProps) {
  const [showMediaLibrary, setShowMediaLibrary] = useState(false)

  const handleRemove = (index: number) => {
    const newValue = (value || []).filter((_, i) => i !== index)
    onChange(newValue)
  }

  const handleSelectMedia = (media: { url: string }) => {
    const currentValues = Array.isArray(value) ? value : []
    onChange([...currentValues, media.url])
  }

  const handleSelectMultiple = (media: Array<{ url: string }>) => {
    const currentValues = Array.isArray(value) ? value : []
    const next = [...currentValues]
    for (const m of media) if (!next.includes(m.url)) next.push(m.url)
    onChange(next)
  }

  return (
    <div className="space-y-4">
      {label && (
        <Label className="text-sm font-bold">
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
        {value &&
          value.length > 0 &&
          value.map((mediaUrl, index) => {
            const safeSrc = safeHrefOrUndefined(mediaUrl)
            return (
              <Card
                key={`${mediaUrl}-${index}`}
                className="relative group border border-border/80 shadow-xs overflow-hidden rounded-2xl bg-muted/20 aspect-square"
              >
                <CardContent className="p-0 h-full w-full">
                  <div className="h-full w-full relative">
                    {safeSrc ? (
                      <img
                        src={safeSrc}
                        alt={`Media ${index + 1}`}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ImageIcon className="h-8 w-8 text-muted-foreground/30" />
                      </div>
                    )}
                    {!disabled && (
                      <div className="absolute top-1.5 right-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
                        <Button
                          type="button"
                          variant="destructive"
                          size="icon"
                          aria-label={`Hapus media ${index + 1}`}
                          className="h-7 w-7 rounded-lg shadow-md cursor-pointer"
                          onClick={() => handleRemove(index)}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}

        {!disabled && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowMediaLibrary(true)}
            className="aspect-square flex flex-col items-center justify-center gap-2 border-2 border-dashed border-border/80 hover:border-primary/50 hover:bg-primary/5 rounded-2xl transition-all h-full w-full cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <Plus className="h-5 w-5 text-primary" />
            </div>
            <span className="text-[11px] font-bold text-muted-foreground">Tambah Media</span>
          </Button>
        )}
      </div>

      <MediaLibraryDialog
        open={showMediaLibrary}
        onOpenChange={setShowMediaLibrary}
        onSelect={handleSelectMedia}
        multiple
        onSelectMultiple={handleSelectMultiple}
        mediaType="image"
        tenantSlug={tenantSlug}
      />
    </div>
  )
}
