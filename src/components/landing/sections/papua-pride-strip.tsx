import Link from "next/link"
import { MapPin } from "lucide-react"
import type { LocalPrideData } from "../types"

/** One line about where SaCMS is made, linking to the full story at /tentang. */
export function LocalPrideStrip({ data }: { data?: LocalPrideData | null }) {
  if (!data?.title && !data?.badge) return null

  return (
    <div className="border-b border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-base">
        <p className="inline-flex items-center gap-2 font-medium text-foreground">
          {/* The pin marks a real place. */}
          <MapPin className="h-4 w-4 text-primary shrink-0" aria-hidden />
          {data.badge || "Dibangun di Nabire, Papua Tengah"}
        </p>
        {data.title && (
          <Link href="/tentang" className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-4 hover:text-foreground">
            {data.title}
          </Link>
        )}
      </div>
    </div>
  )
}
