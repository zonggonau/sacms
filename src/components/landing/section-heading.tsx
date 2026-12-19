import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** The card used across the public pages. */
export const CARD = "rounded-2xl border border-border/70 bg-card shadow-sm"
/** Added to cards that lead somewhere or sit in a feature grid. */
export const CARD_HOVER =
  "transition duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-lg hover:shadow-primary/5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"

/** Section title and its one-paragraph introduction, centered by default. */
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
    <div className={cn("mx-auto max-w-2xl space-y-4 text-center", className)}>
      <h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight text-foreground text-balance">{title}</h2>
      {description && <p className="text-base sm:text-lg text-muted-foreground leading-relaxed text-pretty">{description}</p>}
      {children}
    </div>
  )
}

/** Soft brand-colour light behind the top of a page. */
export function Glow({ className }: { className?: string }) {
  return <div aria-hidden className={cn("pointer-events-none absolute rounded-full bg-primary/10 blur-3xl", className)} />
}

/** Top of every inner page: title, introduction and, optionally, actions. */
export function PageHeader({ title, description, children }: { title?: string; description?: string; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden border-b border-border/60">
      <Glow className="left-1/2 -top-48 h-96 w-[48rem] max-w-full -translate-x-1/2" />
      <div className="relative max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-5 text-center">
        <h1 className="mx-auto max-w-3xl text-4xl sm:text-5xl font-bold tracking-tight leading-tight text-foreground text-balance">{title}</h1>
        {description && <p className="mx-auto max-w-2xl text-base sm:text-lg text-muted-foreground leading-relaxed text-pretty">{description}</p>}
        {children && <div className="flex flex-wrap justify-center gap-3 pt-2">{children}</div>}
      </div>
    </section>
  )
}
