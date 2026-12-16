"use client"

import { useEffect, useState } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { ImageOff, X } from "lucide-react"

/**
 * Full-bleed image preview — built on Radix Dialog directly (not the
 * @/components/ui/dialog wrapper) because that wrapper's DialogContent
 * hardcodes its own bg-black/50 DialogOverlay with no className passthrough,
 * which can't reproduce this lightbox's bg-black/80 + backdrop-blur-sm look.
 * Content is nested inside Overlay (mirrors the original hand-rolled
 * backdrop+box markup) — Radix's own outside-click detection still works
 * correctly here: clicking the overlay area itself (not inside Content)
 * closes the dialog, same as the original onClick-to-close backdrop.
 */
export function ImageLightboxDialog({
  imageUrl,
  onOpenChange,
  alt = "Pratinjau gambar",
}: {
  imageUrl: string | null
  onOpenChange: (open: boolean) => void
  alt?: string
}) {
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    setImgError(false)
  }, [imageUrl])

  return (
    <DialogPrimitive.Root open={!!imageUrl} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-200">
          <DialogPrimitive.Content className="relative max-w-5xl max-h-[90vh] flex flex-col items-center justify-center outline-none">
            <DialogPrimitive.Title className="sr-only">{alt}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">
              Pratinjau gambar ukuran penuh
            </DialogPrimitive.Description>
            <DialogPrimitive.Close
              className="fixed top-4 right-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-all shadow-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              title="Tutup (ESC)"
              aria-label="Tutup pratinjau gambar"
            >
              <X className="h-5 w-5" />
              <span className="sr-only">Tutup</span>
            </DialogPrimitive.Close>
            {imageUrl && (
              imgError ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/15 bg-black/75 px-8 py-10 text-center text-white/85">
                  <ImageOff className="h-10 w-10 text-white/50" />
                  <p className="text-sm font-medium">Gambar tidak dapat dimuat</p>
                </div>
              ) : (
                <img
                  src={imageUrl}
                  alt={alt}
                  onError={() => setImgError(true)}
                  className="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl ring-1 ring-white/10"
                />
              )
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
