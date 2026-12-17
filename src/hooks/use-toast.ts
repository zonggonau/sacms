"use client"

/**
 * Unified notification shim over `sonner` (rendered top-right by <Toaster />).
 * Keeps the legacy `useToast()` / `toast()` API used across ~76+ call sites
 * while automatically routing success, error, warning, and info notifications
 * to the corresponding right-side status toast.
 */

import * as React from "react"
import { toast as sonnerToast } from "sonner"

type ToastVariant = "default" | "success" | "destructive" | "warning" | "info" | null

type Toast = {
  title?: React.ReactNode
  description?: React.ReactNode
  variant?: ToastVariant
  duration?: number
  action?: React.ReactNode
  /** Legacy escape hatch from the Radix era; forwarded to sonner's toast class. */
  className?: string
}

const SUCCESS_TITLE_RE =
  /\b(berhasil|disimpan|dibuat|dihapus|diperbarui|disalin|terkirim|dipulihkan|dipublikasikan|ditarik|dibuang|ditambahkan|disetujui|diaktifkan|selesai|sukses|success|saved|created|updated|deleted|copied|restored|published|added|approved)\b/i

const ERROR_TITLE_RE =
  /\b(gagal|error|kesalahan|tidak dapat|ditolak|failed|invalid|unauthorized|forbidden)\b/i

function renderTitle(value: React.ReactNode): string | React.ReactNode {
  return value ?? ""
}

function inferVariant(variant: ToastVariant | undefined, title: React.ReactNode): Exclude<ToastVariant, null> {
  if (variant && variant !== "default") return variant
  if (typeof title === "string") {
    if (ERROR_TITLE_RE.test(title)) return "destructive"
    if (SUCCESS_TITLE_RE.test(title)) return "success"
  }
  return "default"
}

function toast({ title, description, variant, duration, action, className }: Toast) {
  const options = {
    description: description ?? undefined,
    duration,
    action: action as never,
    className: className || undefined,
  }

  const resolved = inferVariant(variant, title)
  const renderedTitle = renderTitle(title)

  let id: string | number
  switch (resolved) {
    case "destructive":
      id = sonnerToast.error(renderedTitle, options)
      break
    case "success":
      id = sonnerToast.success(renderedTitle, options)
      break
    case "warning":
      id = sonnerToast.warning(renderedTitle, options)
      break
    case "info":
      id = sonnerToast.info(renderedTitle, options)
      break
    default:
      id = sonnerToast(renderedTitle, options)
      break
  }

  return {
    id: String(id),
    dismiss: () => sonnerToast.dismiss(id),
    update: (next: Toast) => {
      sonnerToast(
        renderTitle(next.title ?? title),
        {
          id,
          description: next.description ?? description ?? undefined,
        },
      )
    },
  }
}

function useToast() {
  return {
    toast,
    dismiss: (toastId?: string | number) => sonnerToast.dismiss(toastId),
    toasts: [] as const,
  }
}

export { useToast, toast }
