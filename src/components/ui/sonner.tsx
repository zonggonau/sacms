"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2 } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      position="top-right"
      richColors
      closeButton
      visibleToasts={4}
      duration={4200}
      offset={16}
      className="toaster group"
      icons={{
        success: <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />,
        error: <AlertCircle className="h-4 w-4 text-destructive shrink-0" />,
        warning: <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />,
        info: <Info className="h-4 w-4 text-primary shrink-0" />,
        loading: <Loader2 className="h-4 w-4 animate-spin text-muted-foreground shrink-0" />,
      }}
      style={
        {
          "--normal-bg": "var(--card)",
          "--normal-text": "var(--card-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-card group-[.toaster]:text-card-foreground group-[.toaster]:border group-[.toaster]:border-border/80 group-[.toaster]:shadow-xl group-[.toaster]:rounded-xl group-[.toaster]:px-4 group-[.toaster]:py-3",
          title: "text-xs font-bold leading-snug",
          description: "group-[.toast]:text-muted-foreground text-xs leading-relaxed",
          success:
            "!border-emerald-500/35 !bg-card !text-card-foreground",
          error:
            "!border-destructive/40 !bg-card !text-card-foreground",
          warning:
            "!border-amber-500/35 !bg-card !text-card-foreground",
          info:
            "!border-primary/30 !bg-card !text-card-foreground",
          closeButton:
            "!bg-card !text-muted-foreground !border-border/80 hover:!bg-muted hover:!text-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:rounded-lg group-[.toast]:text-xs group-[.toast]:font-semibold",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground group-[.toast]:rounded-lg group-[.toast]:text-xs",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
