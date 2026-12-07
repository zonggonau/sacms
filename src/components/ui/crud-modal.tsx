"use client"

import * as React from "react"
import { Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export type CrudModalSize = "sm" | "md" | "lg" | "xl"
export type CrudModalMode = "create" | "edit" | "view" | "delete"

const SIZE_CLASSES: Record<CrudModalSize, string> = {
  sm: "sm:max-w-md",
  md: "sm:max-w-lg",
  lg: "sm:max-w-2xl",
  xl: "sm:max-w-4xl",
}

export interface CrudModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  icon?: React.ReactNode
  mode?: CrudModalMode
  size?: CrudModalSize
  submitLabel?: string
  cancelLabel?: string
  loading?: boolean
  submitDisabled?: boolean
  onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void | Promise<void>
  footer?: React.ReactNode
  className?: string
  bodyClassName?: string
  children: React.ReactNode
}

/**
 * Standard unified CRUD modal used across Admin, Developer, and CMS pages.
 * Shares exact surface, spacing, header/footer dividers, and Light/Dark tokens
 * with Dialog and AlertDialog.
 */
export function CrudModal({
  open,
  onOpenChange,
  title,
  description,
  icon,
  mode = "create",
  size = "md",
  submitLabel,
  cancelLabel = "Batal",
  loading = false,
  submitDisabled = false,
  onSubmit,
  footer,
  className,
  bodyClassName,
  children,
}: CrudModalProps) {
  const defaultSubmitLabel =
    mode === "delete" ? "Hapus" : mode === "edit" ? "Simpan Perubahan" : "Simpan"

  const isDestructive = mode === "delete"

  const inner = (
    <>
      <DialogHeader>
        <div className="flex items-start gap-3">
          {icon ? (
            <div
              className={cn(
                "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                isDestructive
                  ? "border-destructive/25 bg-destructive/10 text-destructive"
                  : "border-primary/20 bg-primary/10 text-primary",
              )}
            >
              {icon}
            </div>
          ) : null}
          <div className="min-w-0 flex-1 space-y-1">
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </div>
        </div>
      </DialogHeader>

      <div className={cn("space-y-4 py-1", bodyClassName)}>{children}</div>

      {footer !== undefined ? (
        footer
      ) : mode === "view" ? (
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-9 rounded-xl text-xs font-semibold"
          >
            Tutup
          </Button>
        </DialogFooter>
      ) : (
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => onOpenChange(false)}
            className="h-9 rounded-xl text-xs font-semibold"
          >
            {cancelLabel}
          </Button>
          <Button
            type={onSubmit ? "submit" : "button"}
            variant={isDestructive ? "destructive" : "default"}
            disabled={loading || submitDisabled}
            className="h-9 rounded-xl px-4 text-xs font-bold gap-1.5"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {submitLabel || defaultSubmitLabel}
          </Button>
        </DialogFooter>
      )}
    </>
  )

  return (
    <Dialog open={open} onOpenChange={(next) => !loading && onOpenChange(next)}>
      <DialogContent className={cn(SIZE_CLASSES[size], className)}>
        {onSubmit ? (
          <form onSubmit={onSubmit} className="grid gap-5">
            {inner}
          </form>
        ) : (
          inner
        )}
      </DialogContent>
    </Dialog>
  )
}
