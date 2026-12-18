import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** Section title and its one-paragraph introduction, left-aligned everywhere. */
export function SectionHeading({
  title,
  description,
  className,
  children,
}: {
  title?: string
  description?: string
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={cn("max-w-2xl space-y-3", className)}>
      <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground text-balance">{title}</h2>
      {description && <p className="text-base text-muted-foreground leading-relaxed">{description}</p>}
      {children}
    </div>
  )
}

/** Top of every inner page: title, introduction and, optionally, actions. */
export function PageHeader({ title, description, children }: { title?: string; description?: string; children?: ReactNode }) {
  return (
    <section className="border-b border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 pt-10 pb-12 sm:pt-16 sm:pb-16 space-y-4">
        <h1 className="max-w-3xl text-3xl sm:text-5xl font-semibold tracking-tight leading-tight text-foreground text-balance">{title}</h1>
        {description && <p className="max-w-2xl text-base sm:text-lg text-muted-foreground leading-relaxed">{description}</p>}
        {children && <div className="flex flex-wrap gap-3 pt-2">{children}</div>}
      </div>
    </section>
  )
}
