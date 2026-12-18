import Link from "next/link"
import { SectionHeading } from "../section-heading"
import type { SectionIntroData } from "../types"

// The clients with a setup guide at /dashboard/[tenant]/developer/mcp.
const CLIENTS = ["Claude", "Antigravity", "VS Code", "Cursor", "Dyad", "Client MCP lain"]

/** Frontend work happens in the user's own AI agent, through MCP. */
export function AiAgentFrontendSection({ data }: { data?: SectionIntroData | null }) {
  return (
    <section className="border-b border-border">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 sm:py-20 grid grid-cols-1 md:grid-cols-12 gap-10">
        <SectionHeading className="md:col-span-7" title={data?.title} description={data?.description}>
          <Link href="/docs" className="inline-flex min-h-11 items-center text-base font-medium text-primary underline underline-offset-4">
            Cara menghubungkan AI agent
          </Link>
        </SectionHeading>
        <div className="md:col-span-4 md:col-start-9">
          <p className="text-sm text-muted-foreground">Panduan pemasangan tersedia untuk</p>
          <ul className="mt-3 columns-2 md:columns-1 text-lg font-medium text-foreground leading-loose">
            {CLIENTS.map((client) => (
              <li key={client}>{client}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
