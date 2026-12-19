import Link from "next/link"
import { ArrowRight, MapPin } from "lucide-react"
import type { LocalPrideData } from "../types"

/** One line about where SaCMS is made, linking to the full story at /tentang. */
export function LocalPrideStrip({ data }: { data?: LocalPrideData | null }) {
  if (!data?.title && !data?.badge) return null

  return (
    <div className="border-b border-border/60">
      <Link
        href="/tentang"
        className="group max-w-6xl mx-auto px-5 sm:px-6 py-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-base"
      >
        <span className="inline-flex items-center gap-2 font-semibold text-foreground">
          <MapPin className="h-4 w-4 text-primary shrink-0" aria-hidden />
          {data.badge || "Dibangun di Nabire, Papua Tengah"}
        </span>
        {data.title && (
          <span className="inline-flex items-center gap-1.5 text-muted-foreground group-hover:text-primary">
            {data.title}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        )}
      </Link>
    </div>
  )
}
