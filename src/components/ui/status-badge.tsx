import * as React from "react"
import { Check, Circle, Clock, Eye, Package, X, Loader2, Ban } from "lucide-react"
import { cn } from "@/lib/utils"

export type StatusType =
  | "published"
  | "draft"
  | "archived"
  | "failed"
  | "pending"
  | "in_review"
  | "approved"
  | "scheduled"
  | "rejected"

interface StatusBadgeProps {
  type: StatusType
  label?: string
  size?: "sm" | "md"
  showBorder?: boolean
  className?: string
}

const statusConfig: Record<StatusType, {
  icon: React.ComponentType<{ className?: string }>
  bg: string
  text: string
  border: string
  spin?: boolean
}> = {
  published: {
    icon: Check,
    bg: "bg-emerald-50 dark:bg-emerald-950/30",
    text: "text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-200 dark:border-emerald-800",
  },
  approved: {
    icon: Check,
    bg: "bg-teal-50 dark:bg-teal-950/30",
    text: "text-teal-700 dark:text-teal-300",
    border: "border-teal-200 dark:border-teal-800",
  },
  in_review: {
    icon: Eye,
    bg: "bg-blue-50 dark:bg-blue-950/30",
    text: "text-blue-700 dark:text-blue-300",
    border: "border-blue-200 dark:border-blue-800",
  },
  scheduled: {
    icon: Clock,
    bg: "bg-violet-50 dark:bg-violet-950/30",
    text: "text-violet-700 dark:text-violet-300",
    border: "border-violet-200 dark:border-violet-800",
  },
  draft: {
    icon: Circle,
    bg: "bg-amber-50 dark:bg-amber-950/30",
    text: "text-amber-700 dark:text-amber-300",
    border: "border-amber-200 dark:border-amber-800",
  },
  archived: {
    icon: Package,
    bg: "bg-muted/60",
    text: "text-muted-foreground",
    border: "border-border",
  },
  rejected: {
    icon: Ban,
    bg: "bg-red-50 dark:bg-red-950/30",
    text: "text-red-700 dark:text-red-300",
    border: "border-red-200 dark:border-red-800",
  },
  failed: {
    icon: X,
    bg: "bg-red-50 dark:bg-red-950/30",
    text: "text-red-700 dark:text-red-300",
    border: "border-red-200 dark:border-red-800",
  },
  pending: {
    icon: Loader2,
    bg: "bg-primary/10",
    text: "text-primary",
    border: "border-primary/20",
    spin: true,
  },
}

const labels: Record<StatusType, string> = {
  published: "Dipublikasikan",
  approved: "Disetujui",
  in_review: "Menunggu Review",
  scheduled: "Terjadwal",
  draft: "Draf",
  archived: "Diarsipkan",
  rejected: "Ditolak",
  failed: "Gagal",
  pending: "Diproses",
}

export function StatusBadge({
  type,
  label,
  size = "md",
  showBorder = true,
  className,
}: StatusBadgeProps) {
  const config = statusConfig[type]
  const Icon = config.icon
  const displayLabel = label || labels[type]

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-medium whitespace-nowrap rounded-md",
        size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-sm",
        config.bg,
        config.text,
        showBorder && "border",
        showBorder && config.border,
        className
      )}
    >
      <Icon className={cn(size === "sm" ? "size-3" : "size-4", config.spin && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
      <span>{displayLabel}</span>
    </span>
  )
}

export function StatusBorderIndicator({
  type,
  variant = "solid",
  className,
  children,
}: {
  type: StatusType
  variant?: "solid" | "dashed"
  className?: string
  children?: React.ReactNode
}) {
  const statusColors: Record<StatusType, string> = {
    published: "border-l-emerald-500",
    approved: "border-l-teal-500",
    in_review: "border-l-blue-500",
    scheduled: "border-l-violet-500",
    draft: "border-l-amber-500",
    archived: "border-l-muted-foreground",
    rejected: "border-l-destructive",
    failed: "border-l-destructive",
    pending: "border-l-primary",
  }

  return (
    <div
      className={cn(
        "border-l-4",
        variant === "dashed" && "border-dashed",
        statusColors[type],
        className
      )}
    >
      {children}
    </div>
  )
}
