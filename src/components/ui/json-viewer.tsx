"use client"

import { cn } from "@/lib/utils"

interface JsonViewerProps {
  data: any
  className?: string
}

/**
 * A simple, clean JSON viewer component with syntax highlighting colors
 */
export function JsonViewer({ data, className }: JsonViewerProps) {
  const escapeHtml = (str: string) =>
    str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

  // Simple syntax highlighting using regex on stringified JSON
  const formatJson = (obj: any) => {
    try {
      const json = typeof obj === "string" ? obj : JSON.stringify(obj, null, 2)
      const safeJson = escapeHtml(json)
      return safeJson.replace(
        /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
        (match) => {
          let cls = "text-primary" // numbers
          if (/^"/.test(match)) {
            if (/:$/.test(match)) {
              cls = "text-foreground font-semibold" // keys
            } else {
              cls = "text-muted-foreground" // strings
            }
          } else if (/true|false/.test(match)) {
            cls = "text-primary font-medium" // booleans
          } else if (/null/.test(match)) {
            cls = "text-muted-foreground/70" // null
          }
          return `<span class="${cls}">${match}</span>`
        }
      )
    } catch (e) {
      return escapeHtml(String(obj))
    }
  }

  return (
    <pre
      className={cn(
        "p-4 rounded-lg bg-muted/40 dark:bg-muted/20 font-mono text-xs overflow-auto max-h-[500px] border border-border text-foreground leading-relaxed",
        className
      )}
      dangerouslySetInnerHTML={{ __html: formatJson(data) }}
    />
  )
}
