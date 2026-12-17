"use client"

import * as React from "react"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

interface FieldFrameProps {
  label?: React.ReactNode
  htmlFor?: string
  required?: boolean
  badge?: React.ReactNode
  action?: React.ReactNode
  description?: React.ReactNode
  error?: string
  className?: string
  children: React.ReactNode
}

/**
 * Single unified field wrapper for all CMS Studio editors (Create Entry,
 * Edit Entry, Single Types, and nested Components).
 * Ensures every field renders at most ONE label header row with consistent
 * typography, required marker (`*`), optional inline badge/AI action,
 * accessible `htmlFor`, and inline validation error.
 */
export function FieldFrame({
  label,
  htmlFor,
  required = false,
  badge,
  action,
  description,
  error,
  className,
  children,
}: FieldFrameProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {(label || badge || action) && (
        <div className="flex items-center justify-between gap-2 min-h-6">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            {label && (
              typeof label === "string" ? (
                <Label
                  htmlFor={htmlFor}
                  className={cn(
                    "text-xs font-bold text-foreground leading-tight flex items-center gap-1",
                    error && "text-destructive",
                  )}
                >
                  <span>{label}</span>
                  {required && <span className="text-destructive font-bold">*</span>}
                </Label>
              ) : (
                label
              )
            )}
            {badge}
          </div>
          {action && <div className="shrink-0 flex items-center gap-1.5">{action}</div>}
        </div>
      )}

      {children}

      {description && !error && (
        <p className="text-[11px] text-muted-foreground leading-relaxed">{description}</p>
      )}

      {error && (
        <p role="alert" className="text-xs text-destructive font-medium">
          {error}
        </p>
      )}
    </div>
  )
}
