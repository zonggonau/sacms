"use client"

import * as React from "react"
import { AlertTriangle, HelpCircle, Loader2 } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { cn } from "@/lib/utils"

/**
 * Themed replacement for `window.confirm()`.
 *
 * ~22 files gated destructive actions on the native confirm dialog, which
 * ignores dark mode and can't be styled. This wraps AlertDialog with a
 * controlled `open` state and an async `onConfirm` (spinner + auto-close).
 *
 *   const [open, setOpen] = useState(false)
 *   <ConfirmDialog
 *     open={open} onOpenChange={setOpen}
 *     title="Delete role?"
 *     description="This can't be undone."
 *     confirmLabel="Delete" variant="destructive"
 *     onConfirm={() => deleteRole(id)}
 *   />
 */
type ConfirmDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  variant?: "default" | "destructive"
  onConfirm: () => void | Promise<void>
}

function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Konfirmasi",
  cancelLabel = "Batal",
  variant = "default",
  onConfirm,
}: ConfirmDialogProps) {
  const [pending, setPending] = React.useState(false)

  async function handleConfirm(event: React.MouseEvent) {
    event.preventDefault()
    try {
      setPending(true)
      await onConfirm()
      onOpenChange(false)
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="flex items-start gap-3">
            <div
              className={cn(
                "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                variant === "destructive"
                  ? "border-destructive/25 bg-destructive/10 text-destructive"
                  : "border-primary/20 bg-primary/10 text-primary",
              )}
            >
              {variant === "destructive" ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <HelpCircle className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <AlertDialogTitle>{title}</AlertDialogTitle>
              {description ? (
                <AlertDialogDescription>{description}</AlertDialogDescription>
              ) : null}
            </div>
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={pending}
            className={cn(
              "gap-1.5",
              variant === "destructive" &&
                "bg-destructive text-destructive-foreground hover:bg-destructive/90 focus-visible:ring-destructive/30",
            )}
          >
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {pending ? "Memproses…" : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Hook form for imperative call sites migrating off `if (!confirm(...)) return`.
 *
 *   const confirm = useConfirm()
 *   ...
 *   if (!(await confirm({ title: "Delete?", variant: "destructive" }))) return
 *
 * Render `{confirm.dialog}` once in the component tree.
 */
type ConfirmOptions = Omit<
  ConfirmDialogProps,
  "open" | "onOpenChange" | "onConfirm"
>

function useConfirm() {
  const [state, setState] = React.useState<
    (ConfirmOptions & { resolve: (ok: boolean) => void }) | null
  >(null)

  const confirm = React.useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setState((prev) => {
        if (prev) prev.resolve(false)
        return { ...options, resolve }
      })
    })
  }, [])

  const dialog = React.useMemo(() => {
    if (!state) return null
    const { resolve, ...options } = state
    return (
      <ConfirmDialog
        {...options}
        open
        onOpenChange={(next) => {
          if (!next) {
            resolve(false)
            setState(null)
          }
        }}
        onConfirm={() => {
          resolve(true)
          setState(null)
        }}
      />
    )
  }, [state])

  return { confirm, dialog }
}

export { ConfirmDialog, useConfirm }
